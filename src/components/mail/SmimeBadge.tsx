import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Lock, ShieldAlert, ShieldCheck, ShieldOff, ShieldQuestion, ShieldX, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Email } from '@/lib/mail-api';
import { certificateDay, encryptionWords, signatureWords, type SignatureState } from '@/lib/smime-api';
import { cn } from '@/lib/utils';
import { t } from '@/i18n';

const LOOK: Record<SignatureState, { icon: LucideIcon; className: string }> = {
  valid: { icon: ShieldCheck, className: 'text-success' },
  unverified: { icon: ShieldQuestion, className: 'text-muted-foreground' },
  invalid: { icon: ShieldX, className: 'text-destructive' },
  unchecked: { icon: ShieldAlert, className: 'text-warning' },
  sent: { icon: ShieldCheck, className: 'text-muted-foreground' },
  earlier_signed: { icon: ShieldOff, className: 'text-muted-foreground' },
};
const LINE = 'flex items-start gap-1.5 [&>svg]:mt-0.5 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0';

/**
 * What the server found about a message's S/MIME encryption and signature: a
 * lock, and beside it a short line in the signature's colour that opens the
 * signer and the reason. The names come from a stranger's certificate and are
 * shown as plain text. Ordinary mail has no line.
 */
export function SmimeBadge({ email }: { email: Email }) {
  const id = useId();
  // Tied to the message: another message never opens with this one's details.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const words = signatureWords(email);
  const lock = encryptionWords(email);
  if (!words && !lock) return null;
  const look = words && LOOK[words.state];
  const signer = email.smime_detail?.signer;
  const line = words && look && <><look.icon aria-hidden="true" className="h-4 w-4 shrink-0" /><span>{words.label}</span></>;
  const open = openFor === email.id;
  return (
    <div>
      {lock && (
        <span className={cn(LINE, 'mr-4 inline-flex align-top font-medium text-foreground')}>
          <Lock aria-hidden="true" />
          <span>{lock.label}{lock.locked && <>
            {' '}<Link to="/settings?section=mail" className="rounded-sm font-normal text-accent underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:-my-3 touch:inline-block touch:py-3">{t('Certificates in Settings')}</Link>
          </>}</span>
        </span>
      )}
      {words && look && (words.sentence || signer ? (
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpenFor(open ? null : email.id)}
          className={cn('-mx-1 inline-flex items-center gap-1.5 rounded-sm px-1 text-left font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:-my-3 touch:py-3', lock && 'align-top', look.className)}>
          {line}<ChevronDown aria-hidden="true" className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
        </button>
      ) : <p className={cn(LINE, lock && 'inline-flex align-top', look.className)}>{line}</p>)}
      {lock?.unsigned && <p className={cn(LINE, 'mt-1 text-warning')}><TriangleAlert aria-hidden="true" /><span>{t('Not signed: its content could have been changed on the way.')}</span></p>}
      {open && words && (
        <div id={id} className="mt-1 max-w-prose space-y-1 border-l-2 border-border pl-3">
          {words.sentence && <p>{words.sentence}</p>}
          {signer && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 break-words">
              <dt>{t('Signed by')}</dt><dd className="min-w-0 text-foreground">{signer.name}{signer.email && ` <${signer.email}>`}</dd>
              <dt>{t('Issued by')}</dt><dd className="min-w-0 text-foreground">{signer.issuer}</dd>
              <dt>{t('Valid until')}</dt><dd className="min-w-0 text-foreground">{certificateDay(signer.not_after)}</dd>
            </dl>
          )}
        </div>
      )}
    </div>
  );
}
