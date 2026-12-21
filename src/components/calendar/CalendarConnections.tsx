import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { calendarApi, invalidateCalendarQueries } from '@/lib/calendar-api';

export function CalendarSource({ url, name, onFeed, onImported }: {
  url: string; name: string; onFeed: (url: string) => void; onImported: () => void;
}) {
  const { toast } = useToast();
  const client = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const connect = useSessionMutation({
    mutationFn: async () => {
      if (!file) return { url: await calendarApi.discoverFeed({ url }) };
      if (file.size > 512 * 1024) throw new Error('Choose a file up to 512 KiB.');
      const text = await file.text();
      if (/\.html?$/i.test(file.name)) return { url: await calendarApi.discoverFeed({ html: text }) };
      return { imported: await calendarApi.importCalendar(text, name) };
    },
    onSuccess: result => {
      if (result.imported) {
        void invalidateCalendarQueries(client);
        toast({ title: `Imported ${result.imported.count} into ${result.imported.name}` });
        onImported();
      } else {
        setFile(null);
        onFeed(result.url!);
        toast({ title: 'Calendar link found', description: 'Check the address and choose Connect to subscribe.' });
      }
    },
  });
  return (
    <div className="space-y-2">
      {url && !file && <Button type="button" variant="outline" size="sm" disabled={connect.isPending} onClick={() => connect.mutate()}>Find an iCal link on this page</Button>}
      <Label className="block" htmlFor="calendar-file">Or choose an iCalendar or HTML file</Label>
      <Input id="calendar-file" type="file" accept=".ics,.htm,.html" disabled={connect.isPending}
        onChange={event => { setFile(event.target.files?.[0] ?? null); event.target.value = ''; connect.reset(); }} />
      <p className="text-xs text-muted-foreground">An ICS file creates a separate UniHub calendar with up to 100 individual events. No replies, reminders or live updates. HTML needs a calendar link.</p>
      {file && <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={connect.isPending} onClick={() => connect.mutate()}>
          {/\.html?$/i.test(file.name) ? 'Find calendar link' : 'Import'} · {file.name}
        </Button>
        <Button type="button" variant="ghost" disabled={connect.isPending} onClick={() => setFile(null)}>Clear</Button>
      </div>}
      {connect.error && <p role="alert" className="text-sm text-destructive">{connect.error.message}</p>}
    </div>
  );
}

export function ProviderShare({ id, mailbox, microsoft }: { id: string; mailbox: string; microsoft: boolean }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('freebusy');
  const provider = microsoft ? 'Microsoft' : 'Google';
  const grant = useSessionMutation({
    mutationFn: () => calendarApi.shareAtProvider(id, mailbox.toLowerCase(), email.trim(), role),
  });
  return (
    <details className="space-y-2 text-sm">
      <summary className="cursor-pointer">Share my primary calendar at {provider}</summary>
      <p className="break-words">This grants access at {provider} to the primary calendar of {mailbox}. It may notify the recipient. Manage or remove the permission at {provider}.</p>
      <Label htmlFor="provider-recipient">Recipient</Label>
      <Input id="provider-recipient" type="email" placeholder="name@example.org" disabled={grant.isPending}
        value={email} onChange={event => { grant.reset(); setEmail(event.target.value); }} />
      <Select value={role} disabled={grant.isPending} onValueChange={value => { grant.reset(); setRole(value); }}>
        <SelectTrigger aria-label="Provider permission"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="freebusy">Availability only</SelectItem>
          {microsoft && <SelectItem value="subjectAndLocation">Availability, titles and locations</SelectItem>}
          <SelectItem value="read">Read details</SelectItem>
          <SelectItem value="edit">Can edit</SelectItem>
        </SelectContent>
      </Select>
      <Button type="button" variant="outline" disabled={!email.trim() || grant.isPending || grant.isSuccess} onClick={() => grant.mutate()}>Grant access at {provider}</Button>
      {grant.data && <p role="status">{provider} returned {grant.data}. The recipient may still need to add the calendar.</p>}
      {grant.error && <p role="alert" className="text-destructive">{grant.error.message}</p>}
    </details>
  );
}
