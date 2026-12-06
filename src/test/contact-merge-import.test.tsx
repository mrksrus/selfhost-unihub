import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { useContactActions } from '@/hooks/use-contact-actions';
import { MergeReviewDialog } from '@/components/contacts/MergeReviewDialog';
import { ContactImportDialog } from '@/components/contacts/ContactImportDialog';
import type { DuplicateGroup, ImportSummary } from '@/lib/contacts-api';
import { contact, duplicateGroup } from './contact-fixtures';

const state = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn(), uploadBlob: vi.fn(), getDownloadUrl: (path: string) => `/api${path}` } }));

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

const anna = contact('a1', { name: { given: 'Anna', family: 'Example' }, organization: { name: 'Example Labs' }, emails: [{ value: 'anna@example.com', label: 'work' }], phones: ['+1 555 0100'] });
const annaToo = contact('a2', { name: { given: 'Anna', family: 'Example' }, organization: { name: 'Example GmbH' }, emails: ['ANNA@example.com', 'anna.e@example.net'], phones: ['+1 555 0100', '+1 555 0177'] });

function MergeHost({ group, onClose }: { group: DuplicateGroup | null; onClose: () => void }) {
  const actions = useContactActions();
  return <MergeReviewDialog group={group} contacts={[anna, annaToo]} onClose={onClose} actions={actions} />;
}

beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  vi.mocked(api.post).mockResolvedValue({ data: {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('MergeReviewDialog', () => {

  it('asks for a field the server names in CHOICE_REQUIRED and shows TOO_MANY_VALUES in place', async () => {
    const onClose = vi.fn();
    render(<QueryClientProvider client={client()}><MergeHost group={duplicateGroup('g', [anna, annaToo])} onClose={onClose} /></QueryClientProvider>);
    const dialog = await screen.findByRole('dialog');
    vi.mocked(api.post).mockResolvedValueOnce({ error: 'Choose which contact\'s value to keep for each field that differs.', status: 400, code: 'CHOICE_REQUIRED', conflicts: ['organization'] });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Merge' }));
    expect(await within(dialog).findByText('Choose a value for each field that differs.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Merge' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Example Labs' }));
    vi.mocked(api.post).mockResolvedValueOnce({ error: 'Together these contacts have more than 100 phone numbers.', status: 400, code: 'TOO_MANY_VALUES', details: { kinds: ['phone'], kept_properties: false } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Merge' }));
    expect(await within(dialog).findByText('Together these contacts have more than 100 phone numbers.')).toBeInTheDocument();
    expect(api.post).toHaveBeenLastCalledWith('/contacts/merges', expect.objectContaining({ choices: { organization: 'a1' }, survivor_id: 'a1' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(state.toast).not.toHaveBeenCalled();
  });

  it('closes on VERSION_CONFLICT with a notice that nothing was merged', async () => {
    const onClose = vi.fn();
    render(<QueryClientProvider client={client()}><MergeHost group={duplicateGroup('g', [anna, annaToo])} onClose={onClose} /></QueryClientProvider>);
    const dialog = await screen.findByRole('dialog');
    vi.mocked(api.post).mockResolvedValueOnce({ error: 'These contacts were changed since you looked at them.', status: 409, code: 'VERSION_CONFLICT', contacts: [anna] });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'These contacts changed meanwhile' }));
  });

});

describe('ContactImportDialog', () => {
  const summary: ImportSummary = {
    id: 'imp1', format: 'vcard3', expires_at: '2026-06-16T09:30:00.000Z',
    counts: { cards: 3, new: 1, present: 1, duplicates: 1 },
    groups: [
      { id: 'g-new', cards: [1], match: 'new', confidence: null, existing_ids: [], reasons: [], conflicts: [], default_decision: 'add' },
      { id: 'g-same', cards: [2], match: 'identical', confidence: null, existing_ids: ['a1'], reasons: [], conflicts: [], default_decision: 'skip' },
      { id: 'g-dup', cards: [3], match: 'duplicate', confidence: 'high', existing_ids: ['a1'], reasons: [{ kind: 'email', detail: 'anna@example.com' }], conflicts: ['organization'], default_decision: 'merge',
        summaries: [{ card: 3, display_name: 'Anna Example', name: { display: null, given: 'Anna', family: 'Example', middle: null, prefix: null, suffix: null },
          organization: { name: 'Example GmbH', department: null }, job_title: null, birthday: null, anniversary: null, emails: ['anna@example.com'], phones: [], has_photo: false }] },
    ],
    warnings: [{ card: 3, property: 'PHOTO', code: 'PHOTO_UNREADABLE', message: 'The photo could not be read and was kept as it is.' }],
    sample_names: ['Anna Example', 'Jürgen Müller'],
  };

  it('shows the cards behind a conflict and resumes a failed import', async () => {
    vi.mocked(api.uploadBlob).mockResolvedValueOnce({ data: summary });
    const failed = { id: 'imp1', state: 'failed', progress: 0.5, expires_at: summary.expires_at, error: { code: 'RESTORE_IN_PROGRESS', message: 'A restore of contacts is running. Import again when it has finished.' },
      result: { added: 1, merged: 0, skipped: 0, kept_conflicts: [], warnings: [{ card: 3, property: 'PHOTO', code: 'PHOTO_TOO_LARGE', message: 'The photo is larger than 20 MB and was not imported' }] } };
    vi.mocked(api.post).mockResolvedValueOnce({ data: failed });
    render(<QueryClientProvider client={client()}><ContactImportDialog open onClose={() => {}} /></QueryClientProvider>);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Choose a file'), { target: { files: [new File(['BEGIN:VCARD'], 'phone.vcf', { type: 'text/vcard' })] } });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Review conflicts (1)' }));
    expect(within(dialog).getByText(/In the file: Anna Example · Example GmbH/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import 2 contacts' }));
    expect(await within(dialog).findByText('The import stopped')).toBeInTheDocument();
    expect(within(dialog).getByText(/A restore of contacts is running/)).toBeInTheDocument();
    expect(within(dialog).getByText('So far: 1 added, 0 merged, 0 skipped.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByText('1 warning'));
    expect(within(dialog).getByText('Contact 3 (PHOTO): The photo is larger than 20 MB and was not imported')).toBeInTheDocument();
    vi.mocked(api.post).mockResolvedValueOnce({ data: { ...failed, state: 'committed', progress: 1, error: null, result: { ...failed.result, added: 2 } } });
    fireEvent.click(within(dialog).getByRole('button', { name: /try again/i }));
    expect(await within(dialog).findByText('Added')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it('shows the server refusal of a file and lets another be chosen', async () => {
    vi.mocked(api.uploadBlob).mockResolvedValueOnce({ error: 'The requested API endpoint was not found.', status: 404 });
    render(<QueryClientProvider client={client()}><ContactImportDialog open onClose={() => {}} /></QueryClientProvider>);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Choose a file'), { target: { files: [new File(['x'], 'x.csv', { type: 'text/csv' })] } });
    expect(await within(dialog).findByText('The file could not be read')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Choose file' })).toBeEnabled();
  });
});
