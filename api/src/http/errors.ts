import type { ApiError as ThrownError } from '../types';
import { Msg } from '../i18n';

// The one rule for what a client sees when a route or service throws. An error
// carrying a 4xx status describes the request and reaches the client with its
// status, code and message; anything else is a server failure whose text (a
// database driver's, a file system's) stays in the log.
class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  expose: boolean;
  /** The message with its values, for the request boundary to put into the reader's language; `message` is its English. */
  msg?: Msg;

  constructor(status: number, code: string, message: string | Msg, details?: unknown) {
    super(String(message));
    if (message instanceof Msg) this.msg = message;
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.expose = status >= 400 && status < 500;
  }
}

type Message = string | Msg;
/** A plain Error for a refusal helper of one file: as ApiError, a Msg stays beside its English `message` for the request boundary. */
const refusalError = <F extends object>(message: Message, fields: F) => Object.assign(new Error(String(message)), fields, message instanceof Msg ? { msg: message } : {});
const badRequest = (code: string, message: Message, details?: unknown) => new ApiError(400, code, message, details);
const unauthorized = (code: string, message: Message, details?: unknown) => new ApiError(401, code, message, details);
const forbidden = (code: string, message: Message, details?: unknown) => new ApiError(403, code, message, details);
const notFound = (code: string, message: Message, details?: unknown) => new ApiError(404, code, message, details);
const conflict = (code: string, message: Message, details?: unknown) => new ApiError(409, code, message, details);

// A type alias, not an interface: a route returns it where RouteResponse is expected.
type ClientErrorResponse = { error: Message; status: number; code?: string; details?: unknown };

// A change that waited too long for rows another change holds (MariaDB's
// lock wait timeout), or lost a deadlock after every retry
// (services/transactions.ts), was rolled back and did nothing; the request can simply
// be sent again. Nothing replays it here: a provider command is never sent
// twice by the server (final-step.ts takes its locks before the command).
const changeInProgress = (): ClientErrorResponse => ({ error: 'Another change is in progress. Try again in a moment.', status: 503, code: 'CHANGE_IN_PROGRESS' });
const isLockFailure = (error: unknown) => ['ER_LOCK_WAIT_TIMEOUT', 'ER_LOCK_DEADLOCK'].includes(String((error as { code?: unknown } | null | undefined)?.code));

// Route catch blocks and the request boundary answer a caught error through
// this: a 4xx with a message meant for the client keeps it, a lock
// failure is a 503 to try again, a 502 marked `expose: true` (a remote
// server's failure in UniHub's own words, nothing changed) or a 503 marked
// so (try again) keeps its status and message, everything else becomes the route's fallback text with
// status 500.
function clientError(error: unknown, fallback: string): ClientErrorResponse {
  if (isLockFailure(error)) return changeInProgress();
  const thrown = error as (ThrownError & { expose?: boolean; details?: unknown; msg?: Msg }) | null | undefined;
  const status = thrown?.status;
  const client = typeof status === 'number' && Number.isInteger(status) && status >= 400 && status < 500 && thrown!.expose !== false;
  if (client || ((status === 502 || status === 503) && thrown!.expose === true)) {
    return {
      error: thrown!.msg ?? (thrown!.message || fallback),
      status,
      ...(thrown!.code ? { code: thrown!.code } : {}),
      ...(thrown!.details !== undefined ? { details: thrown!.details } : {}),
    };
  }
  return { error: fallback, status: 500 };
}

export { ApiError, refusalError, badRequest, unauthorized, forbidden, notFound, conflict, clientError, changeInProgress, isLockFailure };
export type { ClientErrorResponse, Message };
