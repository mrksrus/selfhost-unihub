// Turning mail HTML into text. Anyone can send it, in any shape and up to
// 50 MB, so each pattern passes over a stretch of text once: one that starts
// again at every "<" would hold up the server for minutes.

/** The most of one HTML text that is read. */
const MAX_HTML_CHARS = 5_000_000;
/** Cut before a tag that the limit goes through: a picture's address, written into the HTML, is no text. */
function firstPart(html: string) {
  if (html.length <= MAX_HTML_CHARS) return html;
  const cut = html.slice(0, MAX_HTML_CHARS), tag = cut.lastIndexOf('<');
  return tag > cut.lastIndexOf('>') ? cut.slice(0, tag) : cut;
}

/** What a page does not show (comments, title, style and script elements) out, of the first MAX_HTML_CHARS; an unfinished one hides the rest, as in a browser. */
const withoutStyles = (html: string) => firstPart(html).replace(/<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<(style|script|title)(?=[\s/>])[\s\S]*?(?:<\/\1(?=[\s/>])[^>]*(?:>|$)|$)/gi, ' ');

// These only format words, or a part of one, so nothing parts the text around them.
const IN_WORDS = new Set('b big code del em font i ins mark o:p s small span strike strong sub sup u wbr'.split(' '));
/** Every other tag becomes a space; a "<" that begins no tag, or that no ">" follows, is text. In one pass, where every "<" finds its ">". */
function withoutTags(html: string) {
  const end = html.lastIndexOf('>') + 1;
  return html.slice(0, end).replace(/<(?=[a-z/!?])\/?([a-z][^\s<>/]*)?[^>]*>/gi, (_, name = '') => IN_WORDS.has(name.toLowerCase()) ? '' : ' ') + html.slice(end);
}

// Marks where a table cell begins, until the text is made.
const CELL = '\uE000';
/** The HTML with a mark and a space before each table cell, so marks side by side are never one word; a cell's own first and last paragraph is no line of its own. */
const markCells = (html: string) => html.replace(/\uE000/g, '')
  .replace(/(<t[dh](?:\s[^<>]*)?>)\s{0,50}(?:<(?:p|div)(?:\s[^<>]*)?>\s{0,50}){1,3}/gi, '$1').replace(/(?:<\/(?:p|div)>\s{0,50}){1,3}(?=<\/t[dh][\s>])/gi, '')
  .replace(/(?<!\s)\s*(?=<t[dh][\s>])/gi, `${CELL} `);
/** The marks as bars, so the numbers of two cells ("3", "240 €") never read as one; none where a line begins or ends. */
const cellBars = (text: string) => text.replace(/[ \t\u00a0\uE000]+/g, (gap, at: number) => !gap.includes(CELL) ? gap
  : at === 0 || text[at - 1] === '\n' || at + gap.length === text.length || text[at + gap.length] === '\n' ? '' : ' | ');

const usualEntities = (text: string) => text.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** The text a person sees in HTML; blocks and line breaks end a line. `entities` decodes what is left once the tags are gone. */
const textOf = (html: unknown, entities = usualEntities) => cellBars(entities(withoutTags(markCells(withoutStyles(String(html ?? ''))).replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d|blockquote)>|(?=<(?:tr|blockquote)[\s>])/gi, '\n')))
  .replace(/[ \t\u00a0]+/g, ' ')).replace(/(?<!\s)\s*\n\s*/g, '\n').trim();

export { MAX_HTML_CHARS, withoutStyles, withoutTags, markCells, cellBars, textOf };
