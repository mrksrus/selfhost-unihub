// Turning mail HTML into text. Anyone can send it, in any shape and up to
// 50 MB, so each pattern passes over a stretch of text once: one that starts
// again at every "<" would hold up the server for minutes.

/** Style and script elements out; an unfinished one hides the rest, as in a browser. */
const withoutStyles = (html: string) => html.replace(/<(style|script)(?=[\s/>])[\s\S]*?(?:<\/\1(?=[\s/>])[^>]*(?:>|$)|$)/gi, ' ');

/** Every tag becomes a space; a "<" that no ">" follows is text. */
const withoutTags = (html: string) => html.replace(/<[^>]+(>|$)/g, (text, end: string) => (end ? ' ' : text));

const usualEntities = (text: string) => text.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** The text a person sees in HTML; blocks and line breaks end a line. `entities` decodes what is left once the tags are gone. */
const textOf = (html: unknown, entities = usualEntities) => entities(withoutTags(withoutStyles(String(html ?? '')).replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n')))
  .replace(/[ \t\u00a0]+/g, ' ').replace(/(?<!\s)\s*\n\s*/g, '\n').trim();

/** Whether the HTML shows one word of thousands of characters, tags inside it or not. */
const hasLongWord = (html: string) => withoutStyles(html).replace(/<[^>]*(>|$)/g, '').split(/[ \t\r\n\f]+/).some(word => word.length > 4000);

export { withoutStyles, withoutTags, textOf, hasLongWord };
