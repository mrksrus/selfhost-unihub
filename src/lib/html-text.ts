// HTML of a message as the words a person reads.

// Marks where a block starts until the lines are made.
const BLOCK_START = '\uE000';

/** The lines of a text with block marks: a block starts a new line only after text on the same line. */
const tidyLines = (text: string) => text.split('\n')
  .flatMap(line => { const parts = line.split(BLOCK_START); return parts.filter((part, index) => part.trim() || index === parts.length - 1); })
  .map(line => line.replace(/^ +/, '')).join('\n')
  .replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

const textsOf = (node: Node) => { const texts: Text[] = [], walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT); while (walker.nextNode()) texts.push(walker.currentNode as Text); return texts; };

// What a browser shows on lines of its own: these end their line with their text, the rest only where text follows.
const LINES = 'p, div, li, tr, h1, h2, h3, h4';
const OTHER_BLOCKS = 'h5, h6, pre, dt, dd, blockquote, center, address, section, article, header, footer';

// Browsers put elements no deeper than about this inside each other, but take ever longer to read them.
const MAX_OPEN_ELEMENTS = 500;
// Never closed, or closed by what follows, so an open one is no depth.
const OFTEN_OPEN = new Set('area base br col embed hr img input link meta param source track wbr p li dt dd td th tr thead tbody tfoot colgroup option'.split(' ')); // i18n-skip: HTML names

/** HTML a browser can read in time: with too many elements inside each other only its words and lines are left. */
export function readableHtml(html: string) {
  const open = new Map<string, number>();
  let depth = 0;
  for (const [, close, tag] of html.matchAll(/<(\/?)([a-z][^\s/>]*)/gi)) {
    const name = tag.toLowerCase(), count = open.get(name) ?? 0;
    if (OFTEN_OPEN.has(name) || (close && !count)) continue;
    open.set(name, count + (close ? -1 : 1));
    depth += close ? -1 : 1;
    // A space or a line for each tag, so what stands around it never becomes a tag.
    if (depth > MAX_OPEN_ELEMENTS) return html.replace(/<(style|script|title)(?=[\s/>])[\s\S]*?(?:<\/\1(?=[\s/>])[^>]*(?:>|$)|$)/gi, ' ')
      .replace(/<\/?([a-z][^\s/>]*)[^>]*(?:>|$)/gi, (_, tag: string) => /^(?:br|p|div|li|tr|h\d|blockquote|table)$/i.test(tag) ? '<br>' : ' ');
  }
  return html;
}

/** Parses mail HTML for its text. Inside a template nothing loads or runs. */
export function parseForText(html: string) {
  const template = document.createElement('template');
  template.innerHTML = readableHtml(html).split(BLOCK_START).join('');
  template.content.querySelectorAll('script, style, noscript, template').forEach(node => node.remove());
  return template.content;
}

/**
 * Puts what separates blocks and table cells on a screen into the text: line ends, block marks (`lineBreaks`) and " | "
 * between the cells of a row, so the numbers of two cells ("3", "240 €") never read as one. Before `<br>` becomes a line end.
 */
export function separateBlocks(content: DocumentFragment) {
  const blocks = `${LINES}, ${OTHER_BLOCKS}`;
  // Between rows and cells the source holds only its own layout.
  content.querySelectorAll('table, thead, tbody, tfoot, tr').forEach(node => node.childNodes.forEach(child => { if (child.nodeType === Node.TEXT_NODE && !child.nodeValue?.trim()) child.nodeValue = ''; }));
  content.querySelectorAll('tr').forEach(row => {
    let next: Element | null = null;
    for (const cell of [...row.children].reverse()) {
      if (!cell.textContent?.trim()) { textsOf(cell).forEach(text => { text.data = ''; }); continue; }
      // A cell that is one paragraph (every cell of a table from Word) stands in its row's line.
      for (let only = cell.firstElementChild; only?.matches('p, div') && only.textContent?.trim() === cell.textContent?.trim(); only = cell.firstElementChild) only.replaceWith(...only.childNodes);
      const inLine = !cell.querySelector(blocks);
      if (inLine) {
        const texts = textsOf(cell);
        texts.forEach(text => { text.data = text.data.replace(/[ \t\r\n]+/g, ' '); });
        texts[0].data = texts[0].data.trimStart();
        texts.at(-1)!.data = texts.at(-1)!.data.trimEnd();
      }
      if (next) cell.append(inLine && !next.querySelector(blocks) ? ' | ' : BLOCK_START);
      next = cell;
    }
  });
  content.querySelectorAll(LINES).forEach(node => { node.prepend(BLOCK_START); node.append('\n'); });
  content.querySelectorAll(OTHER_BLOCKS).forEach(node => { node.prepend(BLOCK_START); node.append(BLOCK_START); });
}

/** Turns the block marks of a text that comes in pieces into line breaks. */
export function lineBreaks() {
  let onLine = false;
  return (text: string) => text.replace(/\uE000|[^\uE000]+/g, piece => {
    if (piece === BLOCK_START) { const start = onLine ? '\n' : ''; onLine = false; return start; }
    const end = piece.lastIndexOf('\n');
    onLine = !!piece.slice(end + 1).trim() || (end === -1 && onLine);
    return piece;
  });
}

/** Text of composed HTML: paragraphs and line breaks become new lines, a quote's lines start with "> ". */
export function htmlToPlainText(html: string) {
  if (!html) return '';
  const content = parseForText(html);
  // A line break in the source is a space on the screen; a quoted message brings many.
  for (const text of textsOf(content)) if (!text.parentElement?.closest('pre')) text.data = text.data.replace(/[ \t\r\n]+/g, ' ');
  // Also "Name<div>Company</div>", as the editor writes a second line.
  separateBlocks(content);
  content.querySelectorAll('br').forEach(node => node.replaceWith('\n'));
  content.querySelectorAll('hr').forEach(node => node.replaceWith('\n--------\n'));
  // The inner quotes first: a quote in a quote is marked twice.
  Array.from(content.querySelectorAll('blockquote')).reverse().forEach(node => {
    node.replaceWith(`\n${tidyLines(node.textContent || '').split('\n').map(line => `> ${line}`).join('\n')}\n`);
  });
  return tidyLines(content.textContent || '');
}

// Some senders put HTML into the text part; text that only names a tag stays as written.
const HOLDS_HTML = /^\s*<(?:!doctype html|!--|(?:html|head|meta|title|style|body|div|p|span|font|table|center|a|b|strong|br|img|h[1-6])[\s/>])/i;

/** The words of a message's text part, also when the sender put HTML into it. */
export const wordsOf = (text: string) => HOLDS_HTML.test(text) ? htmlToPlainText(text) : text;
