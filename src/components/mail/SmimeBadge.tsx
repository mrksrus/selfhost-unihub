import { useId, useState } from 'react';
import { ChevronDown, Lock, ShieldAlert, ShieldCheck, ShieldOff, ShieldQuestion, ShieldX, type LucideIcon } from 'lucide-react';
import type { Email } from '@/lib/mail-api';
import { certificateDay, signatureWords, type SignatureState } from '@/lib/smime-api';
import { cn } from '@/lib/utils';

const LOOK: Record<SignatureState, { icon: LucideIcon; className: string }> = {
  valid: { icon: ShieldCheck, className: 'text-success' },
  unverified: { icon: ShieldQuestion, className: 'text-muted-foreground' },
  invalid: { icon: ShieldX, className: 'text-destructive' },
  unchecked: { icon: ShieldAlert, className: 'text-warning' },
  sent: { icon: ShieldCheck, className: 'text-muted-foreground' },
  locked: { icon: Lock, className: 'text-foreground' },
  earlier_signed: { icon: ShieldOff, className: 'text-muted-foreground' },
};

/**
 * What the server found about a message's S/MIME signature: a short line in
 * the state's colour that opens the signer and the reason. The names come from
 * a stranger's certificate and are shown as plain text. Ordinary mail has no line.
 */
export function SmimeBadge({ email }: { email: Email }) {
  const id = useId();
  // Tied to the message: another message never opens with this one's details.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const words = signatureWords(email);
  if (!words) return null;
  const { icon: Icon, className } = LOOK[words.state];
  const signer = email.smime_detail?.signer;
  const line = <><Icon aria-hidden="true" className="h-4 w-4 shrink-0" /><span>{words.label}</span></>;
  if (!words.sentence && !signer) return <p className={cn('flex items-start gap-1.5 [&>svg]:mt-0.5', className)}>{line}</p>;
  const open = openFor === email.id;
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpenFor(open ? null : email.id)}
        className={cn('-mx-1 inline-flex items-center gap-1.5 rounded-sm px-1 text-left font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:-my-3 touch:py-3', className)}>
        {line}<ChevronDown aria-hidden="true" className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      {open && (
        <div id={id} className="mt-1 max-w-prose space-y-1 border-l-2 border-border pl-3">
          {words.sentence && <p>{words.sentence}</p>}
          {signer && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 break-words">
              <dt>Signed by</dt><dd className="min-w-0 text-foreground">{signer.name}{signer.email && ` <${signer.email}>`}</dd>
              <dt>Issued by</dt><dd className="min-w-0 text-foreground">{signer.issuer}</dd>
              <dt>Valid until</dt><dd className="min-w-0 text-foreground">{certificateDay(signer.not_after)}</dd>
            </dl>
          )}
        </div>
      )}
    </div>
  );
}
