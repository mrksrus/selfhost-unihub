// A process of its own, started by pdf-text.ts: reads the PDF on stdin and
// writes its text as one JSON answer. The file is a stranger's: nothing here
// can write, reach the network, start a process or read anything but pdf.js.
import type { PDFPageProxy } from 'pdfjs-dist';

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

type PdfText = { text: string; truncated: boolean } | { problem: 'locked' | 'broken' | 'pages' | 'limits' };

// Sticky notes and text typed onto a page (AnnotationType TEXT and FREETEXT of pdf.js).
const NOTES = new Set([1, 3]);

// Memory that ran out inside pdf.js, whose errors name the original one in `details`: the end of the file, not of one page.
const outOfMemory = (error: unknown) => /RangeError/.test(String((error as { details?: string }).details ?? error));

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
    const pages = Array.from({ length: document.numPages }, (_, index) => index);
    // `written`: printed or filled in somewhere. An unticked box alone is no text.
    let text = '', written = false, damaged = false;
    for (let number = 1; number <= document.numPages && text.length <= maxChars; number++) {
      let page: PDFPageProxy | undefined;
      try {
        page = await document.getPage(number);
        const printed = (await page.getTextContent()).items.map(item => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join('');
        text += printed;
        written ||= !!printed.trim();
        // What a person filled into a form or typed onto the page is not part of the page's text; buttons of one choice repeat its value.
        const annotations = form ? await page.getAnnotations()
          : await document.getAnnotationsByType(NOTES, new Set(pages.filter(index => index !== number - 1))) as Awaited<ReturnType<PDFPageProxy['getAnnotations']>>;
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
        page.cleanup();
      } catch (error) {
        if (outOfMemory(error)) throw error;
        damaged = true;
        // pdf.js ends the list of pages at one that is not there.
        text += `[Page ${number} could not be read${page || number < document.numPages ? '' : ', nor any page after it'}.]`;
      }
      text += '\n\n';
    }
    if (damaged && !written) return { problem: 'broken' };
    text = written ? text.trim() : '';
    return { text: text.slice(0, maxChars).replace(/[\uD800-\uDBFF]$/, ''), truncated: text.length > maxChars };
  } catch (error) {
    return { problem: (error as Error).name === 'PasswordException' ? 'locked' : outOfMemory(error) ? 'limits' : 'broken' };
  }
}

// The answer is all that may stand on stdout.
// eslint-disable-next-line no-console
console.log = () => {};
const [root, maxPages, maxChars] = process.argv.slice(2);
void read(root, Number(maxPages), Number(maxChars)).then(answer => { process.stdout.write(JSON.stringify(answer)); });

export type { PdfText };
