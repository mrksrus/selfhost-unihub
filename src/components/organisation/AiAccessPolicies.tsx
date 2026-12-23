import { useId } from 'react';
import type { PolicyValues } from '@/lib/policies-api';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { RadioRow } from '@/components/ui/radio';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SettingsBlock } from '@/components/settings/SettingsLayout';

// Admin › Policies › AI access beyond its rows: what turning it on means and
// the address AI apps are given, whether assistants may send, and the warning
// of sending without UniHub's notice. The organisation decides and answers
// for its use; these texts never say otherwise.

/** Shown under "AI access" while it is being turned on, with the address AI apps will reach UniHub at. */
export function AiTurnOn({ origins, origin, onOrigin }: { origins: readonly string[]; origin: string | null; onOrigin: (next: string) => void }) {
  const id = useId();
  return (
    <SettingsBlock>
      <div className="space-y-3 rounded-row bg-warning/10 p-4 text-sm">
        <p>An AI app may send personal or confidential information to its provider. Hidden instructions in a message can trick it into acting without your permission. Check why you may share the data, the provider's terms and where the data goes. Complete any required privacy assessment and workplace approvals first. Tell staff what is logged and show them how to use the app safely. Limit access and keep logs only as long as needed.</p>
        <p className="text-muted-foreground">The organisation running UniHub must check that its use of AI follows the AI Act, the GDPR and local rules. Each user must check what they may share or do. Neither UniHub nor its developer checks this for you. The developer has not had a lawyer review these suggestions.</p>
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

type Outgoing = PolicyValues['ai.outgoing'];
const OUTGOING: { value: Outgoing; label: string; help: string }[] = [
  { value: 'drafts', label: 'Let assistants save drafts but not send.', help: 'Choose this if a person must check and send each email. Assistants cannot send outside invitations.' },
  { value: 'notice', label: 'Let assistants send with UniHub\'s notice.',
    help: 'This is the default. Use it when assistants may send. UniHub identifies the AI assistant and the person it acts for at the top of each email and in the meeting title.' },
  { value: 'unmarked', label: 'Let assistants send without UniHub adding a notice.',
    help: 'Use this only if recipients already get a clear AI notice in time or your organisation has checked why none is needed. This also lets assistants share calendars through Google or Microsoft without a UniHub notice.' },
];
// The server has no location and nothing may be looked up or sent: the note follows this browser's own time zone, read here and kept nowhere.
const inEurope = () => Intl.DateTimeFormat().resolvedOptions().timeZone?.startsWith('Europe/') ?? false;

/** "May AI assistants send mail and invitations?": the three answers, each with what it means, and the AI Act note for a browser in Europe. */
export function AiOutgoingChoice({ id, value, onChange }: { id: string; value: unknown; onChange: (next: Outgoing) => void }) {
  return (
    <div className="w-full space-y-3">
      <fieldset>
        <legend className="sr-only">May AI assistants send mail and invitations?</legend>
        {OUTGOING.map(choice => (
          <RadioRow key={choice.value} id={`${id}-${choice.value}`} name={id} checked={value === choice.value} onChange={() => onChange(choice.value)} label={choice.label} description={choice.help} />
        ))}
      </fieldset>
      {inEurope() && (
        <p className="rounded-field bg-muted px-3 py-2 text-sm">Under the EU AI Act, people may need to be told when an AI contacts them. UniHub's notice is one way to do this. Your organisation must check what applies to it.</p>
      )}
    </div>
  );
}

/** In the save dialog while sending without UniHub's notice is being chosen: the warning and the administrator's confirmation, which the server asks for. */
export function UnmarkedJustification({ checked, onChange }: { checked: boolean; onChange: (next: boolean) => void }) {
  const id = useId();
  return (
    <div className="space-y-3 rounded-field bg-warning/10 px-3 py-3 text-sm">
      <p>Recipients may think a person sent the message. Check that everyone who receives mail or invitations will know from the start that an AI is acting and for whom, or document why no notice is required. If a person must send each email, choose drafts only instead. UniHub records who saves this change.</p>
      <div className="flex items-start gap-3">
        <Checkbox id={id} className="mt-0.5" checked={checked} onCheckedChange={next => onChange(next === true)} />
        <label htmlFor={id}>I have checked that another notice covers every affected recipient in time or that our organisation has documented why no notice is needed.</label>
      </div>
    </div>
  );
}
