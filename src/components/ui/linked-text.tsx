import { openExternal } from '@/lib/platform';

const LINK = /(https?:\/\/[^\s<>"]+[^\s<>".,:;!?)\]}'])/g;

/**
 * Text shown as text, its web addresses as links that open outside UniHub
 * (in the Android app through the phone, so a meeting's address reaches its
 * own app). Nothing else in it is rendered.
 */
export function LinkedText({ text }: { text: string }) {
  // split() with one capture group puts the addresses at the odd places.
  return <>{text.split(LINK).map((part, index) => (index % 2
    ? <a key={index} href={part} target="_blank" rel="noopener noreferrer" onClick={event => { if (openExternal(part)) event.preventDefault(); }}
        className="rounded-sm break-words text-accent underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:inline-block touch:max-w-full touch:py-3 touch:-my-3">{part}</a>
    : part))}</>;
}
