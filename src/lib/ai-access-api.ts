// AI access over MCP as the pages use it (api/src/routes/ai-access.ts): the
// Connect page an AI client sends the person to, the person's connections,
// and an administrator's view of a person's. The server decides what may be
// offered; these only carry it.
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import { can } from '@/lib/permissions';
import { useModules } from '@/hooks/use-modules';
import type { EffectivePolicies } from '@/lib/policies-api';
import type { AiLevel } from '../../api/src/contracts/policies';
import { t, tc } from '@/i18n';

export type { AiLevel };
export type AiModule = 'mail' | 'contacts' | 'calendar' | 'recordings';
export type AiKind = 'personal' | 'admin';
export type AiLevels = Partial<Record<AiModule, AiLevel>>;

export const AI_MODULES: readonly AiModule[] = ['mail', 'contacts', 'calendar', 'recordings'];
export const AI_LEVELS: readonly AiLevel[] = ['off', 'read', 'read_write'];
export const AI_MODULE_NAMES: Record<AiModule, string> = { mail: t('Mail'), contacts: t('Contacts'), calendar: t('Calendar and ToDo'), recordings: t('Recordings') };
export const AI_LEVEL_NAMES: Record<AiLevel, string> = { off: t('Off'), read: tc('level', 'Read'), read_write: t('Read and write') };
export const aiRank = (level: AiLevel) => AI_LEVELS.indexOf(level);
/** What a connection may do in a module, each a whole phrase of its own. */
const LEVEL_LINES: Record<AiModule, Record<Exclude<AiLevel, 'off'>, string>> = {
  mail: { read: t('Mail: read'), read_write: t('Mail: read and write') },
  contacts: { read: t('Contacts: read'), read_write: t('Contacts: read and write') },
  calendar: { read: t('Calendar and ToDo: read'), read_write: t('Calendar and ToDo: read and write') },
  recordings: { read: t('Recordings: read'), read_write: t('Recordings: read and write') },
};

/** GET /api/ai/authorize: the AI client's request as checked, and what the page may offer. */
export interface AuthorizeAnswer {
  client: { id: string; name: string; redirect_host: string };
  /** The most each module may get: the administrator's levels, and off for a module the person cannot use. */
  ceilings: Record<AiModule, AiLevel>;
  lifetimes: number[];
  default_days: number;
  admin_available: boolean;
  /** Where Cancel sends the browser: back to the AI client, refused. */
  deny_url: string;
}

export interface AiConnection {
  id: string; client_name: string; redirect_host: string; kind: AiKind; levels: AiLevels;
  created_at: string; expires_at: string; last_used_at: string | null;
}

/** The AI client's request exactly as the address carries it; the server reads the parameters it knows. */
const requestOf = (search: string) => Object.fromEntries(new URLSearchParams(search));

export const authorizeQueryKey = (search: string) => ['ai', 'authorize', search] as const;
export async function fetchAuthorizeRequest(search: string, signal?: AbortSignal): Promise<AuthorizeAnswer> {
  const answer = unwrap(await api.get<AuthorizeAnswer>(`/ai/authorize${search}`, { signal }));
  if (!answer?.client) throw new Error(t('The server did not answer with the request.'));
  return answer;
}

/** The person's answer, with their password and second factor; the server answers where to send the browser. */
export async function approveAuthorizeRequest(search: string, choice: { kind: AiKind; levels: AiLevels; days: number; password: string; code: string }): Promise<string> {
  const answer = unwrap(await api.post<{ redirect: string }>('/ai/authorize', {
    request: requestOf(search), kind: choice.kind, levels: choice.levels, days: choice.days, current_password: choice.password, code: choice.code,
  }));
  if (!answer?.redirect) throw new Error(t('The server did not say where to return to.'));
  return answer.redirect;
}

/** The person's connections, and the most any of them may do now (the administrator's levels). */
export interface AiConnections { connections: AiConnection[]; ceilings: Record<AiModule, AiLevel> }
export const aiConnectionsQueryKey = ['ai', 'connections'] as const;
export async function fetchAiConnections(signal?: AbortSignal): Promise<AiConnections> {
  const answer = unwrap(await api.get<Partial<AiConnections>>('/ai/connections', { signal }));
  // Without the server's word nothing can be raised: every level above off stays greyed.
  return { connections: answer?.connections ?? [], ceilings: answer?.ceilings ?? { mail: 'off', contacts: 'off', calendar: 'off', recordings: 'off' } };
}
/** Other levels for the modules named. More than the connection has needs the password and a code; the server answers what it saved. */
export async function changeAiConnection(id: string, change: { levels: AiLevels; password?: string; code?: string }): Promise<AiLevels> {
  const answer = unwrap(await api.put<{ levels: AiLevels }>(`/ai/connections/${encodeURIComponent(id)}`, { levels: change.levels, current_password: change.password, code: change.code }));
  if (!answer?.levels) throw new Error(t('The server did not answer with what it saved.'));
  return answer.levels;
}
export const revokeAiConnection = async (id: string) => unwrap(await api.delete(`/ai/connections/${encodeURIComponent(id)}`));

export const personAiConnectionsQueryKey = (userId: string) => ['admin', 'users', userId, 'ai-connections'] as const;
export async function fetchPersonAiConnections(userId: string, signal?: AbortSignal): Promise<AiConnection[]> {
  return unwrap(await api.get<{ connections: AiConnection[] }>(`/admin/users/${encodeURIComponent(userId)}/ai-connections`, { signal }))?.connections ?? [];
}
export const revokePersonAiConnection = async (userId: string, id: string, currentPassword: string) =>
  unwrap(await api.delete(`/admin/users/${encodeURIComponent(userId)}/ai-connections/${encodeURIComponent(id)}`, { current_password: currentPassword }));

export const mcpAddressQueryKey = ['ai', 'mcp-address'] as const;
/**
 * The address to give an AI client: the one the server itself announces to
 * them (OAuth discovery, outside /api), so the page never guesses it from
 * the address bar. null while AI access is off.
 */
export async function fetchMcpAddress(signal?: AbortSignal): Promise<string | null> {
  const response = await fetch(new URL('/.well-known/oauth-protected-resource', new URL(import.meta.env.VITE_API_URL || '/api', location.href)), { signal, credentials: 'omit' });
  if (response.status === 404) return null;
  const resource = response.ok ? (await response.json().catch(() => null) as { resource?: unknown } | null)?.resource : null;
  if (typeof resource !== 'string') throw new Error(t('The server did not answer with its address for AI clients.'));
  return resource;
}

/**
 * Whether the person can connect anything, as the Connect page's server check decides it: AI access on, and a module
 * that is on for them and open to AI, or the administration tools.
 */
export function aiAccessOffered(policies: EffectivePolicies, user: Parameters<typeof can>[0], isEnabled: (module: AiModule) => boolean) {
  if (policies['ai.access'].value !== 'on') return false;
  return AI_MODULES.some(module => isEnabled(module) && policies[`ai.${module}`].value !== 'off') || (policies['ai.admin'].value === 'on' && can(user, 'server.settings'));
}

/** Whether Settings › AI access is listed: while the person can connect, or still has a connection to revoke. */
export function useAiAccessShown(policies: EffectivePolicies, user: Parameters<typeof can>[0]) {
  const offered = aiAccessOffered(policies, user, useModules().isEnabled);
  const kept = useQuery({ queryKey: aiConnectionsQueryKey, queryFn: ({ signal }) => fetchAiConnections(signal), enabled: !!user && !offered }).data?.connections.length;
  return offered || !!kept;
}

/** What a connection may do, a line per module; an administration connection has none. */
export const levelLines = (levels: AiLevels) => AI_MODULES.flatMap(module => {
  const level = levels[module];
  return level && level !== 'off' ? [LEVEL_LINES[module][level]] : [];
});

/** How a log names a connection: the start of its id, which its row in the connection lists shows too. */
export const connectionRef = (id: string) => id.slice(0, 8);

// ── Coming back to the Connect page after signing in ─────────────

const CONNECT_PATH = '/ai/connect';
const RETURN_MS = 10 * 60 * 1000;
/**
 * The link state the Connect page hands the sign-in page: the request's
 * query, and when. It lives in this tab's history entry only, is used by the
 * next sign-in there and not after ten minutes, so a request left on a
 * shared computer does not wait for whoever signs in later.
 */
export const connectReturnState = (search: string, now = Date.now()) => ({ aiConnect: { search, at: now } });
/** Where the sign-in page goes instead of the start page; null without a fresh Connect request. */
export function connectReturnPath(state: unknown, now = Date.now()): string | null {
  const kept = (state as { aiConnect?: { search?: unknown; at?: unknown } } | null)?.aiConnect;
  if (!kept || typeof kept.search !== 'string' || typeof kept.at !== 'number' || now - kept.at > RETURN_MS || now < kept.at) return null;
  return `${CONNECT_PATH}${kept.search.startsWith('?') ? kept.search : ''}`;
}
