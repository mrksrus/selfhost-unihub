import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { useModules } from '@/hooks/use-modules';
import { fetchMailAccounts } from '@/hooks/use-mail-queries';
import { mailQueryKeys } from '@/lib/mail-api';
import { composePath, parseMailto } from '@/lib/mailto';
import { selectUserSetting, userSettingsQueryOptions } from '@/lib/settings-api';

/**
 * Where an email link goes for this person: a function giving UniHub's
 * composer page for a `mailto:` link (closing it comes back here), or null
 * when links open the device's mail app. Without Mail or a mail account
 * there is nothing to write from, so the device's mail app takes them.
 */
export function useEmailLink() {
  const behavior = useQuery({ ...userSettingsQueryOptions, select: selectUserSetting('email_link_behavior') }).data;
  const { canAccess } = useModules();
  const internal = behavior === 'internal' && canAccess('/mail');
  const accounts = useQuery({ queryKey: mailQueryKeys.accounts, queryFn: fetchMailAccounts, enabled: internal }).data;
  const { pathname, search } = useLocation();
  const writes = internal && !!accounts?.length;
  return useMemo(() => writes ? (link: string) => {
    const mail = parseMailto(link);
    return mail ? composePath(mail, pathname + search) : null;
  } : null, [writes, pathname, search]);
}
