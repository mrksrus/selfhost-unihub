import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ACCOUNT_CHANGED, ApiError, hasCode } from '@/lib/api-error';
import { invalidateMailQueries, mailQueryKeys } from '@/lib/mail-api';
import { useToast } from '@/hooks/use-toast';
import type { MailPurgePreview } from '@/components/mail/mail-page-model';
import { t } from '@/i18n';

/**
 * Disconnect (keeps local mail) and the guarded purge of the account's local
 * data: mail, attachments and its linked calendar. A disconnected account is
 * purged on its own; a connected one is disconnected and purged in one step
 * (`purgeDisconnects`). `onPurged` runs after local data was removed.
 */
export function useMailAccountRemoval(onPurged: () => void) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [accountToDelete, setAccountToDelete] = useState<string | null>(null);
  const [accountToPurge, setAccountToPurge] = useState<string | null>(null);
  const [purgeDisconnects, setPurgeDisconnects] = useState(false);
  const [purgeConfirmation, setPurgeConfirmation] = useState('');
  const [purgePreview, setPurgePreview] = useState<MailPurgePreview | null>(null);
  const [purgePreviewError, setPurgePreviewError] = useState<string | null>(null);
  // A preview requested for an earlier account must not fill a later dialog.
  const previewRequest = useRef(0);

  const deleteAccount = useMutation({
    mutationFn: async (id: string) => {
      const response = await api.delete(`/mail/accounts/${encodeURIComponent(id)}`);
      if (response.error) throw new ApiError(response);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['mail-accounts'] });
      void queryClient.invalidateQueries({ queryKey: mailQueryKeys.syncJobs });
      setAccountToDelete(null);
      toast({ title: t('Mail account disconnected'), description: t('Your local mail is retained. Reconnect in account settings with credentials.') });
    },
    onError: (error: Error) => {
      // Changed meanwhile (409): nothing was written; the list is read again.
      if (hasCode(error, ACCOUNT_CHANGED)) void queryClient.invalidateQueries({ queryKey: ['mail-accounts'] });
      toast({ title: t('Failed to disconnect account'), description: error.message, variant: 'destructive' });
    },
  });

  const openPurgePreview = async (id: string, { disconnect = false } = {}) => {
    const request = ++previewRequest.current;
    setAccountToDelete(null);
    setAccountToPurge(id);
    setPurgeDisconnects(disconnect);
    setPurgeConfirmation('');
    setPurgePreview(null);
    setPurgePreviewError(null);
    const response = await api.get<MailPurgePreview>(`/mail/accounts/${encodeURIComponent(id)}/purge-preview${disconnect ? '?disconnect=true' : ''}`);
    if (request !== previewRequest.current) return;
    if (response.error || !response.data || response.data.account_id !== id) {
      setPurgePreviewError(response.error || t('Could not verify the purge preview.'));
      return;
    }
    setPurgePreview(response.data);
  };

  const closePurge = () => {
    ++previewRequest.current;
    setAccountToPurge(null);
    setPurgePreview(null);
  };

  const purgeAccount = useMutation({
    // The server checks the typed address too.
    mutationFn: async ({ id, disconnect, address }: { id: string; disconnect: boolean; address: string }) => {
      const response = await api.delete(`/mail/accounts/${encodeURIComponent(id)}?purge=true${disconnect ? '&disconnect=true' : ''}&confirm_purge=${encodeURIComponent(address.trim())}`);
      if (response.error) throw new ApiError(response);
    },
    onSuccess: (_result, { disconnect }) => {
      void invalidateMailQueries(queryClient);
      setAccountToPurge(null);
      setPurgePreview(null);
      onPurged();
      toast({ title: disconnect ? t('Account removed with its mail') : t('Local mail account data deleted'),
        description: disconnect ? t('UniHub\'s copy is gone. Your mail stays at the provider.') : undefined });
    },
    onError: (error: Error) => {
      // A refused one-step delete may already have disconnected the account.
      void queryClient.invalidateQueries({ queryKey: ['mail-accounts'] });
      toast({ title: t('Not removed'), description: error.message, variant: 'destructive' });
    },
  });

  return {
    accountToDelete, requestDisconnect: setAccountToDelete, cancelDisconnect: () => setAccountToDelete(null), deleteAccount,
    accountToPurge, purgeDisconnects, openPurgePreview, closePurge, purgeConfirmation, setPurgeConfirmation, purgePreview, purgePreviewError, purgeAccount,
  };
}

export type MailAccountRemoval = ReturnType<typeof useMailAccountRemoval>;
