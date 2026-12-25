import { useContext } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { can } from '@/lib/permissions';
import { opensLinksOutside } from '@/lib/platform';
import { AuthContext } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import type { MailAccount } from '@/lib/mail-api';
import { SIGN_IN_PROVIDERS, type SignInProvider } from '@/lib/sign-in-api';
import type { MailAccountEditor } from '@/hooks/use-mail-account-editor';
import { t } from '@/i18n';
import { rich } from '@/i18n/rich';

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

  if (available === undefined) return <p role="status" className="text-sm text-muted-foreground">{t('Checking the {name} sign-in…', { name })}</p>;
  if (!available) return (
    <p className="rounded-row bg-muted p-3 text-sm">
      {t('{name} sign-in is not set up on this server.', { name })}{' '}
      {can(user, 'server.settings') ? rich('{setUp} under <a>{settingsName}</a>.', { a: text => <Link to={settings} className={LINK}>{text}</Link> }, { setUp, settingsName })
        : provider === 'google' ? t('Your administrator has to set up Google first, under Server settings, Google.') : t('An administrator sets it up under {settingsName}.', { settingsName })}
    </p>
  );
  return (
    <div className={again ? 'space-y-2 rounded-row bg-warning/10 p-3 text-sm' : 'space-y-2 text-sm'}>
      {account && !convert && <p className="break-words"><span className="text-muted-foreground">{t('Mailbox')} </span><span className="font-medium">{account.email_address}</span></p>}
      {again && <p>{account.disconnected_at ? t('Disconnected. Sign in again to go on syncing and sending.')
        : t('This mailbox waits for you to sign in at {name} again. Your mail is kept, and changes you made meanwhile are applied afterwards.', { name })}</p>}
      {/* Which mailbox it is, the provider says only on the way back: the dialog names it before the person leaves. */}
      {(again || convert || !account) && <p className="text-muted-foreground">
        {account ? t('Sign in as {address}: another account is refused.', { address: account.username || account.email_address })
          : t('You sign in on {name}\'s page and come back here; UniHub never sees your {name} password. The mailbox is the account you sign in with there.', { name })}
        {/* Google lets a person untick single permissions; without mail's the sign-in is refused. */}
        {provider === 'google' && t(' Leave what Google asks about ticked: mail, and the calendar if you want it here.')}
        {opensLinksOutside() && t(' {name}\'s page opens in your phone\'s browser.', { name })}
      </p>}
      {state.phase === 'waiting' && !state.resumed && (
        <p role="status" className="flex items-start gap-2">
          <Loader2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
          <span>{t('Waiting for you at {name}. Finish the sign-in in your browser, then come back to UniHub.', { name })}</span>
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
              {convert ? t('Sign in with {name} instead', { name }) : t('Sign in again')}
            </Button>
          )}
          {state.phase === 'waiting' && <Button type="button" size="sm" variant="outline" onClick={cancel}>{t('Cancel sign-in')}</Button>}
        </div>
      )}
      {note && <p className="text-muted-foreground">{note}</p>}
    </div>
  );
}
