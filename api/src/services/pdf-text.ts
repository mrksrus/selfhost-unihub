import type { PdfText } from './pdf-text-child';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// The text of a PDF a stranger sent, read by a short-lived process
// (pdf-text-child.ts) with an empty environment under Node's permission
// model: no network, no writing, no other process, and of all files only its
// own code. It gets the PDF as its open stdin.
const TIMEOUT_MS = 30_000;
const HEAP_MB = 256;
// A small compressed page can unpack to gigabytes outside the JavaScript heap, so the kernel holds the
// limit on all of the process's memory. About 600 MB of it is address space V8 only reserves for code.
const DATA_KB = 850_000;
const MAX_ANSWER_BYTES = 16 * 1024 * 1024;

async function pdfText(file: string, { maxPages, maxChars, timeoutMs = TIMEOUT_MS }: { maxPages: number; maxChars: number; timeoutMs?: number }): Promise<PdfText | { problem: 'limits' }> {
  const child = path.join(__dirname, 'pdf-text-child.js');
  const pdfjs = path.dirname(require.resolve('pdfjs-dist/package.json'));
  const input = await fs.promises.open(file, 'r');
  try {
    const answer = await new Promise<string | null>((resolve, reject) => {
      const running = spawn('/bin/sh', ['-c', 'ulimit -c 0 && ulimit -d "$0" && exec "$@"', String(DATA_KB), process.execPath,
        '--permission', `--allow-fs-read=${child}`, `--allow-fs-read=${pdfjs}/*`, `--max-old-space-size=${HEAP_MB}`, child, pdfjs, String(maxPages), String(maxChars)],
      { stdio: [input.fd, 'pipe', 'ignore'], env: {}, cwd: '/', timeout: timeoutMs, killSignal: 'SIGKILL' });
      const chunks: Buffer[] = [];
      let bytes = 0;
      running.stdout!.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > MAX_ANSWER_BYTES) running.kill('SIGKILL'); else chunks.push(chunk);
      });
      running.on('error', reject);
      // Killed, or ended by one of its limits: no whole answer.
      running.on('close', code => resolve(code === 0 && bytes ? Buffer.concat(chunks).toString('utf8') : null));
    });
    return answer === null ? { problem: 'limits' } : JSON.parse(answer) as PdfText;
  } finally { await input.close(); }
}

export { pdfText };
