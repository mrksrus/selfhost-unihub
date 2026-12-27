// Help's pictures as the build sees them: public/help-pictures/<lang>/<name>.<mode>-<look>.webp.
// For each language and name the size in file pixels and the looks that have a file, so the
// page can reserve a picture's place and choose its file without asking the server
// (docs/HELP.md). vite.config.ts and vitest.config.ts hand it to the page as __HELP_PICTURES__.
import fs from 'node:fs';
import path from 'node:path';

export type HelpPictures = Record<string, Record<string, { w: number; h: number; looks: string[] }>>;

// The canvas size from a WebP file's first chunk.
function webpSize(file: string): [number, number] {
  const head = Buffer.alloc(30);
  const handle = fs.openSync(file, 'r');
  try { fs.readSync(handle, head, 0, 30, 0); } finally { fs.closeSync(handle); }
  const kind = head.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [1 + head.readUIntLE(24, 3), 1 + head.readUIntLE(27, 3)];
  if (kind === 'VP8 ') return [head.readUInt16LE(26) & 0x3fff, head.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') { const bits = head.readUInt32LE(21); return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)]; }
  throw new Error(`${file} is not a WebP picture`);
}

export function helpPictures(root = path.resolve(import.meta.dirname, '../public/help-pictures')): HelpPictures {
  const out: HelpPictures = {};
  for (const lang of fs.existsSync(root) ? fs.readdirSync(root).sort() : []) {
    for (const file of fs.readdirSync(path.join(root, lang)).sort()) {
      const [, name, look] = /^(.+)\.((?:light|dark)-[a-z-]+)\.webp$/.exec(file) ?? [];
      if (!name) throw new Error(`Help picture ${lang}/${file} is not named <name>.<mode>-<look>.webp`);
      const [w, h] = webpSize(path.join(root, lang, file));
      ((out[lang] ??= {})[name] ??= { w, h, looks: [] }).looks.push(look);
    }
  }
  return out;
}
