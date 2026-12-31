import { isOfflineMode, readOfflineResponse, setOfflineMode } from '@/lib/offline';
import { emitAppEvent } from '@/lib/app-events';
import { isOnline } from '@/lib/platform';
import { APP_LOCK_REQUIRED, TWO_FACTOR_REQUIRED, appLockRequiredDetails, twoFactorRequiredDetails } from '@/lib/api-error';
import { t, language } from '@/i18n';

// API client for UniHub backend

const API_URL = import.meta.env.VITE_API_URL || '/api';

export interface ApiResponse<T> {
  data?: T;
  error?: string;
  status?: number;
  /** The answer was not the API's JSON (another content type, or a body that would not parse): a proxy or a cut connection, not the server's own answer. */
  undecodable?: true;
  /** The answer's ETag, for a later `etag` option; 304 answers carry no data. */
  etag?: string;
  [key: string]: unknown;
}

interface BlobResponse {
  blob: Blob;
  filename?: string;
  contentType?: string;
}

function isBrowserOffline() {
  return !isOnline();
}

// A proxy answering 502-504 has not reached the API.
const reachedApi = (status: number) => status < 502 || status > 504;
const OFFLINE_WRITE_MESSAGE = t('Offline mode is read-only. Reconnect and sign in before making changes.');

function getNetworkErrorMessage(error: unknown) {
  if (isBrowserOffline()) {
    return t('No network connection. Check Wi-Fi, mobile data, or local network access, then try again.');
  }

  if (error instanceof DOMException && error.name === 'AbortError') {
    return t('The server was reached, but it did not respond before the request timed out.');
  }

  const message = error instanceof Error ? error.message : '';
  if (/failed to fetch|load failed|networkerror|network error/i.test(message)) {
    return t('Could not reach the UniHub API. The browser is online, but the server did not respond.');
  }

  return message || t('Network request failed before the server returned a response.');
}

// Compose requests carry base64 attachments; anywhere else a refused size is
// about the text itself, and the server names its limit when it answers JSON.
const COMPOSE_ENDPOINT = /^\/mail\/(send|drafts)(?:[/?]|$)/;

function getHttpErrorMessage(status: number, statusText: string, endpoint = '') {
  if (status === 401) return t('Session expired or authentication is required. Sign in again.');
  if (status === 403) return t('Request rejected by the server. Refresh the app and try again.');
  if (status === 404) return t('The requested API endpoint was not found.');
  if (status === 408 || status === 504) return t('The server or proxy did not respond in time ({status}).', { status });
  if (status === 413) {
    const tooLarge = t('The request is too large for the server or proxy (413).');
    return COMPOSE_ENDPOINT.test(endpoint) ? t('{tooLarge} Reduce the attachment size and try again.', { tooLarge }) : tooLarge;
  }
  if (status === 502 || status === 503) return t('The API is temporarily unavailable ({status}). Check that the server is running.', { status });
  if (status >= 500) return t('The server returned an internal error ({status}).', { status });
  if (status >= 400) return t('Request failed ({status}{value}).', { status, value: statusText ? ` ${statusText}` : '' });
  return t('Unexpected response ({status}{value}).', { status, value: statusText ? ` ${statusText}` : '' });
}

function getUnexpectedResponseMessage(response: Response, contentType: string, endpoint = '') {
  const received = contentType || t('no content type');
  if (response.ok) {
    return t('The server responded, but not with JSON ({received}). Check proxy or server routing.', { received });
  }
  if (response.status === 413) {
    return getHttpErrorMessage(response.status, response.statusText, endpoint);
  }
  return t('{httpErrorMessage} The response was not JSON ({received}).', { httpErrorMessage: getHttpErrorMessage(response.status, response.statusText), received });
}

// 403 APP_LOCK_REQUIRED: the administrator requires an app lock this device
// does not report. Whichever request met it, the app lock provider shows the
// set-up prompt instead of a page error (contexts/AppLockProvider.tsx).
// 403 TWO_FACTOR_REQUIRED (0.30) does the same for two-factor set-up.
function noticeComplianceRefusal(status: number, body: Record<string, unknown>) {
  if (status !== 403) return;
  if (body.code === APP_LOCK_REQUIRED) emitAppEvent('unihub:app-lock-required', appLockRequiredDetails(body.details));
  if (body.code === TWO_FACTOR_REQUIRED) emitAppEvent('unihub:two-factor-required', twoFactorRequiredDetails(body.details));
}

interface UploadOptions { signal?: AbortSignal; onProgress?: (sent: number) => void }

function sendWithProgress(url: string, method: string, headers: Record<string, string>, body: Blob, onProgress: (sent: number) => void, signal?: AbortSignal) {
  return new Promise<Response>((resolve, reject) => {
    signal?.throwIfAborted();
    const request = new XMLHttpRequest();
    request.open(method, url);
    request.withCredentials = true;
    request.responseType = 'blob';
    Object.entries(headers).forEach(([name, value]) => request.setRequestHeader(name, value));
    request.upload.onprogress = event => onProgress(event.loaded);
    request.onload = () => resolve(new Response(request.response as Blob, { status: request.status, statusText: request.statusText,
      headers: { 'content-type': request.getResponseHeader('content-type') ?? '' } }));
    // i18n-skip: stands in for the browser's own fetch error
    request.onerror = () => reject(new TypeError('Failed to fetch'));
    request.onabort = () => reject(new DOMException(t('The upload was cancelled.'), 'AbortError'));
    signal?.addEventListener('abort', () => request.abort(), { once: true });
    request.send(body);
  });
}

// Headers are a plain object so the client can merge the CSRF token into them.
// `ready`: an answer already on its way for this request (public/start-init.js), used in place of a new one.
// `etag`: the tag of the copy the caller holds; the server may answer 304 without a body.
type ApiRequestInit = Omit<RequestInit, 'headers'> & { headers?: Record<string, string>; ready?: Promise<Response | null>; etag?: string };
type GetOptions = Pick<RequestInit, 'signal'> & Pick<ApiRequestInit, 'ready' | 'etag'>;

class ApiClient {
  private baseUrl: string;
  private csrfToken: string | null = null;
  private sessionRetryAt = 0;
  // Counts API answers, so a slower failed request cannot bring offline mode back.
  private apiAnswers = 0;
  // The last request got no answer at all.
  private unreachable = false;

  constructor(baseUrl: string = API_URL) {
    this.baseUrl = baseUrl;
  }

  setCsrfToken(token: string | null) {
    this.csrfToken = token;
  }

  // One failed GET answered from the offline snapshot turns on offline mode.
  // API responses are never service-worker cached, so any later API answer
  // ends it. With a live session (CSRF token) the session continues; a saved
  // identity from a cold start needs the full session check.
  private leaveOfflineMode() {
    if (this.csrfToken) { setOfflineMode(false); return; }
    if (Date.now() - this.sessionRetryAt < 30_000) return;
    this.sessionRetryAt = Date.now();
    emitAppEvent('unihub:retry-session');
  }

  /** The device reports a connection again. A live session goes on at once, so nothing that waited for this moment is refused; a saved identity asks the server first. */
  connectionBack() {
    if (this.csrfToken) setOfflineMode(false);
    else void this.checkConnection(true);
  }

  /** The offline banner's own check. Not for a saved identity: its return starts the page anew, which on a weak signal would go round and round. */
  checkConnectionQuietly() {
    if (this.csrfToken) void this.checkConnection();
  }

  /**
   * Asks whether the API is back, which ends offline mode (leaveOfflineMode), using a
   * public route without side effects (/auth/me needs a session and sets cookies).
   * `now`: a person asked, or the device reports a connection.
   */
  async checkConnection(now = false) {
    if (now) this.sessionRetryAt = 0;
    else if (isBrowserOffline()) return;
    await this.get('/auth/signup-mode', { signal: AbortSignal.timeout(15_000) }).catch(() => {});
  }

  getDownloadUrl(endpoint: string): string {
    return this.resolveUrl(endpoint);
  }

  private resolveUrl(endpoint: string): string {
    if (/^https?:\/\//i.test(endpoint)) {
      throw new Error(t('Absolute API URLs are not allowed.'));
    }
    return `${this.baseUrl}${endpoint}`;
  }

  private async request<T>(
    endpoint: string,
    options: ApiRequestInit = {}
  ): Promise<ApiResponse<T>> {
    let url: string;
    try {
      url = this.resolveUrl(endpoint);
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : t('Invalid API endpoint'),
      };
    }
    
    const { ready, etag, ...init } = options;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept-Language': language,
      ...options.headers,
      ...etag ? { 'If-None-Match': etag } : {},
    };

    // Add CSRF token for state-changing requests (POST, PUT, DELETE)
    const method = options.method?.toUpperCase() || 'GET';
    // The session check: its 401 is an answer, not an expired session, and it has no offline copy.
    const sessionCheck = endpoint.startsWith('/auth/') || endpoint === '/start';
    const isSessionAction = ['/auth/signin', '/auth/signup', '/auth/2fa/login', '/auth/signout'].includes(endpoint);
    if (method !== 'GET' && !isSessionAction && (isOfflineMode() || isBrowserOffline())) {
      void this.checkConnection();
      return { error: OFFLINE_WRITE_MESSAGE, code: 'OFFLINE_WRITE' };
    }
    if (this.csrfToken && !headers['X-CSRF-Token'] && ['POST', 'PUT', 'DELETE'].includes(method)) {
      headers['X-CSRF-Token'] = this.csrfToken;
    }

    const answersBefore = this.apiAnswers;
    try {
      const early = await ready;
      const response = early && early.url === new URL(url, location.href).href ? early : await fetch(url, {
        ...init,
        headers,
        credentials: 'include',
      });
      if (reachedApi(response.status)) {
        this.apiAnswers++;
        if (isOfflineMode()) this.leaveOfflineMode();
        if (this.unreachable) { this.unreachable = false; emitAppEvent('unihub:server-back'); }
      }
      if (response.status === 304) return { status: 304 };

      const contentType = response.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');

      if (!isJson) {
        const text = await response.text();
        const preview = text.slice(0, 80).replace(/\s+/g, ' ');
        return {
          status: response.status,
          undecodable: true,
          error: getUnexpectedResponseMessage(response, contentType, endpoint),
          details: preview,
        };
      }

      let data: unknown;
      try {
        data = await response.json();
      } catch {
        return {
          status: response.status,
          undecodable: true,
          error: t('The server responded with invalid JSON. Check the API logs or proxy configuration.'),
        };
      }

      if (!response.ok) {
        if (response.status === 401 && !sessionCheck) {
          emitAppEvent('unihub:session-expired');
        }
        const errorData = data && typeof data === 'object' ? data as Record<string, unknown> : {};
        noticeComplianceRefusal(response.status, errorData);
        return {
          ...errorData,
          status: response.status,
          error: typeof errorData.error === 'string' ? errorData.error : getHttpErrorMessage(response.status, response.statusText, endpoint),
          details: errorData.details,
        };
      }

      // JSON is untrusted at this boundary; domain APIs validate required fields.
      const tag = response.headers.get('etag');
      return { data: data as T, ...tag ? { etag: tag } : {} };
    } catch (error) {
      if (options.signal?.aborted) throw error;
      this.unreachable = true;
      if (method === 'GET' && !sessionCheck) {
        const cached = await readOfflineResponse<T>(endpoint, () => this.apiAnswers === answersBefore);
        if (cached) return cached;
      }
      return {
        error: getNetworkErrorMessage(error),
      };
    }
  }

  async get<T>(endpoint: string, options: GetOptions = {}): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, { ...options, method: 'GET' });
  }

  async getBlob(endpoint: string, options: Pick<RequestInit, 'signal'> = {}): Promise<BlobResponse> {
    return this.requestBlob(endpoint, { ...options, method: 'GET' });
  }

  /** A file built from a JSON body (an export of selected items). Rejects like getBlob. */
  async postBlob(endpoint: string, body: unknown): Promise<BlobResponse> {
    return this.requestBlob(endpoint, { method: 'POST', body: JSON.stringify(body) });
  }

  /** A download read as it arrives (a chat file's ciphertext). Rejects like getBlob. */
  async getStream(endpoint: string, options: Pick<RequestInit, 'signal'> = {}): Promise<ReadableStream<Uint8Array>> {
    return (await this.fetchOk(endpoint, { ...options, method: 'GET' })).body ?? new Blob().stream();
  }

  private async fetchOk(endpoint: string, options: Pick<RequestInit, 'signal' | 'body'> & { method: 'GET' | 'POST' }): Promise<Response> {
    const url = this.resolveUrl(endpoint);
    const headers: Record<string, string> = { 'Accept-Language': language };
    if (options.method === 'POST') {
      headers['Content-Type'] = 'application/json';
      if (this.csrfToken) headers['X-CSRF-Token'] = this.csrfToken;
    }

    const response = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
    });

    if (!response.ok) {
      const contentType = response.headers.get('content-type') || '';
      let message = t('Request failed ({status})', { status: response.status });
      let refusal: Record<string, unknown> = {};

      try {
        if (contentType.includes('application/json')) {
          const data = await response.json();
          if (data && typeof data === 'object') refusal = data;
          message = data.error || message;
        } else {
          const text = await response.text();
          if (text) message = text;
        }
      } catch {
        // Keep fallback message
      }

      if (response.status === 403 && contentType.includes('application/json')) noticeComplianceRefusal(response.status, refusal);
      const err = new Error(message) as Error & { status?: number };
      err.status = response.status;
      throw err;
    }
    return response;
  }

  private async requestBlob(endpoint: string, options: Pick<RequestInit, 'signal' | 'body'> & { method: 'GET' | 'POST' }): Promise<BlobResponse> {
    const response = await this.fetchOk(endpoint, options);
    const blob = await response.blob();
    const contentDisposition = response.headers.get('content-disposition') || '';
    let filename: string | undefined;

    const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
    if (utf8Match?.[1]) {
      try {
        filename = decodeURIComponent(utf8Match[1]);
      } catch {
        filename = utf8Match[1];
      }
    } else {
      const basicMatch = contentDisposition.match(/filename="?([^"]+)"?/i);
      if (basicMatch?.[1]) filename = basicMatch[1];
    }

    return {
      blob,
      filename,
      contentType: response.headers.get('content-type') || undefined,
    };
  }

  /** `onProgress` (bytes sent) sends through XMLHttpRequest, the one browser API that reports an upload's progress; `signal` rejects with its AbortError. */
  async uploadBlob<T>(endpoint: string, blob: Blob, contentType = 'application/octet-stream', method: 'POST' | 'PUT' = 'POST', options: UploadOptions = {}): Promise<ApiResponse<T>> {
    if (isOfflineMode() || isBrowserOffline()) {
      void this.checkConnection();
      return { error: t('Offline mode is read-only. Reconnect and sign in before uploading.') };
    }
    let url: string;
    try {
      url = this.resolveUrl(endpoint);
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : t('Invalid API endpoint'),
      };
    }

    const headers: Record<string, string> = {
      'Content-Type': contentType,
      'Accept-Language': language,
    };
    if (this.csrfToken) headers['X-CSRF-Token'] = this.csrfToken;

    try {
      const response = options.onProgress ? await sendWithProgress(url, method, headers, blob, options.onProgress, options.signal) : await fetch(url, {
        method,
        headers,
        body: blob,
        credentials: 'include',
        signal: options.signal,
      });
      const contentTypeHeader = response.headers.get('content-type') || '';
      if (!contentTypeHeader.includes('application/json')) {
        return {
          status: response.status,
          error: getUnexpectedResponseMessage(response, contentTypeHeader),
        };
      }
      const data = await response.json();
      if (!response.ok) {
        if (data && typeof data === 'object') noticeComplianceRefusal(response.status, data);
        return {
          ...data,
          status: response.status,
          error: typeof data.error === 'string' ? data.error : getHttpErrorMessage(response.status, response.statusText),
        };
      }
      return { data };
    } catch (error) {
      if (options.signal?.aborted) throw error;
      return {
        error: getNetworkErrorMessage(error),
      };
    }
  }

  async post<T>(endpoint: string, body?: unknown, options: Pick<ApiRequestInit, 'headers' | 'signal' | 'keepalive'> = {}): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async put<T>(endpoint: string, body?: unknown, options: Pick<ApiRequestInit, 'headers' | 'signal'> = {}): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'PUT',
      body: JSON.stringify(body),
    });
  }

  async delete<T>(endpoint: string, body?: unknown, options: Pick<ApiRequestInit, 'signal'> = {}): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, { ...options, method: 'DELETE', body: body === undefined ? undefined : JSON.stringify(body) });
  }
}

export const api = new ApiClient();
