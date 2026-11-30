import { useCallback, useEffect, useRef, useState } from 'react';

export type MailAccountSelection =
  | { kind: 'none' }
  | { kind: 'all' }
  | { kind: 'legacy' }
  | { kind: 'account'; id: string };

export function parseMailAccountSelection(value: string | null): MailAccountSelection {
  if (!value) return { kind: 'none' };
  if (value === 'all' || value === 'legacy') return { kind: value };
  return { kind: 'account', id: value };
}

// Strings only cross the existing query/storage interface. Data-changing
// workflows use accountId, which virtual views cannot supply.
export function useMailAccountSelection() {
  // The remembered view (all accounts by default), so the list is asked for with the accounts;
  // Legacy waits for them, since it has no Inbox.
  const [selection, setSelection] = useState<MailAccountSelection>(() => {
    const last = readLastAccount() ?? 'all';
    return last === 'legacy' ? { kind: 'none' } : parseMailAccountSelection(last);
  });
  const selectAccount = useCallback((value: string | null) => setSelection(parseMailAccountSelection(value)), []);
  const accountId = selection.kind === 'account' ? selection.id : null;
  const queryAccount = selection.kind === 'none' ? null : selection.kind === 'account' ? selection.id : selection.kind;
  return { selection, accountId, queryAccount, selectAccount };
}

const LAST_ACCOUNT_KEY = 'mail_last_selected_account';
function readLastAccount() {
  try { return localStorage.getItem(LAST_ACCOUNT_KEY); } catch { return null; }
}

/**
 * Checks the view chosen before the accounts were known once they are (`null`
 * until then): an account that is gone becomes all accounts, and without any
 * account nothing is selected. Restores the last view when none is selected,
 * then remembers each later choice. Legacy has no Inbox, so restoring it also
 * selects All mail through `selectFolder` (a stable state setter).
 */
export function useRememberedMailAccount(known: { id: string }[] | null, selected: string | null,
  select: (value: string | null) => void, selectFolder: (folder: string) => void) {
  const checked = useRef(false);
  useEffect(() => {
    if (!known || checked.current) return;
    checked.current = true;
    if (!known.length) select(null);
    else if (selected && selected !== 'all' && selected !== 'legacy' && !known.some(account => account.id === selected)) select('all');
  }, [known, selected, select]);

  useEffect(() => {
    if (known?.length && !selected) {
      const lastAccountId = localStorage.getItem(LAST_ACCOUNT_KEY);
      const lastAccount = known.find(a => a.id === lastAccountId);

      if (lastAccountId === 'legacy') {
        select('legacy');
        selectFolder('all');
      } else if (lastAccountId === 'all') {
        select('all');
      } else if (lastAccount) {
        select(lastAccount.id);
      } else {
        // Default to all accounts
        select('all');
      }
    }
  }, [known, selected, select, selectFolder]);

  useEffect(() => {
    if (selected) {
      localStorage.setItem(LAST_ACCOUNT_KEY, selected);
    }
  }, [selected]);
}
