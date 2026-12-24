import { isOnline } from '@/lib/platform';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { ChevronRight } from 'lucide-react';
import { api } from '@/lib/api';
import { mailQueryKeys, type MailWriteback } from '@/lib/mail-api';
import { groupWritebacks, writebackLifecycle } from '@/hooks/use-mail-writebacks';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

import { t, tn } from '@/i18n';
import { formatAgo } from '@/i18n/format';

// Each change with the words of its buttons, whole: German declines the noun after the verb.
const actionWords = {
  read: { label: t('Read status change'), check: t('Check outcome of read status change'), retry: t('Retry read status change'), discard: t('Discard read status change') },
  star: { label: t('Star change'), check: t('Check outcome of star change'), retry: t('Retry star change'), discard: t('Discard star change') },
  move: { label: t('Folder move'), check: t('Check outcome of folder move'), retry: t('Retry folder move'), discard: t('Discard folder move') },
};

const reasons = {
  moved: t('the message was moved on the server, perhaps by another app, and UniHub has not found it yet.'),
  changed: t('the message changed on the server. Retry after the next sync, or discard.'),
  mailbox_reset: t('the server reset this folder. Retry after the next sync, or discard.'),
};

function describe(operation: MailWriteback, check: boolean) {
  const reason = operation.reason ? reasons[operation.reason] : null;
  switch (writebackLifecycle(operation)) {
    case 'reconciling': return t('checking what happened at the provider.');
    case 'rejected': return t('request rejected; no provider confirmation.');
    case 'needs_attention': return check ? t('outcome uncertain; do not send this move again.')
      : operation.reason === 'moved' ? t('{reason} Retry after the next sync, or discard.', { reason: reason ?? '' }) : reason ?? t('provider change needs review.');
    case 'executing': return t('sending to the server.');
    case 'verifying': return t('confirming with the server.');
    case 'retry_wait': {
      const due = operation.available_at ? new Date(operation.available_at) : null;
      const when = due && !Number.isNaN(due.getTime()) && due.getTime() > Date.now()
        ? t('retry {when}.', { when: formatAgo(due) }) : t('retrying soon.');
      return operation.reason === 'moved' ? `${reason!.slice(0, -1)}; ${when}` : t('server busy; {when}', { when });
    }
    default: return t('waiting for the server.');
  }
}

/**
 * Provider writebacks with the server-approved actions. `can_retry`,
 * `can_cancel` and `can_accept_server_state` decide which buttons exist.
 */
export function MailPendingChanges({ operations, unavailable, focusAttention }: {
  operations: MailWriteback[];
  unavailable: boolean;
  focusAttention?: boolean;
}) {
  const client = useQueryClient();
  const refresh = () => { void client.invalidateQueries({ queryKey: mailQueryKeys.writebacks }); };
  const retry = useMutation({
    mutationFn: async (id: string) => {
      const response = await api.post(`/mail/writebacks/${encodeURIComponent(id)}/retry`);
      if (response.error) throw new Error(t('Outcome check could not be requested. Check your connection and try again.'));
    },
    retry: false,
    onSuccess: refresh,
  });
  const discard = useMutation({
    mutationFn: async (id: string) => {
      const response = await api.post(`/mail/writebacks/${encodeURIComponent(id)}/cancel`);
      if (response.error) throw new Error(t('The change could not be discarded. Check your connection and try again.'));
    },
    retry: false,
    onSuccess: refresh,
  });
  const [confirmAccept, setConfirmAccept] = useState<string | null>(null);
  const accept = useMutation({
    mutationFn: async (id: string) => {
      const response = await api.post(`/mail/writebacks/${encodeURIComponent(id)}/accept-server-state`);
      if (response.error) throw new Error(t('The server state could not be accepted. Check your connection and try again.'));
    },
    retry: false,
    onSuccess: () => { setConfirmAccept(null); refresh(); },
  });
  const { waiting, attention, rejected } = groupWritebacks(operations);
  const problems = [...attention, ...rejected];

  const row = (operation: MailWriteback) => {
    // Only a dispatched MOVE is an outcome check; an unsent move is retried normally.
    const check = operation.retry_action ? operation.retry_action === 'check_outcome' : operation.action === 'move';
    const canRetry = operation.can_retry ?? (operation.status === 'failed' && operation.action !== 'move');
    return <li key={operation.id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-1">
      <span className="min-w-0">{actionWords[operation.action].label}: {describe(operation, check)}</span>
      <span className="flex gap-1">
        {canRetry && <Button size="sm" variant="outline" className="h-7 text-xs"
          disabled={retry.isPending || !isOnline()}
          aria-label={check ? actionWords[operation.action].check : actionWords[operation.action].retry}
          onClick={() => retry.mutate(operation.id)}>
          {retry.isPending && retry.variables === operation.id ? t('Checking…') : check ? t('Check outcome') : t('Retry')}
        </Button>}
        {operation.can_cancel && <Button size="sm" variant="ghost" className="h-7 text-xs"
          disabled={discard.isPending || !isOnline()}
          aria-label={actionWords[operation.action].discard}
          onClick={() => discard.mutate(operation.id)}>
          {discard.isPending && discard.variables === operation.id ? t('Discarding…') : t('Discard')}
        </Button>}
        {operation.can_accept_server_state && confirmAccept !== operation.id && <Button size="sm" variant="ghost" className="h-7 text-xs"
          disabled={accept.isPending || !isOnline()}
          onClick={() => setConfirmAccept(operation.id)}>
          {t('Accept server state')}
        </Button>}
      </span>
      {operation.can_accept_server_state && confirmAccept === operation.id && <div className="flex w-full flex-wrap items-center justify-end gap-2">
        <span id={`accept-server-state-${operation.id}`} className="text-muted-foreground">
          {t('UniHub will stop tracking this move and sync the account again. The message stays wherever the provider has it; nothing is sent to the provider.')}
        </span>
        <span className="flex gap-1">
          <Button size="sm" variant="outline" className="h-7 text-xs" aria-describedby={`accept-server-state-${operation.id}`}
            disabled={accept.isPending || !isOnline()} onClick={() => accept.mutate(operation.id)}>
            {accept.isPending && accept.variables === operation.id ? t('Accepting…') : t('Stop tracking and sync')}
          </Button>
          <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={accept.isPending}
            onClick={() => setConfirmAccept(null)}>
            {t('Keep tracking')}
          </Button>
        </span>
      </div>}
    </li>;
  };

  if (!unavailable && !waiting.length && !problems.length && !retry.isError && !discard.isError && !accept.isError) {
    return <p className="text-xs text-muted-foreground">{t('All your changes are confirmed by the server.')}</p>;
  }
  return <div className="space-y-2 text-xs">
    <div role="status" className="space-y-1 empty:hidden">
      {unavailable && <p>{t('Server change status is unavailable. Accepted changes may still be waiting.')}</p>}
      {retry.isError && <p className="text-destructive">{retry.error.message}</p>}
      {discard.isError && <p className="text-destructive">{discard.error.message}</p>}
      {accept.isError && <p className="text-destructive">{accept.error.message}</p>}
    </div>
    {problems.length > 0 && <section aria-labelledby="mail-sync-attention-heading">
      <h3 id="mail-sync-attention-heading" tabIndex={-1} data-autofocus={focusAttention ? '' : undefined}
        className="flex items-center gap-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm">
        <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-warning" />
        {attention.length > 0 ? tn('{count} change needs your attention', '{count} changes need your attention', attention.length) : t('Changes not applied')}
      </h3>
      <ul>{problems.map(row)}</ul>
    </section>}
    {waiting.length > 0 && <Collapsible>
      <CollapsibleTrigger className="group flex w-full items-center gap-1 rounded-sm py-1 text-left font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 transition-transform motion-reduce:transition-none group-data-[state=open]:rotate-90" />
        {tn('{count} change waiting for the server', '{count} changes waiting for the server', waiting.length)}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <p className="py-1 text-muted-foreground">{t('Mail already shows what you asked for while UniHub waits for the provider.')}</p>
        <ul className="max-h-48 overflow-y-auto">{waiting.map(row)}</ul>
      </CollapsibleContent>
    </Collapsible>}
  </div>;
}
