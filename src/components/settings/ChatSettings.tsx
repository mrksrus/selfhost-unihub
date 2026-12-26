import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useChatEngine } from '@/hooks/use-chat-engine';
import { usePolicies } from '@/hooks/use-policies';
import { policyLock } from '@/lib/policies-api';
import { appNeedsUpdateForCalls, iosApp, type CallSetupCheck } from '@/lib/platform';
import { useCallSetup } from '@/hooks/use-call-setup';
import { useUserSettings } from '@/hooks/use-settings';
import type { UserSettingValues } from '@/lib/settings-api';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { ADMIN_REASON, allowedByFloor, policyReason } from '@/components/settings/setting-policy';
import { ChatPassphraseDialog } from '@/components/chat/ChatPassphrase';
import { useChatSnapshot } from '@/components/chat/chat-state';
import { t } from '@/i18n';

// The server cannot read a chat message, so "full" shows what "sender" shows; it stays a stored value for accounts that have it.
const DETAIL: { value: 'sender' | 'none'; label: string }[] = [
  { value: 'sender', label: t('Who it is from') },
  { value: 'none', label: t('Nothing, just “New message”') },
];
const DETAIL_ORDER = ['full', 'sender', 'none'] as const;

// What the encryption protects, one entry per sentence so each is easy to change.
const PROTECTION = [
  t('Your messages are encrypted on your device before they leave it.'),
  t('Someone who reads the server\'s database, a backup, its disks or its logs cannot read them, and neither can an administrator.'),
  t('Two methods protect them together, one of them made to hold against quantum computers: breaking one is not enough.'),
  t('This does not protect against a server that someone has changed to attack its users.'),
];
// What a phone needs for calls, as the app reports it.
const CALL_SETUP: Record<CallSetupCheck['id'], { label: string; description: string }> = {
  microphone: { label: t('Microphone'), description: t('Android cannot ask for it over the lock screen, so it is asked before your first call.') },
  full_screen: { label: t('Full-screen call screens'), description: t('An incoming call shows over the lock screen. Without it Android shows a banner.') },
  notifications: { label: t('Notifications'), description: t('While the app is closed, calls ring on this phone only while UniHub\'s notifications are on.') },
  background: { label: t('Allow in background'), description: t('The phone rings reliably while it sleeps.') },
};
const SCREENSHOTS = t('A browser cannot block screenshots. The Android app blocks them while Chat is open, and in the iPhone app a screenshot of Chat shows a black page.');

/**
 * Settings › Chat: what others see of the person (presence, read receipts),
 * what a chat notification shows (never a message's text), how long messages are kept and how large a
 * file may be for this person, calls, the passphrase of this device's history, and
 * what the encryption does and does not protect. The server applies the
 * three choices and an administrator's locks; the page only reflects them.
 */
export default function ChatSettings() {
  const { settings, values, change, unavailable } = useUserSettings();
  const { policies } = usePolicies();
  const engine = useChatEngine();
  const snapshot = useChatSnapshot(engine);
  const [dialog, setDialog] = useState<'change' | 'new-key' | null>(null);
  // A locked switch says why in the server's words.
  const lock = (key: 'chat_presence' | 'chat_read_receipts', policy: 'chat.presence' | 'chat.read_receipts') =>
    settings[key].locked ? policies[policy].reason ?? ADMIN_REASON : undefined;
  const detail = settings.chat_notification_detail;
  const state = snapshot?.readiness.state ?? 'starting';
  const upgrade = snapshot?.readiness.state === 'enter-passphrase' && !!snapshot.readiness.upgrade;
  const retention = policies['chat.retention_days'].value;
  const setup = useCallSetup();

  return (
    <>
      <SettingsSection title={t('Chat')} description={t('Saved with your account, so every device follows.')}>
        <SettingsRow label={t('Show when I have UniHub open')} htmlFor="chat-presence" lock={lock('chat_presence', 'chat.presence')}
          description={t('People you chat with see a dot at your name while UniHub is open. With this off, you do not see theirs either.')}>
          <Switch id="chat-presence" checked={values.chat_presence} disabled={unavailable || settings.chat_presence.locked} onCheckedChange={checked => change({ chat_presence: checked })} />
        </SettingsRow>
        <SettingsRow label={t('Read receipts')} htmlFor="chat-receipts" lock={lock('chat_read_receipts', 'chat.read_receipts')}
          description={t('The other person sees when you have read their message. With this off, you do not see it for yours either.')}>
          <Switch id="chat-receipts" checked={values.chat_read_receipts} disabled={unavailable || settings.chat_read_receipts.locked} onCheckedChange={checked => change({ chat_read_receipts: checked })} />
        </SettingsRow>
        <SettingsRow label={t('What a notification shows')} htmlFor="chat-detail" lock={detail.locked || DETAIL.some(option => !allowedByFloor(detail, DETAIL_ORDER, option.value)) ? policyReason(detail) : undefined}
          description={t('Who a message is from, or only that one arrived. Never its text: only your devices can read it.')}>
          <Select value={values.chat_notification_detail === 'none' ? 'none' : 'sender'} disabled={unavailable || detail.locked}
            onValueChange={value => change({ chat_notification_detail: value as UserSettingValues['chat_notification_detail'] })}>
            <SelectTrigger id="chat-detail" className="w-full sm:w-64"><SelectValue /></SelectTrigger>
            <SelectContent>
              {DETAIL.map(option => <SelectItem key={option.value} value={option.value} disabled={!allowedByFloor(detail, DETAIL_ORDER, option.value)}>{option.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title={t('Messages and files')} description={t('Set by your administrator.')}>
        <SettingsRow label={retention ? t('Messages are deleted after {days} days', { days: retention }) : t('Messages are kept')}
          description={<span className="block max-w-prose">{retention ? t('On the server and on your devices, in every chat you are in.') : t('Nothing is deleted on its own.')} {t('A chat with someone under a shorter time follows theirs and says so at its top.')}</span>} />
        <SettingsRow label={t('Files up to {size} MB', { size: policies['chat.attachment_max_mb'].value })} description={t('The largest file or voice message you can send in a chat.')} />
      </SettingsSection>

      <SettingsSection title={t('Calls')}>
        <SettingsRow label={t('Voice calls with a colleague')} lock={policyLock(policies['chat.calls'])}
          description={<span className="block max-w-prose">{t('Call from your chat with them or from their entry in Contacts. A call you miss stays in the chat. The sound is encrypted between the two devices and is not kept anywhere.')}</span>} />
        {appNeedsUpdateForCalls() && <SettingsBlock><p className="text-sm">{t('Update the UniHub app to get calls while it is closed.')}</p></SettingsBlock>}
        {iosApp() && <SettingsBlock><p className="text-sm">{t('Calls ring on this iPhone only while UniHub is open.')}</p></SettingsBlock>}
      </SettingsSection>

      {setup && (
        <SettingsSection title={t('Calls on this phone')} description={t('What the app needs to ring and to hold a call.')}>
          {setup.map(check => (
            <SettingsRow key={check.id} label={CALL_SETUP[check.id].label} description={CALL_SETUP[check.id].description}>
              {check.ok ? <span className="text-sm text-muted-foreground">{t('Allowed')}</span> : <Button variant="outline" onClick={check.fix}>{t('Allow…')}</Button>}
            </SettingsRow>
          ))}
        </SettingsSection>
      )}

      <SettingsSection title={t('Chat passphrase')} description={t('Without it and without another signed-in device, a lost device means lost history: nobody else can restore it.')}>
        {upgrade && (
          <SettingsRow label={t('Chat\'s encryption is being strengthened')} description={t('Enter your chat passphrase once, on any of your devices, to finish. Until then Chat sends nothing.')}>
            <Button asChild variant="outline"><Link to="/chat">{t('Open Chat')}</Link></Button>
          </SettingsRow>
        )}
        {snapshot?.holds_history_key ? (
          <SettingsRow label={t('This device has your chat history')} description={upgrade ? t('A new passphrase needs your account password, not the old passphrase. Setting one here also finishes the change.') : t('A new passphrase needs your account password, not the old passphrase.')}>
            <Button variant="outline" onClick={() => setDialog('change')}>{t('Set a new passphrase…')}</Button>
          </SettingsRow>
        ) : state === 'waiting' ? (
          <SettingsRow label={t('This device is not in Chat yet')} description={t('Let it in with your chat passphrase, or approve it on another of your devices.')}>
            <Button asChild variant="outline"><Link to="/chat">{t('Open Chat')}</Link></Button>
          </SettingsRow>
        ) : state === 'enter-passphrase' ? (
          <>
            {!upgrade && <SettingsRow label={t('This device does not have your earlier messages')} description={t('Enter the passphrase you chose on another device.')}>
              <Button asChild variant="outline"><Link to="/chat">{t('Enter passphrase')}</Link></Button>
            </SettingsRow>}
            <SettingsRow label={t('Forgot the passphrase?')} description={upgrade ? t('Set a new one on a device that holds your chat history. If none does, start a new key. Earlier messages are then lost, apart from those on this device.')
              : t('Set a new one on a device that still shows your chats. If none does, start a new key. Earlier messages are then lost, apart from those on this device.')}>
              <Button variant="outline" onClick={() => setDialog('new-key')}>{t('Start a new key…')}</Button>
            </SettingsRow>
          </>
        ) : state === 'choose-passphrase' ? (
          <SettingsRow label={t('No passphrase yet')} description={t('Chat asks you to choose one when you first open it.')}>
            <Button asChild variant="outline"><Link to="/chat">{t('Open Chat')}</Link></Button>
          </SettingsRow>
        ) : (
          <SettingsBlock>
            <p className="text-sm text-muted-foreground">{snapshot && 'reason' in snapshot.readiness ? snapshot.readiness.reason : t('Chat is starting on this device…')}</p>
          </SettingsBlock>
        )}
        <SettingsBlock>
          <p className="max-w-prose text-sm text-muted-foreground">{t('A new phone or browser gets nothing of Chat until you let it in. There are two ways: enter your chat passphrase on it, or approve it on a device that shows your chats, after checking that both show the same code. Either way your earlier messages come along.')}</p>
        </SettingsBlock>
      </SettingsSection>

      <SettingsSection title={t('What the encryption protects')}>
        <SettingsBlock className="max-w-prose space-y-2 text-sm">
          {PROTECTION.map(sentence => <p key={sentence}>{sentence}</p>)}
          <p className="text-muted-foreground">{SCREENSHOTS}</p>
        </SettingsBlock>
      </SettingsSection>

      {engine && <ChatPassphraseDialog engine={engine} mode={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}
