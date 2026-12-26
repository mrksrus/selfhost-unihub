import { ToastAction } from '@/components/ui/toast';
import { ApiError } from '@/lib/api-error';
import { t } from '@/i18n';

/**
 * The toast for a send that did not succeed. When the server cannot tell
 * whether the message went out (or is still sending it), the person checks
 * Sent; sending again is their decision, offered as an action that starts a
 * new send rather than repeating the first one.
 */
export function sendFailureToast(error: unknown, sendAgain: () => void, sendSigned?: () => void) {
  const code = error instanceof ApiError ? error.code : undefined;
  const description = error instanceof Error ? error.message : undefined;
  // SCHEDULED_SEND_IN_PROGRESS: the stored draft is being sent (by its schedule), so it cannot be saved or sent again now.
  if (code === 'SEND_IN_PROGRESS' || code === 'SCHEDULED_SEND_IN_PROGRESS') return { title: t('Still sending'), description, duration: 8000 };
  if (code === 'SEND_OUTCOME_UNKNOWN' || code === 'IDEMPOTENCY_KEY_REUSED') {
    return {
      title: t('The email may have been sent'),
      description,
      variant: 'destructive' as const,
      duration: 20000,
      action: <ToastAction altText={t('Send the email again')} onClick={sendAgain}>{t('Send again')}</ToastAction>,
    };
  }
  // Somebody has no certificate to encrypt to (the server names them): sending it readable is the person's decision.
  if (code === 'SMIME_NO_RECIPIENT_CERTIFICATE' && sendSigned) {
    return {
      title: t('Not sent: it cannot be encrypted for everyone'),
      description,
      variant: 'destructive' as const,
      duration: 20000,
      action: <ToastAction altText={t('Send signed, not encrypted')} onClick={sendSigned}>{t('Send signed, not encrypted')}</ToastAction>,
    };
  }
  return { title: t('Failed to send email'), description, variant: 'destructive' as const, duration: 8000 };
}
