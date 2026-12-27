import { Link } from 'react-router-dom';
import { Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { settingsHref } from '@/components/settings/settings-sections';
import type { MailModeImpactReview } from '@/hooks/use-mail-mode-impact';
import type { MailAccount } from '@/lib/mail-api';
import { t, tn } from '@/i18n';
import { formatNumber } from '@/i18n/format';
import { rich } from '@/i18n/rich';


/** Address typed to confirm a change that removes mail from UniHub. Shared by the account dialog and the upgrade gate. */
export function TypedAddressConfirm({ id, address, value, onChange, matches }: {
  id: string; address: string; value: string; onChange: (value: string) => void; matches: boolean;
}) {
  return <div className="space-y-1.5">
    <Label htmlFor={id}>{rich('Type <a>{address}</a> to confirm', { a: text => <span className="break-all font-mono text-xs">{text}</span> }, { address })}</Label>
    <Input id={id} value={value} onChange={event => onChange(event.target.value)} autoComplete="off" autoCapitalize="none"
      spellCheck={false} inputMode="email" placeholder={address} aria-invalid={value.trim() !== '' && !matches}
      aria-describedby={value.trim() !== '' && !matches ? `${id}-mismatch` : undefined} />
    {value.trim() !== '' && !matches && <p id={`${id}-mismatch`} className="text-xs text-muted-foreground">
      {t('This doesn’t match the account address yet.')}
    </p>}
  </div>;
}

/**
 * The pre-save step for an existing account: what the new mode or windows
 * remove from UniHub (never from the server), an optional backup, and the
 * typed address when anything would be removed.
 */
export function MailModeImpactPanel({ account, review, typedAddress, onTypedAddressChange, saveError }: {
  account: MailAccount;
  review: MailModeImpactReview;
  typedAddress: string;
  onTypedAddressChange: (value: string) => void;
  saveError: string | null;
}) {
  if (!review.visible) return null;
  const impact = review.impact;
  const removals = impact?.total_removals ?? 0;
  const breakdown = impact ? [
    [impact.local_only, t('no longer on the server: UniHub has the only copy')],
    [impact.outside_window, t('older than the mail window')],
    [impact.outside_trash_window, t('in trash or spam, older than its window')],
    [impact.gmail_duplicates, t('extra Gmail copies of the same message')],
    [impact.local_duplicates, t('local copies of messages also downloaded from the server')],
  ].filter(([count]) => Number(count) > 0) as [number, string][] : [];

  return <section aria-labelledby="mail-mode-impact-title" aria-live="polite"
    className="space-y-3 rounded-row bg-warning/10 p-3 text-sm">
    <h3 id="mail-mode-impact-title" className="font-medium">{t('Before you save')}</h3>
    {review.switchingToSync && <p>
      {t('Sync makes the server the source of truth. Mail that is no longer on the server is removed from UniHub with its files and cannot be brought back. This includes mail another app deleted there; UniHub cannot count it before you save.')}
    </p>}
    {review.loading ? <p role="status" className="flex items-center gap-2 text-muted-foreground">
      <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />{t('Checking what changes in UniHub…')}
    </p> : review.error ? <div role="alert" className="space-y-2">
      <p className="text-destructive">{t('Couldn’t check how many emails would be removed: {error}', { error: review.error })}</p>
      <p className="text-muted-foreground">{t('You can still save after confirming below, or try again.')}</p>
      <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={review.retry}>{t('Try again')}</Button>
    </div> : impact && <div className="space-y-2">
      <p data-testid="mail-mode-impact-total" className={removals > 0 ? 'font-medium text-foreground' : 'text-muted-foreground'}>
        {removals > 0 ? tn('{n} email will be removed from UniHub.', '{n} emails will be removed from UniHub.', removals, { n: formatNumber(removals) })
          : review.switchingToSync ? t('UniHub knows of no email that would be removed.') : t('Nothing will be removed from UniHub.')}
      </p>
      {breakdown.length > 0 && <ul className="space-y-0.5 text-xs text-muted-foreground">
        {breakdown.map(([count, text]) => <li key={text}><span className="tabular-nums">{formatNumber(count)}</span> {text}</li>)}
      </ul>}
      {impact.notes.length > 0 && <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
        {impact.notes.map(note => <li key={note}>{note}</li>)}
      </ul>}
    </div>}
    {(removals > 0 || review.switchingToSync || review.error) && <ExportFirstLink />}
    {review.requiresAddress && <TypedAddressConfirm id="mail-mode-confirm-address" address={account.email_address}
      value={typedAddress} onChange={onTypedAddressChange} matches={review.addressOk} />}
    {saveError && <p role="alert" className="text-destructive">{saveError}</p>}
  </section>;
}

/** A copy of the mail before UniHub removes some: Settings › Export my data. */
export function ExportFirstLink({ label = t('Export my mail first') }: { label?: string }) {
  return <Button asChild size="sm" variant="outline" className="h-8 text-xs">
    <Link to={settingsHref('export')}><Download aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />{label}</Link>
  </Button>;
}
