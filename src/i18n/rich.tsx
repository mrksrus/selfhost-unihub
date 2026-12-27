import { Fragment, type ReactNode } from 'react';
import { t } from '.';

/**
 * For a name someone else chose, marked `<name>{name}</name>` in the sentence: rich('Revoke <name>{name}</name>?', ...isolated(name)).
 * `<bdi>` keeps its writing direction to itself, and the name never goes through the sentence's own tags.
 */
export const isolated = (name: string) => [{ name: () => <bdi>{name}</bdi> }, { name: '' }] as const;

/**
 * A sentence with marked words: rich('Read the <a>upgrade notes</a> first.', { a: text => <Link to="/x">{text}</Link> }).
 * Plain tag names without attributes, not nested; the German has the same tags.
 */
export function rich(text: string, tags: Record<string, (chunk: string) => ReactNode>, values?: Record<string, string | number>): ReactNode {
  // The text is one literal at the call site; its values are in `values`.
  const shown = (t as (text: string, values?: Record<string, string | number>) => string)(text, values);
  return shown.split(/(<(\w+)>.*?<\/\2>)/s).map((part, index, parts) => {
    // split() hands back each tag's whole match, then its name: the name is skipped, the match rendered.
    if (index % 3 === 2) return null;
    const match = index % 3 === 1 ? /^<(\w+)>(.*)<\/\1>$/s.exec(part) : null;
    const render = match && Object.prototype.hasOwnProperty.call(tags, match[1]) ? tags[match[1]] : null;
    return <Fragment key={index}>{render ? render(match![2]) : part}</Fragment>;
  });
}
