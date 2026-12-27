import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound, Loader2, LockKeyhole, TriangleAlert } from 'lucide-react';
import type { ChatDeviceName, ChatEngine, ChatReadiness } from '@/lib/chat/types';
import { WrongPassphraseError } from '@/lib/chat/key-backup';
import { useToast } from '@/hooks/use-toast';
import { useSessionScope } from '@/lib/session-scope';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ChatPassphraseDialog, PassphraseFields } from '@/components/chat/ChatPassphrase';
import { AskForApproval } from '@/components/chat/ChatDeviceCode';
import { deviceNames, useChatSnapshot } from '@/components/chat/chat-state';
import { settingsHref } from '@/components/settings/settings-sections';
import { t } from '@/i18n';
import { HelpLink } from '@/help/HelpLink';

interface Props {
  engine: ChatEngine;
  /** `choose-passphrase` at the first Chat open, `waiting` on a device that is not in Chat yet, `enter-passphrase` on one that is in Chat without the history, or (`upgrade`) while the person's history key is still the earlier kind. */
  readiness: Extract<ChatReadiness, { state: 'choose-passphrase' | 'enter-passphrase' | 'waiting' }>;
  /** "Not now" on a device in Chat: its chats open without the history. Choosing and the upgrade cannot wait, and a waiting device leaves from the page's header. */
  onLater?: () => void;
  /** The person's devices in Chat that a new key was refused for. */
  newKeyRefused: ChatDeviceName[] | null;
}

const WORDS = {
  'choose-passphrase': { title: t('Choose a chat passphrase'), action: t('Set passphrase and open Chat'), busy: t('Setting up…'),
    text: t('Your messages are encrypted on your devices. Choosing a passphrase sets Chat up: colleagues can write to you from then on. The passphrase also lets a new phone or browser into your chats and brings your earlier messages to it.') },
  'enter-passphrase': { title: t('Enter your chat passphrase'), action: t('Get my earlier messages'), busy: t('Checking…'),
    text: t('New messages already arrive on this device. Only your chat passphrase brings your earlier messages to it.') },
  waiting: { title: t('This device is not in Chat yet'), action: t('Let this device in'), busy: t('Checking…'),
    text: t('Nothing of Chat reaches it until you let it in: no messages and no notifications.') },
} as const;
// The person's history key is still the earlier kind: nothing of Chat is sent until the passphrase gave them the new one, on any device.
const UPGRADE = { title: t('Chat\'s encryption is being strengthened'), action: t('Finish and open Chat'), busy: t('Checking…'),
  text: t('Enter your chat passphrase to finish. Only with it can your earlier messages be protected again, this time against quantum computers too.') } as const;
const UPGRADE_ANY_DEVICE = t('Any of your devices will do: this is simply the one you opened Chat on. Your other devices then ask for the passphrase once more; enter it there too, so that any of them can carry on if this one is lost or closed.');

/**
 * In place of the chats: where the chat passphrase is chosen at the first
 * Chat open, where a device that is not in Chat yet is let in (the
 * passphrase, or an approval on another device), and where a device in Chat
 * gets the person's history, or finishes the change to the stronger
 * encryption. The passphrase goes to the engine and nowhere
 * else; once it is taken the page shows the chats, and the list says how far
 * the earlier messages are.
 */
export function ChatPassphraseGate({ engine, readiness, onLater, newKeyRefused }: Props) {
  const id = useId();
  const { toast } = useToast();
  const scope = useSessionScope();
  const choosing = readiness.state === 'choose-passphrase';
  const waiting = readiness.state === 'waiting';
  const upgrade = readiness.state === 'enter-passphrase' && !!readiness.upgrade;
  const words = upgrade ? UPGRADE : WORDS[readiness.state];
  const snapshot = useChatSnapshot(engine);
  // What the person wrote while the key was not changed yet waits in the outbox.
  const unsent = upgrade && !!snapshot?.conversations.some(conversation => engine.thread(conversation.id)?.some(item => item.kind === 'message' && item.delivery === 'sending'));
  const Icon = waiting ? LockKeyhole : KeyRound;
  // A refusal from before this screen opened may be out of date: a device can have been signed out in Settings since.
  const [earlier] = useState(newKeyRefused);
  // The devices a new key waits for: the ones the server named just now, or the ones it will name.
  const inChat = (newKeyRefused !== earlier ? newKeyRefused : null) ?? (waiting ? readiness.approvers : []);
  // A device signed out a moment ago, in Settings, no longer stands in the way.
  useEffect(() => { if (waiting) void engine.sync().catch(() => undefined); }, [engine, waiting]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'change' | 'new-key' | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const passphrase = choosing ? chosen : typed;
    if (!passphrase || pending) return;
    setPending(true);
    setError(null);
    try {
      await (choosing ? engine.choosePassphrase(passphrase) : engine.enterPassphrase(passphrase));
    } catch (failure) {
      if (scope.ended) return;
      // The key was taken and the chats are open: only reading the earlier messages failed.
      if (engine.snapshot().holds_history_key) toast({ title: t('Your earlier messages could not all be fetched'), description: t('UniHub fetches the rest when the connection is back.'), variant: 'destructive' });
      else setError(failure instanceof WrongPassphraseError ? t('This is not your chat passphrase. Check for a typing mistake and try again.') : failure instanceof Error && failure.message ? failure.message : t('The passphrase was not taken.'));
    } finally {
      setPending(false);
    }
  };

  return (
    <>
    <form onSubmit={event => void submit(event)} className="mx-auto flex w-full max-w-md flex-col gap-6 py-6 md:py-10">
      <div className="space-y-2">
        <Icon aria-hidden="true" className="mb-4 h-8 w-8 text-accent" />
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-semibold tracking-tight">{words.title}</h2>
          <HelpLink article="chat-passphrase" label={t('Help with the chat passphrase')} newTab />
        </div>
        <p className="text-sm text-muted-foreground">{words.text}</p>
        {upgrade && <p className="text-sm text-muted-foreground">{UPGRADE_ANY_DEVICE}</p>}
        {unsent && <p className="text-sm">{t('Messages you wrote are waiting on this device. They are sent as soon as this is done.')}</p>}
      </div>

      {choosing ? <PassphraseFields onChange={setChosen} disabled={pending} autoFocus /> : (
        <div className="space-y-2">
          <Label htmlFor={id}>{t('Chat passphrase')}</Label>
          {/* No field takes the focus while there are two ways: on a phone the keyboard would cover the other one. */}
          <Input id={id} type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} autoFocus={!waiting} readOnly={pending} value={typed}
            aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} onChange={event => { setTyped(event.target.value); setError(null); }} />
        </div>
      )}

      {choosing && (
        <div className="space-y-3 text-sm">
          <p className="flex items-start gap-2.5 rounded-row bg-warning/10 px-3 py-2.5">
            <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <span>{t('Without the passphrase and without another signed-in device, a lost device means lost history. Nobody else can restore it: not your organisation, not an administrator.')}</span>
          </p>
          <p className="text-muted-foreground">{t('Do not use your sign-in password: the server sees that one every time you sign in. The passphrase never leaves your devices.')}</p>
        </div>
      )}

      <p id={`${id}-error`} role="alert" className="text-sm text-destructive empty:hidden">{error}</p>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" disabled={pending || !(choosing ? chosen : typed)}>
          {pending && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}
          {pending ? words.busy : words.action}
        </Button>
        {!choosing && !upgrade && onLater && <Button type="button" variant="outline" disabled={pending} onClick={onLater}>{t('Not now')}</Button>}
      </div>

      {waiting && (
        <div className="space-y-3 pt-2">
          <h3 className="text-sm font-medium">{t('Or approve on another device')}</h3>
          <AskForApproval engine={engine} readiness={readiness} />
        </div>
      )}

      {!choosing && (
        <div className="space-y-2 pt-2 text-sm text-muted-foreground">
          {upgrade && snapshot?.holds_history_key ? <>
            <p><span className="font-medium text-foreground">{t('Forgot it?')}</span> {t('This device holds your chat history, so you can set a new passphrase here with your account password. Nothing is lost that way.')}</p>
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => setDialog('change')}>{t('I forgot it…')}</Button>
          </> : <>
          {/* One piece of text after the label, as it always was: two pieces are shaped apart and shift by a fraction of a pixel. */}
          <p><span className="font-medium text-foreground">{t('Forgot it?')}</span>{upgrade ? t(' If another of your devices holds your chat history, open Chat there and choose “I forgot it”. Nothing is lost that way.')
            : t(' If another of your devices still shows your chats, set a new passphrase there under Settings › Chat. Nothing is lost that way.')}</p>
          {inChat.length ? <>
            <p>{t('A new key cannot be started while a device of yours is in Chat: {deviceNames}. If one of them is lost, sign it out first.', { deviceNames: deviceNames(inChat) })}</p>
            <Button asChild variant="outline" size="sm"><Link to={settingsHref('security')}>{t('Settings › Security and devices')}</Link></Button>
          </> : <>
            <p>{t('If none does, you can start a new key. Earlier messages are then lost, apart from those on this device.')}</p>
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => setDialog('new-key')}>{t('Start a new key…')}</Button>
          </>}
          </>}
        </div>
      )}
    </form>
    {/* Beside the form, not in it: the dialog has a form of its own. */}
    <ChatPassphraseDialog engine={engine} mode={dialog} onClose={() => setDialog(null)} />
    </>
  );
}
