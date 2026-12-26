import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { calendarApi, invalidateCalendarQueries, localDatetimeToIso } from '@/lib/calendar-api';
import { t } from '@/i18n';

const labels: Record<string, string> = {
  none: t('Awaiting reply'), notResponded: t('Awaiting reply'), needsAction: t('Awaiting reply'), accepted: t('Accepted'),
  tentativelyAccepted: t('Maybe'), tentative: t('Maybe'), declined: t('Declined'),
};

export function MeetingReply({ id, provider, timezone }: { id: string; provider: string; timezone?: string | null }) {
  const client = useQueryClient();
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [suggest, setSuggest] = useState(false);
  const review = useSessionMutation({ mutationFn: () => calendarApi.meetingReply(id, { preview: true }) });
  const reply = useSessionMutation({
    mutationFn: (answer: 'accepted' | 'tentative' | 'declined') => calendarApi.meetingReply(id, {
      response_status: answer, version: review.data!.version!,
      ...(suggest ? { proposed_time: { start: localDatetimeToIso(start, timezone), end: localDatetimeToIso(end, timezone) } } : {}),
    }),
    onSuccess: () => { void invalidateCalendarQueries(client); },
  });
  const data = review.data;
  if (reply.data?.submitted) return <p role="status" className="text-sm">{t('Reply submitted to {provider}. Check the calendar for confirmation.', { provider })}</p>;
  const error = review.error || reply.error;
  const disabled = reply.isPending || (suggest && (!start || !end || end <= start));
  return (
    <div className="space-y-2 rounded-row bg-muted p-3 text-sm">
      {error && <p role="alert">{error.message}</p>}
      {!data?.version || error || review.isPending ? (
        <Button type="button" size="sm" variant="outline" disabled={review.isPending} onClick={() => { reply.reset(); setSuggest(false); review.mutate(); }}>
          {review.isPending ? t('Checking…') : t('Check invitation in {provider}', { provider })}
        </Button>
      ) : (
        <>
          <p className="break-words">{t('{status} · Reply as {mailbox}', { status: labels[data.response ?? ''] ?? t('Invitation'), mailbox: data.mailbox ?? '' })}</p>
          {suggest && <div className="grid gap-2 sm:grid-cols-2">
            <Label>{t('Proposed start ({zone})', { zone: timezone || t('local time') })}<Input type="datetime-local" value={start} onChange={event => setStart(event.target.value)} /></Label>
            <Label>{t('Proposed end')}<Input type="datetime-local" value={end} onChange={event => setEnd(event.target.value)} /></Label>
          </div>}
          <div className="flex flex-wrap gap-2">
            {!suggest && <Button type="button" size="sm" disabled={disabled} onClick={() => reply.mutate('accepted')}>{t('Accept')}</Button>}
            <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => reply.mutate('tentative')}>{suggest ? t('Maybe and propose') : t('Maybe')}</Button>
            <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => reply.mutate('declined')}>{suggest ? t('Decline and propose') : t('Decline')}</Button>
            {data.canPropose && <Button type="button" size="sm" variant="ghost" disabled={reply.isPending} onClick={() => setSuggest(!suggest)}>{suggest ? t('Keep original time') : t('Suggest another time')}</Button>}
          </div>
          <p className="text-muted-foreground">{t('Your response goes to the organizer through {provider}.', { provider })}</p>
        </>
      )}
    </div>
  );
}
