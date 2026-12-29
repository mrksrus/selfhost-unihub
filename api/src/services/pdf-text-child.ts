// A process of its own, started by pdf-text.ts: reads the PDF on stdin and
// writes its text as one JSON answer. The file is a stranger's: nothing here
// can write, reach the network, start a process or read anything but pdf.js.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

type PdfText = { text: string; truncated: boolean } | { problem: 'locked' | 'broken' | 'pages' };

// Sticky notes and text typed onto a page (AnnotationType TEXT and FREETEXT of pdf.js).
const NOTES = new Set([1, 3]);

async function read(root: string, maxPages: number, maxChars: number): Promise<PdfText> {
  const pdfjs = require(path.join(root, 'legacy/build/pdf.min.mjs')) as typeof import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(root, 'legacy/build/pdf.worker.min.mjs')).href;
  try {
    const document = await pdfjs.getDocument({
      data: new Uint8Array(fs.readFileSync(0)), verbosity: 0, useWasm: false, useSystemFonts: false, disableFontFace: true,
      cMapUrl: `${path.join(root, 'cmaps')}/`, cMapPacked: true,
    }).promise;
    if (document.numPages > maxPages) return { problem: 'pages' };
    // Reading every annotation of a long document full of links takes seconds: only where there is a form, else the notes alone.
    const form = await document.getFieldObjects();
    const otherPages = new Set(Array.from({ length: document.numPages }, (_, index) => index));
    // `written`: printed or filled in somewhere. An unticked box alone is no text.
    let text = '', written = false;
    for (let number = 1; number <= document.numPages && text.length <= maxChars; number++) {
      const page = await document.getPage(number);
      const printed = (await page.getTextContent()).items.map(item => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join('');
      text += printed;
      written ||= !!printed.trim();
      // What a person filled into a form or typed onto the page is not part of the page's text; buttons of one choice repeat its value.
      otherPages.delete(number - 1);
      const annotations = form ? await page.getAnnotations() : await document.getAnnotationsByType(NOTES, otherPages) as Awaited<ReturnType<typeof page.getAnnotations>>;
      otherPages.add(number - 1);
      const added = new Set<string>();
      for (const { alternativeText, annotationType, checkBox, contentsObj, fieldName, fieldValue, options, radioButton } of annotations) {
        for (const value of [NOTES.has(annotationType) ? contentsObj?.str : fieldValue].flat()) {
          if (typeof value !== 'string' || !value.trim()) continue;
          written ||= !((checkBox || radioButton) && value === 'Off');
          // A choice list stores a code; the person sees the words beside it.
          added.add(`${NOTES.has(annotationType) ? 'Comment' : alternativeText || fieldName}: ${options?.find((option: { exportValue: unknown }) => option.exportValue === value)?.displayValue ?? value}`);
        }
      }
      if (added.size) text += `\n${[...added].join('\n')}`;
      text += '\n\n';
      page.cleanup();
    }
    text = written ? text.trim() : '';
    return { text: text.slice(0, maxChars).replace(/[\uD800-\uDBFF]$/, ''), truncated: text.length > maxChars };
  } catch (error) {
    return { problem: (error as Error).name === 'PasswordException' ? 'locked' : 'broken' };
  }
}

// The answer is all that may stand on stdout.
// eslint-disable-next-line no-console
console.log = () => {};
const [root, maxPages, maxChars] = process.argv.slice(2);
void read(root, Number(maxPages), Number(maxChars)).then(answer => { process.stdout.write(JSON.stringify(answer)); });

export type { PdfText };
