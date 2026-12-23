import { useId, useState } from 'react';
import type { AdminPolicy } from '@/lib/admin-api';
import type { PolicyKey, PolicyValues } from '@/lib/policies-api';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SettingsBlock, SettingsSection } from '@/components/settings/SettingsLayout';
import { PasswordConfirmDialog } from '@/components/admin/PasswordConfirmDialog';

// Admin › Policies › AI access beyond its rows: what turning it on means and
// the address AI apps are given, the warning of sending without UniHub's
// notice, and UniHub's suggested starting values. The organisation decides
// and answers for its use; these texts never say otherwise.

/** Shown under "AI access" while it is being turned on, with the address AI apps will reach UniHub at. */
export function AiTurnOn({ origins, origin, onOrigin }: { origins: readonly string[]; origin: string | null; onOrigin: (next: string) => void }) {
  const id = useId();
  return (
    <SettingsBlock>
      <div className="space-y-3 rounded-row bg-warning/10 p-4 text-sm">
        <p>External AI providers may receive confidential and personal data. Malicious instructions can trigger unintended actions. Before enabling access, verify legal grounds, provider contracts, transfers, impact assessments, staff information and workplace approvals. Limit permissions and log retention.</p>
        <p className="text-muted-foreground">Your organisation decides whether and how it uses AI, and is responsible for doing so lawfully. UniHub provides these settings; it does not check whether they fit your situation or the law that applies to you.</p>
        <div className="space-y-2 pt-1">
          <Label htmlFor={id}>Address AI apps reach UniHub at</Label>
          {origins.length ? (
            <Select value={origin ?? ''} onValueChange={onOrigin}>
              <SelectTrigger id={id} className="w-full sm:w-96"><SelectValue placeholder="Choose an address" /></SelectTrigger>
              <SelectContent>{origins.map(entry => <SelectItem key={entry} value={entry}>{entry}</SelectItem>)}</SelectContent>
            </Select>
          ) : <p id={id} className="text-warning">This server names no address of its own to choose from. Set its allowed addresses (ALLOWED_ORIGINS), then turn AI access on.</p>}
          <p className="text-xs text-muted-foreground">The address people open UniHub at from outside. AI apps are given it with /api/mcp, and it stays until AI access is turned off and on again.</p>
        </div>
      </div>
    </SettingsBlock>
  );
}

/** In the save dialog while "No additional UniHub notice" is being chosen: the warning and the administrator's confirmation, which the server asks for. */
export function UnmarkedJustification({ checked, onChange }: { checked: boolean; onChange: (next: boolean) => void }) {
  const id = useId();
  return (
    <div className="space-y-3 rounded-field bg-warning/10 px-3 py-3 text-sm">
      <p>AI disclosure may be legally required. Enable only if human sending, equivalent disclosure or a documented exception is assured.</p>
      <div className="flex items-start gap-3">
        <Checkbox id={id} className="mt-0.5" checked={checked} onCheckedChange={next => onChange(next === true)} />
        <label htmlFor={id}>People send these messages themselves, an equivalent notice is given, or a documented exception applies.</label>
      </div>
    </div>
  );
}

/** What Apply sets: the list below in the server's values. How long Activity entries are kept is a log setting, saved beside them. */
const EU_VALUES = {
  'ai.outgoing': 'notice', 'ai.admin': 'off', 'ai.connection_max_days': 90, 'ai.connections_per_person': 3, 'logs.activity': 'on', 'ai.recordings': 'off',
} as const satisfies Partial<PolicyValues>;
const EU_RETENTION_DAYS = 90;
const EU_LINES = [
  'Messages the AI sends: AI sends with UniHub\'s notice; "No additional UniHub notice" off',
  'Administrator AI access: off',
  'Longest connection: 90 days; connections per person: 3',
  'Activity log: on; Activity log kept 90 days',
  'Recordings for AI: off (recordings can hold special-category data)',
];
export type EuSet = Partial<Record<keyof typeof EU_VALUES, unknown>>;

/**
 * UniHub's suggested starting values for the European Union. Apply names
 * every value that would change, from what to what, and saves with the
 * administrator's password; each row stays changeable afterwards.
 */
export function EuRecommended({ policies, retention, label, value, pending, onApply }: {
  policies: Partial<Record<PolicyKey, AdminPolicy>>;
  /** How long Activity entries are kept now; undefined while not known, and then left as it is. */
  retention: number | undefined;
  label: (key: PolicyKey) => string; value: (value: unknown, key: PolicyKey) => string; pending: boolean;
  /** `keepDays` when the Activity log's time changes too; `done` closes the dialog. */
  onApply: (password: string, set: EuSet, keepDays: number | undefined, done: () => void) => void;
}) {
  const [open, setOpen] = useState(false);
  const keys = (Object.keys(EU_VALUES) as (keyof typeof EU_VALUES)[]).filter(key => policies[key] && policies[key]!.value !== EU_VALUES[key]);
  const keepDays = retention !== undefined && retention !== EU_RETENTION_DAYS ? EU_RETENTION_DAYS : undefined;
  const changes = [
    ...keys.map(key => `${label(key)}: from ${value(policies[key]!.value, key)} to ${value(EU_VALUES[key], key)}`),
    ...(keepDays ? [`Activity log entries are kept: from ${retention} days to ${keepDays} days`] : []),
  ];
  return (
    <SettingsSection title="EU recommended settings" description="UniHub's suggested starting point. Not legal advice; applying it does not make your use lawful.">
      <SettingsBlock className="space-y-3">
        <ul className="list-disc space-y-1 pl-5 text-sm">{EU_LINES.map(line => <li key={line}>{line}</li>)}</ul>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" disabled={!changes.length || pending} onClick={() => setOpen(true)}>Apply…</Button>
          <p className="text-sm text-muted-foreground">{changes.length ? 'Apply shows what would change before it saves. Every value stays yours to change.' : 'These values are in place. Every value stays yours to change.'}</p>
        </div>
      </SettingsBlock>
      <PasswordConfirmDialog open={open} onClose={() => setOpen(false)} title="Apply the EU recommended settings?" className="max-h-[90dvh] overflow-y-auto"
        description="These values change for everyone on this server. Each stays yours to change afterwards. Applying them is not legal advice and does not make your use lawful."
        actionLabel="Apply" pending={pending}
        onConfirm={password => onApply(password, Object.fromEntries(keys.map(key => [key, EU_VALUES[key]])), keepDays, () => setOpen(false))}>
        <ul aria-label="What changes" className="list-disc space-y-1 rounded-field bg-muted py-2 pl-8 pr-3 text-sm">{changes.map(change => <li key={change}>{change}</li>)}</ul>
      </PasswordConfirmDialog>
    </SettingsSection>
  );
}
