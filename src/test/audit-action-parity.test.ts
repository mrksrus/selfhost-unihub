import { describe, expect, it, vi } from 'vitest';
import { auditActionLabel } from '@/lib/admin-api';
import { POLICY_KEYS } from '@/lib/policies-api';
import { policyWords } from '@/components/organisation/PolicyEditor';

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

  it('a changed app lock rule names what must be locked, not the stored list', () => {
    const changed = (to: string) => auditActionLabel({ action: 'admin.policy_changed', details: { key: 'app_lock.required', from: null, to } }, policyWords);
    expect(changed('app')).toBe('Changed a policy: App lock required to Whole app');
    expect(changed('mail,contacts')).toBe('Changed a policy: App lock required to Mail, Contacts');
    expect(auditActionLabel({ action: 'admin.policy_changed', details: { key: 'ai.outgoing', from: 'notice', to: 'drafts' } }, policyWords))
      .toBe('Changed a policy: May AI assistants send mail and invitations? to Let assistants save drafts but not send.');
  });

  it('every rule an administrator can change has a name, also one set on another page', () => {
    // It has one value, so no entry about it exists.
    expect(POLICY_KEYS.filter(key => key !== 'accounts.admin_manage' && policyWords(key, null).key === key)).toEqual([]);
    expect(auditActionLabel({ action: 'admin.policy_changed', details: { key: 'logs.activity', from: 'off', to: 'on' } }, policyWords)).toBe('Changed a policy: Activity log to On');
  });
});
