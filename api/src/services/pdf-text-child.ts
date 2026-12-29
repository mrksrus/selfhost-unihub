// A process of its own, started by pdf-text.ts: reads the PDF on stdin and
// writes its text as one JSON answer. The file is a stranger's: nothing here
// can write, reach the network, start a process or read anything but pdf.js.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

type PdfText = { text: string; truncated: boolean } | { problem: 'locked' | 'broken' | 'pages' };

async function read(root: string, maxPages: number, maxChars: number): Promise<PdfText> {
  const pdfjs = require(path.join(root, 'legacy/build/pdf.min.mjs')) as typeof import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(root, 'legacy/build/pdf.worker.min.mjs')).href;
  try {
    const document = await pdfjs.getDocument({
      data: new Uint8Array(fs.readFileSync(0)), verbosity: 0, useWasm: false, useSystemFonts: false, disableFontFace: true,
      cMapUrl: `${path.join(root, 'cmaps')}/`, cMapPacked: true,
    }).promise;
    if (document.numPages > maxPages) return { problem: 'pages' };
    // Reading the annotations of a long document full of links takes seconds: only where there is a form.
    const form = await document.getFieldObjects();
    let text = '';
    for (let number = 1; number <= document.numPages && text.length <= maxChars; number++) {
      const page = await document.getPage(number);
      for (const item of (await page.getTextContent()).items) if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '');
      // What a person filled into a form is not part of the page's text; buttons of one choice repeat its value.
      const filled = (form ? await page.getAnnotations() : []).flatMap(({ alternativeText, fieldName, fieldValue, options }) =>
        [fieldValue].flat().filter(value => typeof value === 'string' && value.trim())
          // A choice list stores a code; the person sees the words beside it.
          .map(value => `${alternativeText || fieldName}: ${options?.find((option: { exportValue: unknown }) => option.exportValue === value)?.displayValue ?? value}`));
      if (filled.length) text += `\n${[...new Set(filled)].join('\n')}`;
      text += '\n\n';
      page.cleanup();
    }
    text = text.trim();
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
