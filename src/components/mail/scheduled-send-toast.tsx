import { ToastAction } from '@/components/ui/toast';
import { formatWhen } from '@/lib/mail-times';
import { t } from '@/i18n';

/** "Scheduled for …" with an Undo that cancels the schedule; the draft stays in Drafts either way. */
export function scheduledSendToast(sendAt: string, onUndo: () => void) {
  return {
    title: t('Scheduled for {when}', { when: formatWhen(sendAt) }),
    description: t('The message waits in Drafts until then.'),
    action: <ToastAction altText={t('Cancel the scheduled send')} onClick={onUndo}>{t('Undo')}</ToastAction>,
  };
}
