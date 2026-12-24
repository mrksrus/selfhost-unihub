import { useId, type ReactNode } from 'react';
import { usePolicies } from '@/hooks/use-policies';
import { AI_LEVELS, AI_LEVEL_NAMES, AI_MODULES, AI_MODULE_NAMES, aiRank, type AiLevel, type AiModule } from '@/lib/ai-access-api';
import { Chip, ChipGroup } from '@/components/ui/chips';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PolicyNote } from '@/components/ui/policy-note';
import { t } from '@/i18n';

/**
 * "What it may do": each module at off, read, or read and write. A level
 * above the administrator's is greyed, with the administrator's sentence
 * under its row. The Connect page and Settings › AI access share it.
 */
export function AiLevelsChoice({ ceilings, levels, onChoose, disabled = false, children }: {
  ceilings: Record<AiModule, AiLevel>; levels: Record<AiModule, AiLevel>; onChoose: (module: AiModule, level: AiLevel) => void;
  /** While a choice saves: further choices are ignored, but the chips stay enabled so keyboard focus stays in the group. */
  disabled?: boolean;
  /** A line under the rows. */
  children?: ReactNode;
}) {
  const { policies } = usePolicies();
  const id = useId();
  // The administrator's sentence for a lowered module; a limit without one (the overall level, a module switched off) is said once.
  const lockOf = (module: AiModule) => (ceilings[module] === 'read_write' ? undefined : policies[`ai.${module}`].reason ?? undefined);
  const unexplained = AI_MODULES.some(module => ceilings[module] !== 'read_write' && !lockOf(module));
  return (
    <section aria-labelledby={id} className="space-y-2.5">
      <div>
        <h2 id={id} className="text-base font-semibold">{t('What it may do')}</h2>
        {unexplained && <PolicyNote reason={t('Greyed levels are not available for your account.')} />}
      </div>
      <div className="rounded-card bg-card p-1.5">
        {AI_MODULES.map(module => (
          <div key={module} className="min-h-[52px] px-3.5 py-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <p className="text-sm font-medium">{AI_MODULE_NAMES[module]}</p>
              <ChipGroup label={AI_MODULE_NAMES[module]} className="mx-0 shrink-0 flex-wrap overflow-visible px-0">
                {AI_LEVELS.map(level => (
                  <Chip key={level} selected={levels[module] === level} disabled={aiRank(level) > aiRank(ceilings[module])}
                    onSelect={() => { if (!disabled) onChoose(module, level); }}>{AI_LEVEL_NAMES[level]}</Chip>
                ))}
              </ChipGroup>
            </div>
            {lockOf(module) && <PolicyNote reason={lockOf(module)!} className="mt-2" />}
          </div>
        ))}
      </div>
      {children}
    </section>
  );
}

/** The person's password and a fresh authentication code: asked before a connection is made or given more. */
export function AiIdentityFields({ password, onPassword, code, onCode }: { password: string; onPassword: (next: string) => void; code: string; onCode: (next: string) => void }) {
  const id = useId();
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={`${id}-password`}>{t('Password')}</Label>
        <Input id={`${id}-password`} type="password" autoComplete="current-password" value={password} onChange={event => onPassword(event.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-code`}>{t('Authentication code')}</Label>
        <Input id={`${id}-code`} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => onCode(event.target.value)} aria-describedby={`${id}-code-hint`} />
        <p id={`${id}-code-hint`} className="text-xs text-muted-foreground">{t('From your authenticator app. A code works once: if you just signed in with one, wait for the next.')}</p>
      </div>
    </>
  );
}
