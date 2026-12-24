import { queryOptions } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { unwrap } from '@/lib/api-error';
import type { ServerMailFailure, ServerMailResponse, ServerMailSaveRequest, ServerMailTestResponse } from '../../api/src/contracts/server-mail';
import { t } from '@/i18n';

export type { InvitationMail, ServerMailResponse, ServerMailSecurity, ServerMailSettings, ServerMailTestResponse } from '../../api/src/contracts/server-mail';

// Server mail: the mail server UniHub itself sends from (Server › Server
// mail). Every administrator reads it and sends the test; the owner saves
// and removes it.

export const serverMailQueryOptions = queryOptions({
  queryKey: ['admin', 'server-mail'] as const,
  queryFn: async ({ signal }) => unwrap(await api.get<ServerMailResponse>('/admin/server-mail', { signal }))!,
});
export const saveServerMail = async (input: ServerMailSaveRequest) => unwrap(await api.put('/admin/server-mail', input));
export const removeServerMail = async (currentPassword: string) => unwrap(await api.delete('/admin/server-mail', { current_password: currentPassword }));
export const testServerMail = async () => unwrap(await api.post<ServerMailTestResponse>('/admin/server-mail/test'))!;

/** Why the last mail was not sent; the settings keep only the kind. */
export const SERVER_MAIL_FAILURES: Record<ServerMailFailure, string> = {
  not_set_up: t('Server mail was not set up.'),
  host_blocked: t('The mail server is not allowed.'),
  tls_untrusted: t('The mail server\'s certificate could not be verified.'),
  auth_failed: t('The mail server refused the user name or password.'),
  refused: t('The mail server refused the mail.'),
  unreachable: t('The mail server could not be reached.'),
  limited: t('Too many mails went to one address within an hour.'),
};

/** Whether a setup link is also mailed to the person, and the administrator's note for that mail. */
export type MailChoice = { send: boolean; note: string };
export const NO_MAIL: MailChoice = { send: false, note: '' };
/** The choice as the request carries it. */
export const mailInput = ({ send, note }: MailChoice) => (send ? { send_mail: true, ...(note.trim() ? { note: note.trim() } : {}) } : {});
