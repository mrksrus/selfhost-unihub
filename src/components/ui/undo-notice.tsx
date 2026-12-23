import { ToastAction } from '@/components/ui/toast';
import { t } from '@/i18n';

/** A notice's Undo (or another way back): it stays 8 seconds rather than 5, and hovering or focusing it pauses it. Ctrl+Z presses it (KeyboardShortcuts). */
export const undoNotice = (altText: string, onClick: () => void, label = t('Undo')) => ({
  duration: 8000,
  action: <ToastAction data-undo altText={altText} onClick={onClick}>{label}</ToastAction>,
});
