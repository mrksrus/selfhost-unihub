const zlib = require('node:zlib') as typeof import('node:zlib');

// A small PDF made here: each page shows its lines as text. `unpacked` is
// instead one page whose compressed content unpacks to these bytes; `locked`
// says it is encrypted with a password; `annotations` are the entries of the first page's annotations, those with /FT being the form's fields.
function syntheticPdf(pages: readonly (readonly string[])[], { unpacked, locked = false, annotations = [] }: { unpacked?: Buffer; locked?: boolean; annotations?: readonly string[] } = {}): Buffer {
  const contents = unpacked ? [unpacked] : pages.map(lines => Buffer.from(`BT /F1 12 Tf 50 750 Td 14 TL ${lines.map(line => `(${line}) Tj T*`).join(' ')} ET`));
  const refs = annotations.map((_, i) => `${4 + contents.length * 2 + i} 0 R`), fields = refs.filter((_, i) => annotations[i].includes('/FT'));
  const objects: (string | Buffer)[] = [`<< /Type /Catalog /Pages 2 0 R${fields.length ? ` /AcroForm << /Fields [${fields.join(' ')}] >>` : ''} >>`,
    `<< /Type /Pages /Count ${contents.length} /Kids [${contents.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  for (const content of contents) {
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >>${refs.length && content === contents[0] ? ` /Annots [${refs.join(' ')}]` : ''} /Contents ${objects.length + 2} 0 R >>`);
    const packed = zlib.deflateSync(content);
    objects.push(Buffer.concat([Buffer.from(`<< /Length ${packed.length} /Filter /FlateDecode >>\nstream\n`), packed, Buffer.from('\nendstream')]));
  }
  objects.push(...annotations.map(entries => `<< /Type /Annot /Rect [100 700 300 720] ${entries} >>`));
  if (locked) objects.push(`<< /Filter /Standard /V 1 /R 2 /P -4 /O <${'5a'.repeat(32)}> /U <${'a5'.repeat(32)}> >>`);
  const parts = [Buffer.from('%PDF-1.4\n')], offsets: number[] = [];
  let length = parts[0].length;
  const add = (part: string | Buffer) => { const bytes = Buffer.from(part as string); parts.push(bytes); length += bytes.length; };
  objects.forEach((object, i) => { offsets.push(length); add(`${i + 1} 0 obj\n`); add(object); add('\nendobj\n'); });
  const start = length;
  add(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`);
  add(`trailer << /Size ${objects.length + 1} /Root 1 0 R${locked ? ` /Encrypt ${objects.length} 0 R /ID [<00> <00>]` : ''} >>\nstartxref\n${start}\n%%EOF`);
  return Buffer.concat(parts);
}

export type SyntheticPdfHelpers = { syntheticPdf: typeof syntheticPdf };
module.exports = { syntheticPdf };
