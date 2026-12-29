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

/** Style and script elements out, of the first MAX_HTML_CHARS; an unfinished one hides the rest, as in a browser. */
const withoutStyles = (html: string) => firstPart(html).replace(/<(style|script)(?=[\s/>])[\s\S]*?(?:<\/\1(?=[\s/>])[^>]*(?:>|$)|$)/gi, ' ');

/** Every tag becomes a space; a "<" that no ">" follows is text. */
function withoutTags(html: string) {
  const end = html.lastIndexOf('>') + 1;
  return html.slice(0, end).replace(/<[^>]+>/g, ' ') + html.slice(end);
}

const usualEntities = (text: string) => text.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** The text a person sees in HTML; blocks and line breaks end a line. `entities` decodes what is left once the tags are gone. */
const textOf = (html: unknown, entities = usualEntities) => entities(withoutTags(withoutStyles(String(html ?? '')).replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n')))
  .replace(/[ \t\u00a0]+/g, ' ').replace(/(?<!\s)\s*\n\s*/g, '\n').trim();

/** Whether the HTML shows one word of thousands of characters, tags inside it or not. */
const hasLongWord = (html: string) => withoutStyles(html).replace(/<[^>]*(>|$)/g, '').split(/[ \t\r\n\f]+/).some(word => word.length > 4000);

export { MAX_HTML_CHARS, withoutStyles, withoutTags, textOf, hasLongWord };
