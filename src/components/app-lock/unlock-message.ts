import type { UnlockResult } from '@/hooks/use-app-lock';
import { t } from '@/i18n';
import { lockWords } from '@/components/app-lock/area-names';

/** What a refused try says, in plain words; null for a result that needs no sentence. */
export function unlockMessage(result: Exclude<UnlockResult, { ok: true }>): string | null {
  switch (result.reason) {
    case 'wrong': return t('That is not the PIN.');
    case 'wait': return t('Too many wrong PINs. Wait before the next try.');
    case 'invalid': return t('A PIN has 6 to 12 digits.');
    case 'signed-out': return t('Too many wrong PINs: this device is signed out.');
    case 'no-pin': return t('No PIN is set on this device.');
    case 'cancelled': return null;
    case 'lockout': return lockWords().lockout;
    case 'unavailable': return lockWords().unavailable;
    case 'pin-needed': return null;
  }
}
