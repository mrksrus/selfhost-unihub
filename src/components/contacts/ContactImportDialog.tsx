import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { FileUp, Loader2 } from 'lucide-react';
import { contactsApi, contactsQueryKeys, invalidateContactQueries, type ImportCardSummary, type ImportDecisionKind, type ImportGroup, type ImportStatus, type ImportSummary, type ImportWarning } from '@/lib/contacts-api';
import { addressBooksApi, invalidateBookQueries } from '@/lib/address-books-api';
import { formatPartialDate, reasonText, SINGLE_FIELD_TEXT } from '@/lib/contact-fields';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ErrorState } from '@/components/ui/page-states';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { lower, t, tn } from '@/i18n';
import { formatDate } from '@/i18n/format';

// i18n-skip: format names
const FORMAT_TEXT: Record<ImportSummary['format'], string> = { vcard4: 'vCard 4.0', vcard3: 'vCard 3.0', vcard21: 'vCard 2.1', 'google-csv': 'Google CSV', 'outlook-csv': 'Outlook CSV' };
const DECISION_TEXT: Record<ImportDecisionKind, string> = { add: t('Add as new'), merge: t('Merge into existing'), skip: t('Skip') };
// The buttons that set every line at once: a word of their own, since a long text's first word says nothing in German.
const DECISION_SHORT: Record<ImportDecisionKind, string> = { add: t('Add'), merge: t('Merge'), skip: t('Skip') };
const MATCH_TEXT: Record<ImportGroup['match'], string> = { new: t('New'), uid: t('Same contact (identity)'), identical: t('Already present'), duplicate: t('Likely duplicate') };
// A group's line in the preview: "Contacts 3, 4: likely duplicate, high confidence".
const WITH_CONFIDENCE: Record<string, (match: string) => string> = {
  high: match => t('{match}, high confidence', { match }), medium: match => t('{match}, medium confidence', { match }), low: match => t('{match}, low confidence', { match }),
};
function matchLine(group: ImportGroup) {
  const match = lower(MATCH_TEXT[group.match]);
  return tn('Contact {cards}: {match}', 'Contacts {cards}: {match}', group.cards.length,
    { cards: group.cards.join(', '), match: group.match === 'duplicate' && group.confidence ? WITH_CONFIDENCE[group.confidence]?.(match) ?? match : match });
}
const ACCEPT = '.vcf,.vcard,.csv,text/vcard,text/x-vcard,text/csv';
const FINISHED: ImportStatus['state'][] = ['committed', 'failed', 'expired'];

/** A warning names the card and the property or CSV column, never a value (the server words it). */
const warningText = (warning: ImportWarning) => {
  const where = [warning.card !== null ? t('Contact {card}', { card: warning.card }) : '', warning.property ? `(${warning.property})` : ''].filter(Boolean).join(' ');
  return where ? `${where}: ${warning.message}` : warning.message;
};

// The preview is kept for 24 hours, so the day matters as much as the time.
const timeOf = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : formatDate(date, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
};

/** What a card of the file holds, next to the field names that differ. */
function cardText(card: ImportCardSummary) {
  return [card.display_name || t('No name'), card.organization.name, card.job_title, formatPartialDate(card.birthday), card.emails[0], card.phones[0]]
    .filter(Boolean).join(' · ');
}

type Step = { kind: 'pick' } | { kind: 'reading' } | { kind: 'summary'; summary: ImportSummary } | { kind: 'committing'; id: string } | { kind: 'done'; status: ImportStatus; summary: ImportSummary };

/**
 * Import in two steps: the file is read and matched first, then the person
 * decides per group before anything is written (D6). The commit reports its
 * progress and the result. With `book` the file goes into that shared book:
 * matched against its contacts, added or skipped, never merged. A `file`
 * (shared from another app) is read at once, as if it had been chosen.
 */
export function ContactImportDialog({ open, onClose, onImported, book, file }: { open: boolean; onClose: () => void; onImported?: () => void; book?: { id: string; name: string }; file?: File }) {
  const choices = (['merge', 'add', 'skip'] as ImportDecisionKind[]).filter(decision => !book || decision !== 'merge');
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>({ kind: 'pick' });
  const [decisions, setDecisions] = useState<Record<string, ImportDecisionKind>>({});
  const [showConflicts, setShowConflicts] = useState(false);
  const [fileName, setFileName] = useState('');
  // The staged file and the decisions sent: a failed import resumes with them (the server keeps the first commit's decisions).
  const [staged, setStaged] = useState<ImportSummary | null>(null);

  useEffect(() => { if (open) { setStep({ kind: 'pick' }); setDecisions({}); setShowConflicts(false); setFileName(''); setStaged(null); } }, [open]);

  const stage = useSessionMutation({
    mutationFn: (file: File) => book ? addressBooksApi.stageImport(book.id, file) : contactsApi.stageImport(file),
    onMutate: () => setStep({ kind: 'reading' }),
    onSuccess: summary => {
      setDecisions(Object.fromEntries(summary.groups.map(group => [group.id, group.default_decision])));
      setStaged(summary);
      setStep({ kind: 'summary', summary });
    },
    onError: () => setStep({ kind: 'pick' }),
  });
  const commit = useSessionMutation({
    mutationFn: ({ id, groups }: { id: string; groups: ImportGroup[] }) => contactsApi.commitImport(id, groups.map(group => ({ group_id: group.id, decision: decisions[group.id] ?? group.default_decision }))),
    onSuccess: status => setStep(FINISHED.includes(status.state) && staged ? { kind: 'done', status, summary: staged } : { kind: 'committing', id: status.id }),
  });
  const committingId = step.kind === 'committing' ? step.id : null;
  const progress = useQuery({
    queryKey: contactsQueryKeys.importStatus(committingId ?? ''),
    queryFn: ({ signal }) => contactsApi.importStatus(committingId!, signal),
    enabled: !!committingId,
    refetchInterval: query => (query.state.data && FINISHED.includes(query.state.data.state) ? false : 1000),
  });
  useEffect(() => {
    const status = progress.data;
    if (committingId && staged && status?.id === committingId && FINISHED.includes(status.state)) setStep({ kind: 'done', status, summary: staged });
  }, [committingId, progress.data, staged]);
  useEffect(() => {
    // A failed import may have written part of the file; the list shows what is there.
    if (step.kind === 'done' && step.status.state !== 'expired') { void (book ? invalidateBookQueries(client) : invalidateContactQueries(client)); if (step.status.state === 'committed') onImported?.(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.kind]);

  const busy = stage.isPending || commit.isPending || step.kind === 'committing';
  const pick = (chosen: File | undefined) => { if (chosen) { setFileName(chosen.name); stage.mutate(chosen); } };
  useEffect(() => { if (open && file) pick(file); }, [open, file]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cards the chosen decisions will add or merge; skipped ones are not imported.
  const importing = (groups: ImportGroup[]) =>
    groups.reduce((total, group) => (decisions[group.id] ?? group.default_decision) === 'skip' ? total : total + group.cards.length, 0);

  const setAll = (decision: ImportDecisionKind, groups: ImportGroup[]) =>
    setDecisions(prev => ({ ...prev, ...Object.fromEntries(groups.map(group => [group.id, decision])) }));

  const body = () => {
    if (step.kind === 'pick' || step.kind === 'reading') {
      return (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {t('A vCard file (4.0, 3.0 or 2.1) or a CSV export from Google Contacts or Outlook. Nothing is written before you confirm.')}
            {book && t(' The contacts are added to {name}, for everyone who can see it.', { name: book.name })}
          </p>
          <input ref={input} type="file" accept={ACCEPT} className="hidden" aria-label={t('Choose a file')} onChange={event => { pick(event.target.files?.[0]); event.target.value = ''; }} />
          <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={step.kind === 'reading'}>
            {step.kind === 'reading' ? <Loader2 aria-hidden="true" className="motion-safe:animate-spin" /> : <FileUp aria-hidden="true" />}
            {step.kind === 'reading' ? t('Reading {fileName}…', { fileName }) : t('Choose file')}
          </Button>
          {stage.error && <ErrorState title={t('The file could not be read')} error={stage.error} />}
        </div>
      );
    }
    if (step.kind === 'summary') {
      const { summary } = step;
      const decided = summary.groups.filter(group => group.match !== 'new');
      const conflicting = decided.filter(group => group.conflicts.length);
      return (
        <div className="space-y-5 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">{t('Format')}</dt><dd>{FORMAT_TEXT[summary.format] ?? summary.format}</dd>
            <dt className="text-muted-foreground">{t('Contacts in the file')}</dt><dd>{summary.counts.cards}</dd>
            <dt className="text-muted-foreground">{t('New')}</dt><dd>{summary.counts.new}</dd>
            <dt className="text-muted-foreground">{t('Already present')}</dt><dd>{summary.counts.present}</dd>
            <dt className="text-muted-foreground">{t('Likely duplicates')}</dt><dd>{summary.counts.duplicates}</dd>
          </dl>
          {summary.sample_names.length > 0 && (
            <p><span className="text-muted-foreground">{t('First names in the file:')} </span>{summary.sample_names.join(', ')}
              <span className="block text-xs text-muted-foreground">{t('If they look garbled, the file\'s character set was not recognised: export it again as UTF-8 before importing.')}</span></p>
          )}
          {summary.warnings.length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer text-warning">{tn('{count} warning', '{count} warnings', summary.warnings.length)}</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
                {summary.warnings.slice(0, 50).map((warning, index) => <li key={index}>{warningText(warning)}</li>)}
                {summary.warnings.length > 50 && <li>{t('and {count} more', { count: summary.warnings.length - 50 })}</li>}
              </ul>
            </details>
          )}
          {decided.length > 0 && (
            <section aria-label={t('Decisions')} className="space-y-3">
              <h3 className="font-medium">{t('What to do with matches')}</h3>
              <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
                <span className="mr-1 text-xs text-muted-foreground">{t('For all:')}</span>
                {choices.map(decision => (
                  <Button key={decision} type="button" variant="ghost" size="sm" onClick={() => setAll(decision, decided)}>{DECISION_SHORT[decision]}</Button>
                ))}
                {conflicting.length > 0 && <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={() => setShowConflicts(value => !value)}>{showConflicts ? t('Hide conflicts') : t('Review conflicts ({count})', { count: conflicting.length })}</Button>}
              </div>
              <ul>
                {decided.map(group => (
                  <li key={group.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                    <span className="min-w-0 flex-1 basis-56">
                      <span className="block">{matchLine(group)}</span>
                      <span className="block text-xs text-muted-foreground">{[...new Set(group.reasons.map(reasonText))].join(' · ')}</span>
                      {showConflicts && group.conflicts.length > 0 && (
                        <span className="mt-1 block space-y-0.5 text-xs">
                          <span className="block text-warning">{book ? t('Differs in {fields}.', { fields: group.conflicts.map(field => lower(SINGLE_FIELD_TEXT[field])).join(', ') }) : t('Differs in {fields}: UniHub\'s value is kept when merging.', { fields: group.conflicts.map(field => lower(SINGLE_FIELD_TEXT[field])).join(', ') })}</span>
                          {(group.summaries ?? []).map(card => <span key={card.card} className="block break-words text-muted-foreground">{t('In the file: {card}', { card: cardText(card) })}</span>)}
                        </span>
                      )}
                    </span>
                    <Select value={decisions[group.id] ?? group.default_decision} onValueChange={value => setDecisions(prev => ({ ...prev, [group.id]: value as ImportDecisionKind }))}>
                      <SelectTrigger aria-label={t('Decision for contacts {cards}', { cards: group.cards.join(', ') })} className="h-9 w-auto min-w-44 max-w-full gap-2"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(['add', 'merge', 'skip'] as ImportDecisionKind[]).filter(decision => choices.includes(decision)).map(decision => <SelectItem key={decision} value={decision}>{DECISION_TEXT[decision]}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="text-xs text-muted-foreground">{timeOf(summary.expires_at) ? t('The file is kept for this preview until {when}.', { when: timeOf(summary.expires_at) }) : ''}</p>
          {commit.error && <ErrorState title={t('The import could not start')} error={commit.error} />}
        </div>
      );
    }
    if (step.kind === 'committing') {
      const value = Math.round((progress.data?.progress ?? 0) * 100);
      return (
        <div className="space-y-3">
          <p className="text-sm">{t('Writing contacts… {percent}%', { percent: value })}</p>
          <Progress value={value} aria-label={t('Import progress')} />
          {progress.error && <ErrorState title={t('Lost track of the import')} error={progress.error} onRetry={() => void progress.refetch()} />}
        </div>
      );
    }
    const { status } = step;
    const result = status.result;
    return (
      <div className="space-y-3 text-sm">
        {status.state === 'committed' ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">{t('Added')}</dt><dd>{result?.added ?? 0}</dd>
            {!book && <><dt className="text-muted-foreground">{t('Merged')}</dt><dd>{result?.merged ?? 0}</dd></>}
            <dt className="text-muted-foreground">{t('Skipped')}</dt><dd>{result?.skipped ?? 0}</dd>
            {result && result.kept_conflicts.length > 0 && <><dt className="text-muted-foreground">{t('Kept UniHub\'s value')}</dt><dd>{tn('{count} field that differed', '{count} fields that differed', result.kept_conflicts.length)}</dd></>}
          </dl>
        ) : status.state === 'expired' ? <ErrorState title={t('The preview expired')} error={t('Nothing was written. Choose the file again.')} />
          : (
            <ErrorState title={t('The import stopped')} error={[status.error?.message ?? t('The import stopped.'), t('Contacts already written stay; continuing does not add them twice.')].join(' ')}
              onRetry={() => commit.mutate({ id: status.id, groups: step.summary.groups })} retrying={commit.isPending} />
          )}
        {status.state === 'failed' && result && <p className="text-xs text-muted-foreground">{t('So far: {added} added, {merged} merged, {skipped} skipped.', { added: result.added, merged: result.merged, skipped: result.skipped })}</p>}
        {result && result.warnings.length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer text-warning">{tn('{count} warning', '{count} warnings', result.warnings.length)}</summary>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
              {result.warnings.slice(0, 50).map((warning, index) => <li key={index}>{warningText(warning)}</li>)}
              {result.warnings.length > 50 && <li>{t('and {count} more', { count: result.warnings.length - 50 })}</li>}
            </ul>
          </details>
        )}
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !busy) onClose(); }}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-lg">
        <DialogHeader className="px-6 pb-3 pt-6">
          <DialogTitle>{book ? t('Import into {name}', { name: book.name }) : t('Import contacts')}</DialogTitle>
          <DialogDescription>{step.kind === 'summary' ? t('What {fileName} would change.', { fileName }) : step.kind === 'done' ? t('Finished.') : t('From a vCard or CSV file.')}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-2">{body()}</div>
        <DialogFooter className="gap-2 px-6 py-4 sm:gap-0">
          {step.kind === 'summary' ? (
            <>
              <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>{t('Cancel')}</Button>
              <Button type="button" onClick={() => commit.mutate({ id: step.summary.id, groups: step.summary.groups })} disabled={busy || importing(step.summary.groups) === 0}>
                {commit.isPending && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}
                {importing(step.summary.groups) === 0 ? t('Nothing to import') : tn('Import {count} contact', 'Import {count} contacts', importing(step.summary.groups))}
              </Button>
            </>
          ) : step.kind === 'done' ? <Button type="button" onClick={onClose}>{t('Done')}</Button>
            : <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>{t('Cancel')}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
