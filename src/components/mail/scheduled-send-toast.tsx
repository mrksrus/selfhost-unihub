import { ToastAction } from '@/components/ui/toast';
import { formatWhen, sendDelayLabel } from '@/lib/mail-times';
import { t } from '@/i18n';

/** "Scheduled for …" with an Undo that cancels the schedule; the draft stays in Drafts either way. */
export function scheduledSendToast(sendAt: string, onUndo: () => void) {
  return {
    title: t('Scheduled for {when}', { when: formatWhen(sendAt) }),
    description: t('The message waits in Drafts until then.'),
    action: <ToastAction altText={t('Cancel the scheduled send')} onClick={onUndo}>{t('Undo')}</ToastAction>,
  };
}

/** "Sending in …" after Send with a send delay; Undo cancels the send and reopens the message. */
export function sendDelayToast(delaySeconds: number, onUndo: () => void) {
  return {
    title: t('Sending in {delay}', { delay: sendDelayLabel(delaySeconds) }),
    description: t('Undo keeps the message as a draft and opens it again.'),
    // Up to a minute on screen; a longer wait can still be cancelled in Drafts.
    duration: Math.min(delaySeconds, 60) * 1000,
    stays: true,
    action: <ToastAction altText={t('Undo send')} onClick={onUndo}>{t('Undo')}</ToastAction>,
  };
}
