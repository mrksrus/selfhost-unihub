import { useContext } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { can } from '@/lib/permissions';
import { androidApp } from '@/lib/platform';
import { AuthContext } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import type { MailAccount } from '@/lib/mail-api';
import type { MailAccountEditor } from '@/hooks/use-mail-account-editor';

/** Where Microsoft 365 mail is read: an account on it that signs in with a password can sign in at Microsoft instead. */
export const MICROSOFT_IMAP_HOST = 'outlook.office365.com';

const LINK = 'rounded-sm text-accent underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:inline-block touch:py-3 touch:-my-3';

/**
 * The Microsoft part of the mail account dialog: who has to set the sign-in
 * up, what happens at Microsoft, the wait while the person is there (the
 * Android app; a browser leaves the page), and why a sign-in was refused.
 * A saved account that waits for its sign-in gets the button here; a new
 * one signs in with the dialog's own button.
 */
export function MicrosoftSignInNote({ editor, account, available, convert = false }: {
  editor: MailAccountEditor; account: MailAccount | null; available: boolean | undefined;
  /** An account that signs in with a password and can sign in at Microsoft instead. */
  convert?: boolean;
}) {
  const user = useContext(AuthContext)?.user;
  const { state, busy, cancel } = editor.microsoft;
  const again = !!account && !convert && !account.is_active;

  if (available === undefined) return <p role="status" className="text-sm text-muted-foreground">Checking the Microsoft sign-in…</p>;
  if (!available) return (
    <p className="rounded-md border border-border bg-muted/40 p-3 text-sm">
      Microsoft sign-in is not set up on this server.{' '}
      {can(user, 'server.settings') ? <>Enter the app registration under <Link to="/admin/microsoft" className={LINK}>Server settings, Microsoft 365</Link>.</>
        : 'An administrator sets it up under Server settings, Microsoft 365.'}
    </p>
  );
  return (
    <div className={again ? 'space-y-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-sm' : 'space-y-2 text-sm'}>
      {account && !convert && <p className="break-words"><span className="text-muted-foreground">Mailbox </span><span className="font-medium">{account.email_address}</span></p>}
      {again && <p>{account.disconnected_at ? 'Disconnected. Sign in again to go on syncing and sending.'
        : 'This mailbox waits for you to sign in at Microsoft again. Your mail is kept, and changes you made meanwhile are applied afterwards.'}</p>}
      {/* Which mailbox it is, Microsoft says only on the way back: the dialog names it before the person leaves. */}
      {(again || convert || !account) && <p className="text-muted-foreground">
        {account ? `Sign in as ${account.username || account.email_address}: another account is refused.`
          : 'You sign in on Microsoft\'s page and come back here; UniHub never sees your Microsoft password. The mailbox is the account you sign in with there.'}
        {androidApp() && ' Microsoft\'s page opens in your phone\'s browser.'}
      </p>}
      {state.phase === 'waiting' && !state.resumed && (
        <p role="status" className="flex items-start gap-2">
          <Loader2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
          <span>Waiting for you at Microsoft. Finish the sign-in in your browser, then come back to UniHub.</span>
        </p>
      )}
      {state.phase === 'failed' && (
        <p role="alert" className="text-destructive">
          {state.error}
          {state.code === 'admin_consent_required' && ' They grant it in the Microsoft Entra admin center: App registrations, UniHub, API permissions, “Grant admin consent”.'}
        </p>
      )}
      {(again || convert || state.phase === 'waiting') && (
        <div className="flex flex-wrap gap-2">
          {(again || convert) && (
            <Button type="button" size="sm" variant={convert ? 'outline' : 'default'} disabled={busy} onClick={() => editor.signInAgain(account!)}>
              {state.phase === 'starting' && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
              {convert ? 'Sign in with Microsoft instead' : 'Sign in again'}
            </Button>
          )}
          {state.phase === 'waiting' && <Button type="button" size="sm" variant="outline" onClick={cancel}>Cancel sign-in</Button>}
        </div>
      )}
    </div>
  );
}
