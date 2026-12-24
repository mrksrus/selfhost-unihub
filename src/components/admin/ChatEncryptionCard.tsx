import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { chatEncryptionQueryKey, fetchChatEncryption } from '@/lib/admin-api';
import { Button } from '@/components/ui/button';
import { SettingsBlock, SettingsRow, SettingsSection } from '@/components/settings/SettingsLayout';
import { ROW_LINK } from '@/components/admin/person-words';
import { t, tn } from '@/i18n';
import { formatDate, formatNumber } from '@/i18n/format';

const day = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'long', year: 'numeric' });
const earlier = (amount: number) => tn('{n} earlier message', '{n} earlier messages', amount, { n: formatNumber(amount) });

/**
 * Server settings: how far the change of Chat to encryption that also holds
 * against quantum computers has come. Each person's own device does the work
 * once they entered their chat passphrase, so the server can only count: who
 * has not yet, how many earlier messages are still under the old encryption,
 * and how many chats still use it for new messages. Nothing here is content.
 */
export function ChatEncryptionCard() {
  const { data } = useQuery({ queryKey: chatEncryptionQueryKey, queryFn: ({ signal }) => fetchChatEncryption(signal) });
  // Nobody has set Chat up: nothing has to change.
  if (!data?.accounts) return null;
  const left = data.accounts - data.upgraded;
  const away = left - data.waiting.length;
  const end = data.window_ends_at;
  const open = !!end && Date.parse(end) > Date.now();

  return (
    <SettingsSection title={t('Chat encryption')} description={t('The change to encryption that also holds against quantum computers. The server only counts: it cannot read a message.')}>
      <SettingsRow label={left ? tn('{upgraded} of {n} person have finished', '{upgraded} of {n} people have finished', data.accounts, { upgraded: data.upgraded, n: formatNumber(data.accounts) }) : t('Everyone has finished')}
        description={<span className="block max-w-prose">{t('Each person enters their chat passphrase on any of their devices. That device then protects their earlier messages again; the server has no key to do it for them. Their other devices then ask for the passphrase once more.')}</span>} />
      {left > 0 && (
        <SettingsBlock className="space-y-2 text-sm">
          <p className="font-medium">{t('Still to enter their chat passphrase')}</p>
          <ul className="space-y-1">
            {data.waiting.map(person => (
              <li key={person.user_id} className="flex flex-wrap items-baseline justify-between gap-x-4">
                <Link to={`/admin/users/${person.user_id}`} className={ROW_LINK}>{person.name}</Link>
                <span className="tabular-nums text-muted-foreground">{earlier(person.old_copies)}</span>
              </li>
            ))}
          </ul>
          {away > 0 && <p className="text-muted-foreground">{data.waiting.length
            ? tn('And {n} deactivated person, whose earlier messages keep the old encryption.', 'And {n} deactivated people, whose earlier messages keep the old encryption.', away, { n: formatNumber(away) })
            : tn('{n} deactivated person, whose earlier messages keep the old encryption.', '{n} deactivated people, whose earlier messages keep the old encryption.', away, { n: formatNumber(away) })}</p>}
        </SettingsBlock>
      )}
      {data.old_copies > 0 && <SettingsRow label={tn('{n} earlier message still under the old encryption', '{n} earlier messages still under the old encryption', data.old_copies, { n: formatNumber(data.old_copies) })}
        description={<span className="block max-w-prose">{t('This falls while the devices of people who have finished are open, and reaches the messages of the others once they finish.')}</span>} />}
      {data.unreadable_copies > 0 && <SettingsRow label={tn('{n} earlier message could not be opened', '{n} earlier messages could not be opened', data.unreadable_copies, { n: formatNumber(data.unreadable_copies) })}
        description={<span className="block max-w-prose">{t('Their person\'s own key did not open them, so they could not be protected again. They are kept as they are.')}</span>} />}
      <SettingsRow label={data.classical_chats ? tn('{n} chat has not switched yet', '{n} chats have not switched yet', data.classical_chats, { n: formatNumber(data.classical_chats) }) : t('Every chat has switched')}
        description={<span className="block max-w-prose">{!end ? t('A chat switches at its next message, once every device in it has opened UniHub since the update.')
          : open ? t('A chat switches at its next message, once every device in it has opened UniHub since the update. Until {day} a chat with a device that has not keeps the old encryption for new messages; after that such a device is left out until it opens UniHub.', { day: day(end) })
            : t('A chat switches at its next message, once every device in it has opened UniHub since the update. Since {day} nothing is sent under the old encryption: a device that has not opened UniHub since the update is left out until it does.', { day: day(end) })}</span>} />
      <SettingsRow label={t('Backups from before')} description={t('A backup made before a person finished still holds their earlier messages under the old encryption. Once everyone has finished, make a new backup and remove the old ones.')}>
        <Button asChild variant="outline"><Link to="/admin/backups">{t('Backups')}</Link></Button>
      </SettingsRow>
    </SettingsSection>
  );
}
