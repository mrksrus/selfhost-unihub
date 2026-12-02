import { useContext } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { can } from '@/lib/permissions';
import { androidApp } from '@/lib/platform';
import { AuthContext } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import type { MailAccount } from '@/lib/mail-api';
import { SIGN_IN_PROVIDERS, type SignInProvider } from '@/lib/sign-in-api';
import type { MailAccountEditor } from '@/hooks/use-mail-account-editor';

const LINK = 'rounded-sm text-accent underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:inline-block touch:py-3 touch:-my-3';

/**
 * The sign-in part of the mail account dialog, for the provider the mailbox
 * signs in at: who has to set the sign-in up, what happens at the provider,
 * the wait while the person is there (the Android app; a browser leaves the
 * page), and why a sign-in was refused. A saved account that waits for its
 * sign-in gets the button here; a new one signs in with the dialog's own button.
 */
export function ProviderSignInNote({ provider, editor, account, available, convert = false }: {
  provider: SignInProvider; editor: MailAccountEditor; account: MailAccount | null; available: boolean | undefined;
  /** An account that signs in with a password and can sign in at the provider instead. */
  convert?: boolean;
}) {
  const user = useContext(AuthContext)?.user;
  const { name, settings, settingsName, setUp, consent, note } = SIGN_IN_PROVIDERS[provider];
  const { busy, cancel } = editor.signIn;
  // Only this provider's sign-in shows here: another one's wait or refusal is not this mailbox's.
  const state = editor.signIn.state.phase !== 'idle' && editor.signIn.state.provider === provider ? editor.signIn.state : { phase: 'idle' as const };
  const again = !!account && !convert && !account.is_active;

  if (available === undefined) return <p role="status" className="text-sm text-muted-foreground">Checking the {name} sign-in…</p>;
  if (!available) return (
    <p className="rounded-md border border-border bg-muted/40 p-3 text-sm">
      {name} sign-in is not set up on this server.{' '}
      {can(user, 'server.settings') ? <>{setUp} under <Link to={settings} className={LINK}>{settingsName}</Link>.</>
        : provider === 'google' ? 'Your administrator has to set up Google first, under Server settings, Google.' : `An administrator sets it up under ${settingsName}.`}
    </p>
  );
  return (
    <div className={again ? 'space-y-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-sm' : 'space-y-2 text-sm'}>
      {account && !convert && <p className="break-words"><span className="text-muted-foreground">Mailbox </span><span className="font-medium">{account.email_address}</span></p>}
      {again && <p>{account.disconnected_at ? 'Disconnected. Sign in again to go on syncing and sending.'
        : `This mailbox waits for you to sign in at ${name} again. Your mail is kept, and changes you made meanwhile are applied afterwards.`}</p>}
      {/* Which mailbox it is, the provider says only on the way back: the dialog names it before the person leaves. */}
      {(again || convert || !account) && <p className="text-muted-foreground">
        {account ? `Sign in as ${account.username || account.email_address}: another account is refused.`
          : `You sign in on ${name}'s page and come back here; UniHub never sees your ${name} password. The mailbox is the account you sign in with there.`}
        {/* Google lets a person untick single permissions; without mail's the sign-in is refused. */}
        {provider === 'google' && ' Leave what Google asks about ticked: mail, and the calendar if you want it here.'}
        {androidApp() && ` ${name}'s page opens in your phone's browser.`}
      </p>}
      {state.phase === 'waiting' && !state.resumed && (
        <p role="status" className="flex items-start gap-2">
          <Loader2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
          <span>Waiting for you at {name}. Finish the sign-in in your browser, then come back to UniHub.</span>
        </p>
      )}
      {state.phase === 'failed' && (
        <p role="alert" className="text-destructive">
          {state.error}
          {state.code === 'admin_consent_required' && consent}
        </p>
      )}
      {(again || convert || state.phase === 'waiting') && (
        <div className="flex flex-wrap gap-2">
          {(again || convert) && (
            <Button type="button" size="sm" variant={convert ? 'outline' : 'default'} disabled={busy} onClick={() => editor.signInAgain(account!)}>
              {state.phase === 'starting' && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
              {convert ? `Sign in with ${name} instead` : 'Sign in again'}
            </Button>
          )}
          {state.phase === 'waiting' && <Button type="button" size="sm" variant="outline" onClick={cancel}>Cancel sign-in</Button>}
        </div>
      )}
      {note && <p className="text-muted-foreground">{note}</p>}
    </div>
  );
}
