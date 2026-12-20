// The ZIP files of "Export my data" (data-export.ts): an ordinary stored ZIP
// of the person's files, then an envelope around it that 7-Zip, Keka, Ark,
// WinRAR and `7z x` open with the password: a plain README.txt and one entry,
// the inner ZIP, encrypted with WinZip AES (AE-2: PBKDF2-HMAC-SHA1 with 1000
// iterations, AES-256 in WinZip's counter mode, HMAC-SHA1 over the
// ciphertext). One entry keeps the names inside hidden. The password is 256
// random bits, so 1000 iterations cost nothing in strength.
//
// Both writers stream and switch to ZIP64 records only where a count, a size
// or an offset passes what ZIP32 can hold; below that their bytes are those of
// the ZIP32 writer of 0.28. Only the central directory is held in memory.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const pbkdf2 = promisify(crypto.pbkdf2);

interface ZipEntry {
  name: string;
  filePath?: string;
  data?: Buffer | string;
  modifiedAt?: Date;
}
// Where ZIP64 starts; smaller values only in tests, which a reader still reads.
interface ZipLimits { value: number; count: number }
type Cancel = (() => unknown) | null;

const ZIP32: ZipLimits = Object.freeze({ value: 0xffffffff, count: 0xffff });
const MAX_NAME_BYTES = 0xffff;
const SALT_LENGTH = 16;
const VERIFIER_LENGTH = 2;
const MAC_LENGTH = 10;
const OVERHEAD = SALT_LENGTH + VERIFIER_LENGTH + MAC_LENGTH;
const AES_METHOD = 99;

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();
function crc32Update(buffer: Buffer, crc = 0 ^ -1) {
  let next = crc;
  for (let i = 0; i < buffer.length; i += 1) next = (next >>> 8) ^ crcTable[(next ^ buffer[i]) & 0xff];
  return next;
}
const crc32 = (buffer: Buffer) => (crc32Update(buffer) ^ -1) >>> 0;

function dosDateTime(date: Date) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/** The ZIP64 extended information field with the given 8-byte values, in the order the format names them. */
function zip64Extra(values: readonly number[]) {
  if (!values.length) return Buffer.alloc(0);
  const extra = Buffer.alloc(4 + values.length * 8);
  extra.writeUInt16LE(0x0001, 0);
  extra.writeUInt16LE(values.length * 8, 2);
  values.forEach((value, index) => extra.writeBigUInt64LE(BigInt(value), 4 + index * 8));
  return extra;
}

/** A file written once, append only, with the write position. */
function output(targetPath: string) {
  const stream = fs.createWriteStream(targetPath, { flags: 'wx', mode: 0o600 });
  let offset = 0;
  let failed: Error | null = null;
  // The write callback rejects; the listener keeps a disk error from ending the process.
  stream.on('error', error => { failed = error; });
  return {
    offset: () => offset,
    write(buffer: Buffer) {
      if (failed) return Promise.reject(failed);
      offset += buffer.length;
      return new Promise<void>((resolve, reject) => stream.write(buffer, error => (error ? reject(error) : resolve())));
    },
    close() {
      if (failed) return Promise.reject(failed);
      return new Promise<void>((resolve, reject) => stream.end((error?: Error | null) => (error ? reject(error) : resolve())));
    },
    destroy() { stream.destroy(); },
  };
}
type Output = ReturnType<typeof output>;

interface CentralEntry { name: Buffer; versionNeeded: number; flags: number; method: number; time: number; date: number; crc: number; compressed: number; size: number; offset: number; extra: Buffer; madeBy: number; attributes: number }

function centralHeader(entry: CentralEntry, limits: ZipLimits) {
  const over = (value: number) => value >= limits.value;
  const extra = Buffer.concat([zip64Extra([
    ...over(entry.size) ? [entry.size] : [], ...over(entry.compressed) ? [entry.compressed] : [], ...over(entry.offset) ? [entry.offset] : []]), entry.extra]);
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(entry.madeBy, 4);
  header.writeUInt16LE(entry.versionNeeded, 6);
  header.writeUInt16LE(entry.flags, 8);
  header.writeUInt16LE(entry.method, 10);
  header.writeUInt16LE(entry.time, 12);
  header.writeUInt16LE(entry.date, 14);
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(over(entry.compressed) ? 0xffffffff : entry.compressed, 20);
  header.writeUInt32LE(over(entry.size) ? 0xffffffff : entry.size, 24);
  header.writeUInt16LE(entry.name.length, 28);
  header.writeUInt16LE(extra.length, 30);
  header.writeUInt32LE(entry.attributes, 38);
  header.writeUInt32LE(over(entry.offset) ? 0xffffffff : entry.offset, 42);
  return Buffer.concat([header, entry.name, extra]);
}

function localHeader(entry: Omit<CentralEntry, 'offset' | 'madeBy' | 'attributes'>, limits: ZipLimits) {
  const zip64 = entry.size >= limits.value || entry.compressed >= limits.value;
  // A local ZIP64 field carries both sizes.
  const extra = Buffer.concat([zip64 ? zip64Extra([entry.size, entry.compressed]) : Buffer.alloc(0), entry.extra]);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(entry.versionNeeded, 4);
  header.writeUInt16LE(entry.flags, 6);
  header.writeUInt16LE(entry.method, 8);
  header.writeUInt16LE(entry.time, 10);
  header.writeUInt16LE(entry.date, 12);
  header.writeUInt32LE(entry.crc, 14);
  header.writeUInt32LE(zip64 ? 0xffffffff : entry.compressed, 18);
  header.writeUInt32LE(zip64 ? 0xffffffff : entry.size, 22);
  header.writeUInt16LE(entry.name.length, 26);
  header.writeUInt16LE(extra.length, 28);
  return Buffer.concat([header, entry.name, extra]);
}

/** The central directory and its end records, ZIP64 ones when a value passes the limits. */
async function writeCentral(out: Output, entries: readonly CentralEntry[], limits: ZipLimits) {
  const centralStart = out.offset();
  for (const entry of entries) await out.write(centralHeader(entry, limits));
  const centralSize = out.offset() - centralStart;
  const count = entries.length;
  const zip64 = count >= limits.count || centralStart >= limits.value || centralSize >= limits.value;
  if (zip64) {
    const record = Buffer.alloc(56);
    record.writeUInt32LE(0x06064b50, 0);
    record.writeBigUInt64LE(44n, 4);
    record.writeUInt16LE(45, 12);
    record.writeUInt16LE(45, 14);
    record.writeBigUInt64LE(BigInt(count), 24);
    record.writeBigUInt64LE(BigInt(count), 32);
    record.writeBigUInt64LE(BigInt(centralSize), 40);
    record.writeBigUInt64LE(BigInt(centralStart), 48);
    const recordOffset = out.offset();
    await out.write(record);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    locator.writeBigUInt64LE(BigInt(recordOffset), 8);
    locator.writeUInt32LE(1, 16);
    await out.write(locator);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count >= limits.count ? 0xffff : count, 8);
  end.writeUInt16LE(count >= limits.count ? 0xffff : count, 10);
  end.writeUInt32LE(centralSize >= limits.value ? 0xffffffff : centralSize, 12);
  end.writeUInt32LE(centralStart >= limits.value ? 0xffffffff : centralStart, 16);
  await out.write(end);
}

/** Size, CRC-32 and SHA-256 of a file, read once. */
async function inspect(filePath: string, checkCancelled: Cancel) {
  const hash = crypto.createHash('sha256');
  let size = 0;
  let crc = 0 ^ -1;
  for await (const chunk of fs.createReadStream(filePath)) {
    if (checkCancelled) await checkCancelled();
    size += (chunk as Buffer).length;
    hash.update(chunk as Buffer);
    crc = crc32Update(chunk as Buffer, crc);
  }
  return { size, crc: (crc ^ -1) >>> 0, sha256: hash.digest('hex') };
}

/**
 * Writes a stored ZIP of `entries` to targetPath (created anew, mode 0600).
 * A file entry is read twice, for its CRC and then into the archive, and
 * refused when it changed in between. Nothing is left at targetPath on failure.
 * Returns the number of entries written.
 */
async function writeZip(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>, targetPath: string, {
  checkCancelled = null, onEntry = null, limits = ZIP32,
}: { checkCancelled?: Cancel; onEntry?: ((count: number) => unknown) | null; limits?: ZipLimits } = {}) {
  await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
  const out = output(targetPath);
  const central: CentralEntry[] = [];
  try {
    for await (const entry of entries) {
      if (checkCancelled) await checkCancelled();
      const name = Buffer.from(entry.name, 'utf8');
      if (name.length > MAX_NAME_BYTES) throw new Error(`An entry name is too long: ${entry.name.slice(0, 80)}`);
      let data: Buffer | null = null;
      let source: { size: number; crc: number; sha256: string; modifiedAt: Date } | null = null;
      if (entry.filePath) {
        const stat = await fs.promises.stat(entry.filePath);
        if (!stat.isFile()) throw new Error(`Not a regular file: ${entry.name}`);
        source = { ...await inspect(entry.filePath, checkCancelled), modifiedAt: stat.mtime };
      } else {
        data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data ?? ''), 'utf8');
      }
      const size = source ? source.size : data!.length;
      const { time, date } = dosDateTime(source ? source.modifiedAt : entry.modifiedAt || new Date());
      const versionNeeded = size >= limits.value || out.offset() >= limits.value ? 45 : 20;
      const record = { name, versionNeeded, flags: 0x0800, method: 0, time, date, crc: source ? source.crc : crc32(data!), compressed: size, size, extra: Buffer.alloc(0) };
      central.push({ ...record, offset: out.offset(), madeBy: versionNeeded, attributes: 0 });
      await out.write(localHeader(record, limits));
      if (data) {
        await out.write(data);
      } else {
        const hash = crypto.createHash('sha256');
        let read = 0;
        for await (const chunk of fs.createReadStream(entry.filePath!)) {
          if (checkCancelled) await checkCancelled();
          read += (chunk as Buffer).length;
          if (read > size) break;
          hash.update(chunk as Buffer);
          await out.write(chunk as Buffer);
        }
        if (read !== size || hash.digest('hex') !== source!.sha256) throw new Error(`A file changed while it was exported: ${entry.name}. Please try again.`);
      }
      if (onEntry) await onEntry(central.length);
    }
    await writeCentral(out, central, limits);
    await out.close();
    return central.length;
  } catch (error) {
    out.destroy();
    await fs.promises.rm(targetPath, { force: true }).catch(() => {});
    throw error;
  }
}

/** The AES, HMAC and verifier keys of an AE-2 entry (WinZip AES, 256 bits). */
async function deriveKeys(password: string, salt: Buffer) {
  const keys = await pbkdf2(Buffer.from(password, 'utf8'), salt, 1000, 32 + 32 + VERIFIER_LENGTH, 'sha1');
  return { aes: keys.subarray(0, 32), mac: keys.subarray(32, 64), verifier: keys.subarray(64) };
}

/**
 * WinZip's AES counter mode: a 128-bit little-endian counter, starting at 1
 * for the first block, encrypted with AES-ECB and XORed with the data. Node's
 * aes-256-ctr counts big-endian, so the counter blocks are made here.
 */
function counterMode(key: Buffer) {
  const ecb = crypto.createCipheriv('aes-256-ecb', key, null);
  ecb.setAutoPadding(false);
  let counter = 0;
  let rest = Buffer.alloc(0);
  return (data: Buffer) => {
    const out = Buffer.allocUnsafe(data.length);
    const fromRest = Math.min(rest.length, data.length);
    for (let i = 0; i < fromRest; i += 1) out[i] = data[i] ^ rest[i];
    rest = rest.subarray(fromRest);
    const remaining = data.length - fromRest;
    if (remaining > 0) {
      const blocks = Math.ceil(remaining / 16);
      const counters = Buffer.alloc(blocks * 16);
      for (let block = 0; block < blocks; block += 1) {
        counter += 1;
        counters.writeUInt32LE(counter % 0x100000000, block * 16);
        counters.writeUInt32LE(Math.floor(counter / 0x100000000), block * 16 + 4);
      }
      const stream = ecb.update(counters);
      for (let i = 0; i < remaining; i += 1) out[fromRest + i] = data[fromRest + i] ^ stream[i];
      rest = stream.subarray(remaining);
    }
    return out;
  };
}

/** The AE-2 extra field: vendor version 2, vendor "AE", AES-256, stored data. */
function aesExtraField() {
  const extra = Buffer.alloc(11);
  extra.writeUInt16LE(0x9901, 0);
  extra.writeUInt16LE(7, 2);
  extra.writeUInt16LE(2, 4);
  extra.write('AE', 6, 'ascii');
  extra.writeUInt8(3, 8);
  extra.writeUInt16LE(0, 9);
  return extra;
}

/**
 * Writes the envelope of the ZIP at innerPath to outPath (created anew, mode
 * 0600): `readme` as README.txt, the inner ZIP encrypted as `innerName`.
 * Streaming; nothing is left at outPath on failure.
 */
async function writeEnvelope(innerPath: string, outPath: string, { password, innerName, readme, onProgress = null, checkCancelled = null, limits = ZIP32 }: {
  password: string; innerName: string; readme: string; onProgress?: ((processed: number, total: number) => unknown) | null; checkCancelled?: Cancel; limits?: ZipLimits;
}) {
  const { size } = await fs.promises.stat(innerPath);
  const now = dosDateTime(new Date());
  const readmeBytes = Buffer.from(readme.replace(/\r?\n/g, '\r\n'), 'utf8');
  const salt = crypto.randomBytes(SALT_LENGTH);
  const keys = await deriveKeys(password, salt);
  const encrypt = counterMode(keys.aes);
  const mac = crypto.createHmac('sha1', keys.mac);
  const out = output(outPath);
  // Regular file, rw-------, made on Unix.
  const fileEntry = { madeBy: (3 << 8) | 63, attributes: (0o100600 << 16) >>> 0 };
  try {
    const entries: CentralEntry[] = [];
    const readmeEntry = { name: Buffer.from('README.txt'), extra: Buffer.alloc(0), flags: 0x0800, method: 0, versionNeeded: 20,
      crc: crc32(readmeBytes), compressed: readmeBytes.length, size: readmeBytes.length, time: now.time, date: now.date };
    entries.push({ ...readmeEntry, ...fileEntry, offset: out.offset() });
    await out.write(localHeader(readmeEntry, limits));
    await out.write(readmeBytes);
    // AE-2 stores no CRC: the HMAC protects the data.
    const innerEntry = { name: Buffer.from(innerName, 'utf8'), extra: aesExtraField(), flags: 0x0801, method: AES_METHOD, versionNeeded: 51,
      crc: 0, compressed: size + OVERHEAD, size, time: now.time, date: now.date };
    entries.push({ ...innerEntry, ...fileEntry, offset: out.offset() });
    await out.write(localHeader(innerEntry, limits));
    await out.write(salt);
    await out.write(Buffer.from(keys.verifier));
    let processed = 0;
    for await (const chunk of fs.createReadStream(innerPath)) {
      if (checkCancelled) await checkCancelled();
      const ciphertext = encrypt(chunk as Buffer);
      mac.update(ciphertext);
      await out.write(ciphertext);
      processed += (chunk as Buffer).length;
      if (onProgress) await onProgress(processed, size);
    }
    if (processed !== size) throw new Error('The export changed while it was encrypted.');
    await out.write(mac.digest().subarray(0, MAC_LENGTH));
    await writeCentral(out, entries, limits);
    await out.close();
  } catch (error) {
    out.destroy();
    await fs.promises.rm(outPath, { force: true }).catch(() => {});
    throw error;
  }
}

export { writeZip, writeEnvelope, ZIP32 };
export type { ZipEntry, ZipLimits };
