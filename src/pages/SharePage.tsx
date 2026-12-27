import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Mail, Share2, UserPlus } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { useModules, type ModuleId } from '@/hooks/use-modules';
import { useMailAccounts } from '@/hooks/use-mail-queries';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { receiveShared, SHARE_MAX_BYTES, type SharedItems } from '@/lib/platform';
import { handShared, shareKind, type ShareKind } from '@/lib/share';
import { calendarApi, invalidateCalendarQueries } from '@/lib/calendar-api';
import { PageBody, PageHeader, PageShell } from '@/components/layout/PageShell';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-states';
import { t } from '@/i18n';

type Received = { kind: ShareKind; items: SharedItems };

const turnedOff = (module: 'mail' | 'calendar' | 'contacts') => ({
  mail: t('Mail is turned off, so what was shared cannot go there. Turn it on in Settings, then share it again.'),
  calendar: t('Calendar is turned off, so what was shared cannot go there. Turn it on in Settings, then share it again.'),
  contacts: t('Contacts is turned off, so what was shared cannot go there. Turn it on in Settings, then share it again.'),
})[module];

/**
 * What another app shared (Android's share sheet, an installed web app's
 * share target), offered once: text and files go into a new email, one
 * calendar or contact file to its import first. Nothing is sent or written
 * before the person chooses, and the import keeps its own review.
 */
function ReceivedShare({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const { toast } = useToast();
  const { isEnabled, isPending: modulesPending } = useModules();
  const accounts = useMailAccounts();
  const [received, setReceived] = useState<Received | null | 'reading'>('reading');
  const [error, setError] = useState<unknown>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void receiveShared(userId)
      .then(async items => setReceived(items && (items.files.length || items.text.trim() || items.title.trim()) ? { kind: await shareKind(items), items } : (items?.refused.length ? { kind: 'mail', items } : null)))
      .catch(caught => { setError(caught); setReceived(null); });
  }, [userId]);

  const importCalendar = useSessionMutation({
    mutationFn: async (file: File) => {
      if (file.size > 512 * 1024) throw new Error(t('The calendar file is larger than 512 KiB, the most an import takes.'));
      return calendarApi.importCalendar(await file.text(), '');
    },
    onSuccess: imported => {
      void invalidateCalendarQueries(client);
      toast({ title: t('Imported {count} into {name}', { count: imported.count, name: imported.name }) });
      navigate('/calendar', { replace: true });
    },
  });

  const unavailable = (module: 'mail' | 'calendar' | 'contacts') =>
    isEnabled(module as ModuleId) ? null : turnedOff(module);

  const toEmail = (items: SharedItems) => {
    const reason = unavailable('mail') ?? (accounts.data?.length === 0 ? t('Add a mail account in Mail first, then share it again.') : null);
    if (reason) { setBlocked(reason); return; }
    handShared(items);
    navigate('/mail?action=compose&shared=1', { replace: true });
  };

  const toContacts = (items: SharedItems) => {
    const reason = unavailable('contacts');
    if (reason) { setBlocked(reason); return; }
    handShared(items);
    navigate('/contacts?action=import&shared=1', { replace: true });
  };

  const toCalendar = (file: File) => {
    const reason = unavailable('calendar');
    if (reason) { setBlocked(reason); return; }
    importCalendar.mutate(file);
  };

  // Text and other files go straight to the composer once the modules and mail accounts are known, unless the person is asked first.
  const ready = received !== 'reading' && !!received && !modulesPending && !(isEnabled('mail') && accounts.isPending);
  const forEmail = ready && received.kind === 'mail' && (received.items.files.length > 0 || !!received.items.text.trim() || !!received.items.title.trim());
  const straightToEmail = forEmail && !received.items.ask;
  const sentOn = useRef(false);
  useEffect(() => {
    if (!straightToEmail || sentOn.current) return;
    sentOn.current = true;
    toEmail(received.items);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [straightToEmail]);

  const refusedNote = received && received !== 'reading' && received.items.refused.length > 0 && (
    <p role="alert" className="text-sm text-destructive">
      {t('Not taken: {names}. A share brings in at most 20 files and {size} MB in all, and only files UniHub can read.', { names: received.items.refused.join(', '), size: SHARE_MAX_BYTES / 1024 / 1024 })}
    </p>
  );

  const body = () => {
    if (blocked) return <EmptyState icon={Share2} title={t('This cannot be shared to UniHub')} description={blocked}
      action={<Button asChild variant="outline"><Link to="/settings?section=pages">{t('Module settings')}</Link></Button>} />;
    if (error) return <ErrorState title={t('What was shared could not be read')} error={error} />;
    if (received === 'reading' || (received && !ready) || straightToEmail) return <LoadingState label={t('Reading what was shared…')} />;
    if (!received) return <EmptyState icon={Share2} title={t('Nothing was shared')}
      description={t('What another app shares to UniHub is offered here once. Share it again from that app.')} />;
    if (received.kind === 'mail' && !forEmail) return <div className="space-y-4">{refusedNote}</div>;
    const discard = received.items.ask && <Button variant="ghost" disabled={importCalendar.isPending} onClick={() => navigate('/', { replace: true })}>{t('Discard')}</Button>;
    if (received.kind === 'mail') return (
      <section className="space-y-4 rounded-xl bg-card p-5" aria-labelledby="share-choice">
        <h2 id="share-choice" className="text-base font-semibold">{t('Open this in a new email?')}</h2>
        <p className="text-sm text-muted-foreground">{t('UniHub cannot tell which app or website this comes from. Discard it if you did not share it yourself.')}</p>
        <p className="line-clamp-6 whitespace-pre-wrap break-words text-sm">
          {[received.items.title, received.items.text, ...received.items.files.map(file => file.name)].filter(part => part.trim()).join('\n')}
        </p>
        {refusedNote}
        <div className="flex flex-wrap gap-2">
          <Button autoFocus onClick={() => toEmail(received.items)}><Mail aria-hidden="true" />{t('Open in a new email')}</Button>
          {discard}
        </div>
      </section>
    );
    const [file] = received.items.files;
    const calendar = received.kind === 'calendar';
    return (
      <section className="space-y-4 rounded-xl bg-card p-5" aria-labelledby="share-choice">
        <h2 id="share-choice" className="text-base font-semibold">{calendar ? t('Add these events to your calendar?') : t('Add to your contacts?')}</h2>
        <p className="break-words text-sm text-muted-foreground">
          {calendar
            ? t('{name}. The events go into a new calendar of their own, without replies, reminders or later updates.', { name: file.name })
            : t('{name}. You see what the file holds and decide before anything is written.', { name: file.name })}
        </p>
        {refusedNote}
        <div className="flex flex-wrap gap-2">
          <Button autoFocus disabled={importCalendar.isPending}
            onClick={() => (calendar ? toCalendar(file) : toContacts(received.items))}>
            {calendar ? <CalendarPlus aria-hidden="true" /> : <UserPlus aria-hidden="true" />}
            {calendar ? t('Add to Calendar') : t('Add to Contacts')}
          </Button>
          <Button variant="outline" disabled={importCalendar.isPending} onClick={() => toEmail(received.items)}>
            <Mail aria-hidden="true" />{t('Attach to a new email')}
          </Button>
          {discard}
        </div>
        {importCalendar.error && <p role="alert" className="text-sm text-destructive">{importCalendar.error.message}</p>}
      </section>
    );
  };

  return body();
}

export default function SharePage() {
  const { user } = useAuth();
  return (
    <PageShell>
      <PageHeader title={t('Shared with UniHub')} hideSearch />
      <PageBody width="reading">
        {user ? <ReceivedShare userId={user.id} /> : <EmptyState icon={Share2} title={t('Sign in, then share again')}
          description={t('Nobody was signed in to UniHub here, so nothing was kept.')}
          action={<Button asChild><Link to="/auth">{t('Sign in')}</Link></Button>} />}
      </PageBody>
    </PageShell>
  );
}
