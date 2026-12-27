import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTheme } from 'next-themes';
import { useLook } from '@/components/theme/use-look';
import type { Language } from '@/i18n';
import { RELATED } from './content';
import { pictureFor } from './pictures';

// An article's text as React elements. Only what the format allows becomes
// structure (docs/HELP.md); anything else, HTML included, shows as the text it is.

interface Context {
  language: Language;
  /** The address of another article; null when there is none, and the link shows as text. */
  helpHref: (id: string) => string | null;
}

type Block =
  | { kind: 'step'; number: number; text: string; inside: Block[] }
  | { kind: 'bullets'; items: string[] }
  | { kind: 'picture'; name: string; alt: string }
  | { kind: 'heading' | 'lead' | 'text'; text: string }
  | { kind: 'related'; label: string; links: string };

function blocks(text: string): Block[] {
  const flat: Block[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const last = flat.at(-1);
    let match: RegExpExecArray | null;
    if (!line) continue;
    if ((match = /^!\[(.*)\]\(img:([\w-]+)\)$/.exec(line))) flat.push({ kind: 'picture', alt: match[1], name: match[2] });
    else if ((match = /^### (.+)$/.exec(line))) flat.push({ kind: 'heading', text: match[1] });
    else if ((match = /^(\d+)\. (.+)$/.exec(line))) flat.push({ kind: 'step', number: Number(match[1]), text: match[2], inside: [] });
    else if ((match = /^- (.+)$/.exec(line))) { if (last?.kind === 'bullets') last.items.push(match[1]); else flat.push({ kind: 'bullets', items: [match[1]] }); }
    else if ((match = /^\*\*([^*]+)\*\*$/.exec(line))) flat.push({ kind: 'lead', text: match[1] });
    else if ((match = RELATED.exec(line))) flat.push({ kind: 'related', label: match[1], links: match[2] });
    else flat.push({ kind: 'text', text: line });
  }
  // A picture after a step belongs to that step; so does a bullet list when another step follows it.
  const out: Block[] = [];
  flat.forEach((block, index) => {
    const step = out.at(-1);
    const stepFollows = () => { let next = index + 1; while (flat[next]?.kind === 'picture' || flat[next]?.kind === 'bullets') next++; return flat[next]?.kind === 'step'; };
    if (step?.kind === 'step' && (block.kind === 'picture' || (block.kind === 'bullets' && stepFollows()))) step.inside.push(block);
    else out.push(block);
  });
  return out;
}

const LINK = 'rounded-sm text-accent underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
// **control**, `code`, [title](help:id) and [text](app:/path).
const INLINE = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((help|app):([^)\s]+)\)/g;

function inline(text: string, context: Context): ReactNode[] {
  const out: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, bold, code, label, kind, target] = match;
    if (match.index > end) out.push(text.slice(end, match.index));
    end = match.index + whole.length;
    if (bold !== undefined) out.push(<strong key={end} className="font-semibold">{inline(bold, context)}</strong>);
    else if (code !== undefined) out.push(<code key={end} className="rounded-md bg-muted px-1 py-0.5 font-mono text-[0.875em]">{code}</code>);
    else {
      // A place in the app is a path of this page, never another site.
      const href = kind === 'help' ? context.helpHref(target) : /^\/(?![/\\])/.test(target) ? target : null;
      out.push(href ? <Link key={end} to={href} className={LINK}>{inline(label, context)}</Link> : <Fragment key={end}>{inline(label, context)}</Fragment>);
    }
  }
  if (end < text.length) out.push(text.slice(end));
  return out;
}

/** A picture of the app in the look the page has now, in a quiet frame, with its place kept while it loads. */
function Picture({ name, alt, language }: { name: string; alt: string; language: Language }) {
  const { resolvedTheme } = useTheme();
  const { looks } = useLook();
  const mode = resolvedTheme === 'light' ? 'light' : 'dark';
  const picture = pictureFor(name, language, mode, looks[mode]);
  // The steps work without it: a picture that does not exist is left out.
  if (!picture) return null;
  return <img src={picture.src} alt={alt} width={picture.width} height={picture.height} loading="lazy" decoding="async"
    className="my-4 block h-auto max-w-[min(100%,680px)] rounded-row border border-border bg-muted" />;
}

function render(list: Block[], context: Context): ReactNode[] {
  const out: ReactNode[] = [];
  let sectioned = false;
  for (let index = 0; index < list.length; index++) {
    const block = list[index];
    if (block.kind === 'step') {
      const steps = [block];
      for (let next = list[index + 1]; next?.kind === 'step'; next = list[index + 1]) { steps.push(next); index++; }
      // The numbers are the written ones: a list goes on after a paragraph that stands between two steps.
      out.push(<ol key={index} className="my-3 list-decimal space-y-2.5 pl-6 marker:font-semibold marker:text-muted-foreground">
        {steps.map((step, at) => <li key={at} value={step.number} className="pl-1">{inline(step.text, context)}{render(step.inside, context)}</li>)}
      </ol>);
    } else if (block.kind === 'bullets') {
      out.push(<ul key={index} className="my-3 list-disc space-y-1.5 pl-6 marker:text-muted-foreground">
        {block.items.map((item, at) => <li key={at} className="pl-1">{inline(item, context)}</li>)}
      </ul>);
    } else if (block.kind === 'picture') {
      out.push(<Picture key={index} name={block.name} alt={block.alt} language={context.language} />);
    } else if (block.kind === 'heading') {
      sectioned = true;
      out.push(<h3 key={index} className="mb-2 mt-8 text-[17px] font-semibold tracking-tight">{inline(block.text, context)}</h3>);
    } else if (block.kind === 'lead') {
      // A line that is only bold heads what follows, one level under the section it stands in.
      const Level = sectioned ? 'h4' : 'h3';
      out.push(<Level key={index} className="mb-1 mt-6 font-semibold">{block.text}</Level>);
    } else if (block.kind === 'related') {
      out.push(<p key={index} className="mt-8 text-sm text-muted-foreground">{block.label}: {inline(block.links, context)}</p>);
    } else {
      out.push(<p key={index} className="my-3">{inline(block.text, context)}</p>);
    }
  }
  return out;
}

export function HelpText({ text, ...context }: Context & { text: string }) {
  return <div className="text-[15px] leading-7 [overflow-wrap:anywhere] [&>:first-child]:mt-0 [&>:last-child]:mb-0">{render(blocks(text), context)}</div>;
}
