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

type Received = { kind: ShareKind; items: SharedItems };

const MODULE_NAME: Record<'mail' | 'calendar' | 'contacts', string> = { mail: 'Mail', calendar: 'Calendar', contacts: 'Contacts' };

/**
 * What another app shared (Android's share sheet, an installed web app's
 * share target), offered once: text and files go into a new email, one
 * calendar or contact file to its import first. Nothing is sent or written
 * before the person chooses, and the import keeps its own review.
 */
export default function SharePage() {
  const { user } = useAuth();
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
    if (started.current || !user) return;
    started.current = true;
    void receiveShared(user.id)
      .then(async items => setReceived(items && (items.files.length || items.text.trim() || items.title.trim()) ? { kind: await shareKind(items), items } : (items?.refused.length ? { kind: 'mail', items } : null)))
      .catch(caught => { setError(caught); setReceived(null); });
  }, [user]);

  const importCalendar = useSessionMutation({
    mutationFn: async (file: File) => {
      if (file.size > 512 * 1024) throw new Error('The calendar file is larger than 512 KiB, the most an import takes.');
      return calendarApi.importCalendar(await file.text(), '');
    },
    onSuccess: imported => {
      void invalidateCalendarQueries(client);
      toast({ title: `Imported ${imported.count} into ${imported.name}` });
      navigate('/calendar', { replace: true });
    },
  });

  const unavailable = (module: 'mail' | 'calendar' | 'contacts') =>
    isEnabled(module as ModuleId) ? null : `${MODULE_NAME[module]} is turned off, so what was shared cannot go there. Turn it on in Settings, then share it again.`;

  const toEmail = (items: SharedItems) => {
    const reason = unavailable('mail') ?? (accounts.data?.length === 0 ? 'Add a mail account in Mail first, then share it again.' : null);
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

  // Text and other files go straight to the composer once the modules and mail accounts are known.
  const ready = received !== 'reading' && !!received && !modulesPending && !(isEnabled('mail') && accounts.isPending);
  const straightToEmail = ready && received.kind === 'mail' && (received.items.files.length > 0 || !!received.items.text.trim() || !!received.items.title.trim());
  const sentOn = useRef(false);
  useEffect(() => {
    if (!straightToEmail || sentOn.current) return;
    sentOn.current = true;
    toEmail(received.items);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [straightToEmail]);

  const refusedNote = received && received !== 'reading' && received.items.refused.length > 0 && (
    <p role="alert" className="text-sm text-destructive">
      Not taken: {received.items.refused.join(', ')}. A share brings in at most 20 files and {SHARE_MAX_BYTES / 1024 / 1024} MB in all, and only files UniHub can read.
    </p>
  );

  const body = () => {
    if (blocked) return <EmptyState icon={Share2} title="This cannot be shared to UniHub" description={blocked}
      action={<Button asChild variant="outline"><Link to="/settings?section=pages">Module settings</Link></Button>} />;
    if (error) return <ErrorState title="What was shared could not be read" error={error} />;
    if (received === 'reading' || (received && !ready) || straightToEmail) return <LoadingState label="Reading what was shared…" />;
    if (!received) return <EmptyState icon={Share2} title="Nothing was shared"
      description="What another app shares to UniHub is offered here once. Share it again from that app." />;
    if (received.kind === 'mail') return <div className="space-y-4">{refusedNote}</div>;
    const [file] = received.items.files;
    const calendar = received.kind === 'calendar';
    return (
      <section className="space-y-4 rounded-xl bg-card p-5" aria-labelledby="share-choice">
        <h2 id="share-choice" className="text-base font-semibold">{calendar ? 'Add these events to your calendar?' : 'Add to your contacts?'}</h2>
        <p className="break-words text-sm text-muted-foreground">
          {file.name}. {calendar
            ? 'The events go into a new calendar of their own, without replies, reminders or later updates.'
            : 'You see what the file holds and decide before anything is written.'}
        </p>
        {refusedNote}
        <div className="flex flex-wrap gap-2">
          <Button autoFocus disabled={importCalendar.isPending}
            onClick={() => (calendar ? toCalendar(file) : toContacts(received.items))}>
            {calendar ? <CalendarPlus aria-hidden="true" /> : <UserPlus aria-hidden="true" />}
            {calendar ? 'Add to Calendar' : 'Add to Contacts'}
          </Button>
          <Button variant="outline" disabled={importCalendar.isPending} onClick={() => toEmail(received.items)}>
            <Mail aria-hidden="true" />Attach to a new email
          </Button>
        </div>
        {importCalendar.error && <p role="alert" className="text-sm text-destructive">{importCalendar.error.message}</p>}
      </section>
    );
  };

  return (
    <PageShell>
      <PageHeader title="Shared with UniHub" hideSearch />
      <PageBody width="reading">{body()}</PageBody>
    </PageShell>
  );
}
