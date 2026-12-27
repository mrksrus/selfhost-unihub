// HTML of a message as the words a person reads.

// Marks where a block starts until the lines are made.
const BLOCK_START = '\uE000';

/** The lines of a text with block marks: a block starts a new line only after text on the same line. */
const tidyLines = (text: string) => text.split('\n')
  .flatMap(line => { const parts = line.split(BLOCK_START); return parts.filter((part, index) => part.trim() || index === parts.length - 1); })
  .map(line => line.replace(/^ +/, '')).join('\n')
  .replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

/** Text of composed HTML: paragraphs and line breaks become new lines, a quote's lines start with "> ". */
export function htmlToPlainText(html: string) {
  if (!html) return '';
  const template = document.createElement('template');
  template.innerHTML = html.split(BLOCK_START).join('');
  const content = template.content;
  content.querySelectorAll('script, style, noscript, template').forEach(node => node.remove());
  // A line break in the source is a space on the screen; a quoted message brings many.
  const texts = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    if (!text.parentElement?.closest('pre')) text.data = text.data.replace(/[ \t\r\n]+/g, ' ');
  }
  content.querySelectorAll('br').forEach(node => node.replaceWith('\n'));
  content.querySelectorAll('hr').forEach(node => node.replaceWith('\n--------\n'));
  content.querySelectorAll('td, th').forEach(node => node.append(' '));
  // A block ends its line, and starts a new one after text on the same line
  // ("Name<div>Company</div>", as the editor writes a second line).
  content.querySelectorAll('p, div, li, tr, h1, h2, h3, h4').forEach(node => { node.prepend(BLOCK_START); node.append('\n'); });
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
