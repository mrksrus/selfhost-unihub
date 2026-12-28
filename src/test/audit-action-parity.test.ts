import { describe, expect, it, vi } from 'vitest';
import { auditActionLabel } from '@/lib/admin-api';

describe('the security log\'s words', () => {
  it('every action the server records has a sentence on the page', async () => {
    // By its path alone: the page's type check has no place for the server's own modules.
    const { AUDIT_ACTIONS } = await vi.importActual<{ AUDIT_ACTIONS: readonly string[] }>('../../api/src/services/audit');
    expect(AUDIT_ACTIONS.length).toBeGreaterThan(80);
    expect(AUDIT_ACTIONS.filter(action => auditActionLabel({ action, details: null }) === action)).toEqual([]);
  });

  it('a rule that was cleared reads as removed', () => {
    const cleared = { key: 'modules.calendar', from: 'forbidden', to: null };
    expect(auditActionLabel({ action: 'admin.policy_changed', details: { ...cleared, target: 'group-1' } })).toBe('Removed a policy for a group: modules.calendar');
    expect(auditActionLabel({ action: 'admin.policy_changed', details: { ...cleared, to: 'allowed' } })).toBe('Changed a policy: modules.calendar to allowed');
  });
});
