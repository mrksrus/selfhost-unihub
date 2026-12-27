// Turning mail HTML into text. Anyone can send it, in any shape and up to
// 50 MB, so each pattern passes over a stretch of text once: one that starts
// again at every "<" would hold up the server for minutes.

/** Style and script elements out; an unfinished one hides the rest, as in a browser. */
const withoutStyles = (html: string) => html.replace(/<(style|script)(?=[\s/>])[\s\S]*?(?:<\/\1(?=[\s/>])[^>]*(?:>|$)|$)/gi, ' ');

/** Every tag becomes a space; a "<" that no ">" follows is text. */
const withoutTags = (html: string) => html.replace(/<[^>]+(>|$)/g, (text, end: string) => (end ? ' ' : text));

export { withoutStyles, withoutTags };
