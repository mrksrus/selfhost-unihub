import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { recordActivity } from './activity';
import type { SqlExecutor, StoredFlag } from '../types';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { db } from '../state';
import { inspectRecordingAudio } from './recording-audio';
import { createAudioConversionQueue } from './audio-conversion-queue';
import { MAX_CONVERTED_BYTES, runAudioConversion } from './audio-transcode';
import { escapeLike } from './sql';
import { withTransaction } from './transactions';
import { putInBin, parsePayload, parseRefs, lockBinOwner } from './bin';
import { withNamedLock, stillHeld } from './named-locks';
import type { Lease } from './named-locks';
import type { BinKind, BinRow } from './bin';
import type { BinRestored } from '../contracts/bin';
import { ApiError } from '../http/errors';
import { fileRemovalGate } from './file-removal-gate';
import { msg } from '../i18n';

interface RecordingRow extends RowDataPacket {
  id: string;
  user_id: string;
  storage_path: string;
  content_type: string;
  title: string;
  description: string | null;
  original_filename: string;
  size_bytes: number | string;
  duration_seconds: number | string | null;
  source: string;
  category: string;
  recorded_at: Date | string | null;
  created_at: Date | string | null;
  updated_at: Date | string | null;
  metadata: unknown;
  tags: unknown;
}
interface UploadRow extends RecordingRow {
  temp_path: string;
  expires_at: Date | string;
  bytes_received: number | string;
  total_bytes: number | string;
  is_expired: StoredFlag;
}
type UploadInput = Record<string, unknown>;

const RECORDINGS_ROOT = process.env.RECORDINGS_ROOT || '/app/uploads/recordings';
const MAX_RECORDING_BYTES = 500 * 1024 * 1024;
const MAX_CHUNK_BYTES = 768 * 1024;
const UPLOAD_TTL_HOURS = 24;
const RECORDING_CATEGORIES = new Set(['none', 'music', 'journal', 'memory', 'reminder']);
const mp3ConversionJobs = new Map<string, Promise<unknown>>();
// Chunk, complete and abort for one upload run one at a time in this process.
// The page and the service worker can both retry the same upload.
const uploadLocks = new Map<string, Promise<unknown>>();
const UPLOAD_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const mp3ConversionQueue = createAudioConversionQueue();

function sanitizeFilename(value: unknown, fallback = 'recording') {
  const cleaned = String(value || fallback)
    .replace(/[/\\]/g, '_')
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  return cleaned || fallback;
}

function normalizeTitle(value: unknown, fallback = 'Untitled recording') {
  return String(value || fallback).trim().replace(/\s+/g, ' ').slice(0, 255) || fallback;
}

function normalizeDescription(value: unknown) {
  const normalized = String(value || '').trim();
  return normalized ? normalized.slice(0, 5000) : null;
}

function normalizeContentType(value: unknown) {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized || !normalized.startsWith('audio/')) return 'audio/webm';
  return normalized.slice(0, 128);
}

function normalizeSource(value: unknown) {
  const normalized = String(value || '').trim().toLowerCase();
  return normalized === 'recorded' ? 'recorded' : 'imported';
}

function normalizeCategory(value: unknown) {
  const normalized = String(value || '').trim().toLowerCase();
  return RECORDING_CATEGORIES.has(normalized) ? normalized : 'none';
}

function normalizeRecordedAt(value: unknown, fallback: Date | string = new Date()) {
  if (value === null || value === undefined || value === '') {
    return fallback instanceof Date ? fallback : new Date(fallback);
  }
  const date = value instanceof Date ? value : new Date(value as string | number);
  if (Number.isNaN(date.getTime())) {
    return fallback instanceof Date ? fallback : new Date(fallback);
  }
  return date;
}

const MAX_CHORDS_LENGTH = 10000;

function metadataChords(value: unknown) {
  let source = value;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      source = {};
    }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  if (!Object.prototype.hasOwnProperty.call(source, 'chords')) return null;
  return String((source as Record<string, unknown>).chords || '').trim();
}

function normalizeMetadata(value: unknown) {
  const metadata: { chords?: string } = {};
  const chords = metadataChords(value)?.slice(0, MAX_CHORDS_LENGTH);
  if (chords) metadata.chords = chords;
  return metadata;
}

/**
 * An edit refuses a chord sheet over the limit instead of saving it cut short.
 * An upload start still caps it: the page refuses longer chords before it
 * queues a recording, and one already queued on a device must not fail (and
 * keep its audio off the server) over its chords.
 */
function chordsTooLong(value: unknown) {
  const length = metadataChords(value)?.length ?? 0;
  if (length <= MAX_CHORDS_LENGTH) return null;
  return {
    error: msg`Chords can be up to ${MAX_CHORDS_LENGTH.toLocaleString('en')} characters long; these have ${length.toLocaleString('en')}. Shorten them and save again.`,
    status: 400,
    code: 'CHORDS_TOO_LONG',
  };
}

function serializeMetadata(value: unknown) {
  const metadata = normalizeMetadata(value);
  return Object.keys(metadata).length > 0 ? JSON.stringify(metadata) : null;
}

function normalizeTags(tags: unknown) {
  const source = Array.isArray(tags)
    ? tags
    : String(tags || '')
      .split(',')
      .map(item => item.trim())
      .filter(Boolean);
  const seen = new Set();
  const normalized = [];
  for (const tag of source) {
    const name = String(tag || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    normalized.push(name);
  }
  return normalized.slice(0, 20);
}

function parseTagsJson(value: unknown) {
  if (!value) return [];
  if (Array.isArray(value)) return normalizeTags(value);
  try {
    return normalizeTags(JSON.parse(value as string));
  } catch {
    return [];
  }
}

function parseMetadataJson(value: unknown) {
  return normalizeMetadata(value);
}

function isMp3Audio(contentType: unknown, filename = '') {
  const normalizedType = String(contentType || '').toLowerCase();
  return normalizedType.includes('mpeg')
    || normalizedType.includes('mp3')
    || path.extname(String(filename || '')).toLowerCase() === '.mp3';
}

function replaceFilenameExtension(filename: unknown, extension: string) {
  const safeFilename = sanitizeFilename(filename || 'recording', 'recording');
  const parsed = path.parse(safeFilename);
  return `${parsed.name || 'recording'}${extension}`;
}

/** The name a download carries: the recording's own name, with the ending of the file that is sent. */
function recordingDownloadName(recording: { title?: string | null; original_filename?: string | null }, extension = path.extname(recording.original_filename || '')) {
  const name = String(recording.title || '').replace(/[\\/:*?"<>|]/g, '_').trim() || path.parse(recording.original_filename || '').name || 'recording';
  return `${name}${extension}`;
}

function isPathUnderRoot(filePath: string | null | undefined, rootPath = RECORDINGS_ROOT) {
  const resolvedRoot = path.resolve(rootPath);
  const resolvedPath = path.resolve(filePath || '');
  return resolvedPath === resolvedRoot || resolvedPath.startsWith(`${resolvedRoot}${path.sep}`);
}

function getConvertedMp3Path(storagePath: string | null | undefined) {
  const resolvedPath = path.resolve(storagePath || '');
  if (!isPathUnderRoot(resolvedPath)) {
    throw new Error('Invalid recording path');
  }
  const parsed = path.parse(resolvedPath);
  return path.join(parsed.dir, `${parsed.name}.converted-v2.mp3`);
}

function getLegacyConvertedMp3Path(storagePath: string | null | undefined) {
  const resolvedPath = path.resolve(storagePath || '');
  if (!isPathUnderRoot(resolvedPath)) {
    throw new Error('Invalid recording path');
  }
  const parsed = path.parse(resolvedPath);
  return path.join(parsed.dir, `${parsed.name}.converted.mp3`);
}

function normalizeSha256(value: unknown) {
  const normalized = String(value || '').trim().toLowerCase();
  return /^[a-f0-9]{64}$/.test(normalized) ? normalized : null;
}

async function calculateFileSha256(filePath: string | null | undefined) {
  const resolvedPath = path.resolve(filePath || '');
  if (!isPathUnderRoot(resolvedPath)) {
    throw new Error('Invalid recording path');
  }

  return new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(resolvedPath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function transcodeAudioToMp3(inputPath: string, outputPath: string) {
  const resolvedInput = path.resolve(inputPath || '');
  const resolvedOutput = path.resolve(outputPath || '');
  if (!isPathUnderRoot(resolvedInput) || !isPathUnderRoot(resolvedOutput)) {
    throw new Error('Invalid recording path');
  }

  await fs.promises.mkdir(path.dirname(resolvedOutput), { recursive: true });
  const temporaryOutput = `${resolvedOutput}.${crypto.randomUUID()}.tmp.mp3`;

  try {
    const { demuxer } = await inspectRecordingAudio(resolvedInput);
    await runAudioConversion(resolvedInput, temporaryOutput, demuxer);

    const stat = await fs.promises.stat(temporaryOutput);
    if (stat.size <= 0) throw new Error('MP3 conversion produced an empty file');
    if (stat.size >= MAX_CONVERTED_BYTES) throw new Error('MP3 export exceeds the conversion size limit. Download the original recording instead.');
    await fs.promises.rename(temporaryOutput, resolvedOutput);
  } catch (error) {
    await fs.promises.rm(temporaryOutput, { force: true }).catch(() => {});
    throw error;
  }
}

async function ensureRecordingMp3(recording: RecordingRow) {
  if (!recording?.storage_path || !isPathUnderRoot(recording.storage_path)) {
    throw new Error('Invalid recording path');
  }

  const sourcePath = path.resolve(recording.storage_path);
  const sourceStat = await fs.promises.stat(sourcePath);
  if (isMp3Audio(recording.content_type, sourcePath)) {
    return { path: sourcePath, size: sourceStat.size };
  }

  const convertedPath = getConvertedMp3Path(sourcePath);
  const existing = await fs.promises.stat(convertedPath).catch(() => null);
  if (existing?.isFile() && existing.size > 0 && existing.mtimeMs >= sourceStat.mtimeMs) {
    return { path: convertedPath, size: existing.size };
  }

  let conversion = mp3ConversionJobs.get(convertedPath);
  if (!conversion) {
    conversion = mp3ConversionQueue.enqueue(String(recording.user_id), () => transcodeAudioToMp3(sourcePath, convertedPath))
      .finally(() => mp3ConversionJobs.delete(convertedPath));
    mp3ConversionJobs.set(convertedPath, conversion);
  }
  await conversion;
  const stat = await fs.promises.stat(convertedPath);
  await fs.promises.rm(getLegacyConvertedMp3Path(sourcePath), { force: true }).catch(() => {});
  return { path: convertedPath, size: stat.size };
}

async function deleteRecordingFiles(storagePath: string | null | undefined) {
  if (!storagePath || !isPathUnderRoot(storagePath)) return;
  const sourcePath = path.resolve(storagePath);
  const paths = [sourcePath];
  if (path.extname(sourcePath).toLowerCase() !== '.mp3') {
    const convertedPath = getConvertedMp3Path(sourcePath);
    const conversion = mp3ConversionJobs.get(convertedPath);
    if (conversion) await conversion.catch(() => {});
    paths.push(convertedPath, getLegacyConvertedMp3Path(sourcePath));
  }
  await Promise.all(paths.map(filePath => fs.promises.rm(filePath, { force: true }).catch(() => {})));
}

async function ensureRecordingTags(userId: string, recordingId: string, tagNames: unknown, connection: SqlExecutor = db) {
  const normalizedTags = normalizeTags(tagNames);
  await connection.execute('DELETE FROM recording_tag_links WHERE user_id = ? AND recording_id = ?', [userId, recordingId]);
  for (const tagName of normalizedTags) {
    const tagId = crypto.randomUUID();
    await connection.execute(
      `INSERT INTO recording_tags (id, user_id, name)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name)`,
      [tagId, userId, tagName]
    );
    const [rows] = await connection.execute<RowDataPacket[]>(
      'SELECT id FROM recording_tags WHERE user_id = ? AND name = ? LIMIT 1',
      [userId, tagName]
    );
    const existingTagId = rows[0]?.id || tagId;
    await connection.execute(
      `INSERT IGNORE INTO recording_tag_links (recording_id, tag_id, user_id)
       VALUES (?, ?, ?)`,
      [recordingId, existingTagId, userId]
    );
  }
}

function serializeRecording(row: RecordingRow) {
  const recordedAt = row.recorded_at || row.created_at;
  return {
    id: row.id,
    user_id: row.user_id,
    title: row.title,
    description: row.description || null,
    original_filename: row.original_filename || null,
    content_type: row.content_type,
    size_bytes: Number(row.size_bytes) || 0,
    duration_seconds: row.duration_seconds === null || row.duration_seconds === undefined ? null : Number(row.duration_seconds),
    source: row.source || 'imported',
    category: normalizeCategory(row.category),
    recorded_at: recordedAt instanceof Date ? recordedAt.toISOString() : recordedAt,
    metadata: parseMetadataJson(row.metadata),
    tags: row.tags ? String(row.tags).split('\u001f').filter(Boolean) : [],
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

async function listRecordings(userId: string, { search = '', tag = '', category = '', musicMissingChords = false } = {}) {
  const where = ['r.user_id = ?'];
  const params = [userId];
  const trimmedSearch = String(search || '').trim();
  if (trimmedSearch) {
    where.push(`(
      r.title LIKE ?
      OR r.description LIKE ?
      OR r.original_filename LIKE ?
      OR COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.metadata, '$.chords')), '') LIKE ?
    )`);
    const like = `%${escapeLike(trimmedSearch)}%`;
    params.push(like, like, like, like);
  }
  const trimmedCategory = String(category || '').trim();
  if (trimmedCategory) {
    where.push('r.category = ?');
    params.push(normalizeCategory(trimmedCategory));
  }
  if (musicMissingChords) {
    where.push(`r.category = 'music'`);
    where.push(`NULLIF(TRIM(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.metadata, '$.chords')), '')), '') IS NULL`);
  }
  const trimmedTag = String(tag || '').trim();
  if (trimmedTag) {
    where.push(`EXISTS (
      SELECT 1
      FROM recording_tag_links rtl2
      INNER JOIN recording_tags rt2 ON rt2.id = rtl2.tag_id
      WHERE rtl2.recording_id = r.id AND rtl2.user_id = ? AND rt2.name = ?
    )`);
    params.push(userId, trimmedTag);
  }

  const [rows] = await db.execute<RecordingRow[]>(
    `SELECT r.id, r.user_id, r.title, r.description, r.original_filename, r.content_type,
            r.size_bytes, r.duration_seconds, r.source, r.category, r.recorded_at, r.metadata,
            r.created_at, r.updated_at,
            (
              SELECT GROUP_CONCAT(rt.name ORDER BY rt.name SEPARATOR '\u001f')
              FROM recording_tag_links rtl
              INNER JOIN recording_tags rt ON rt.id = rtl.tag_id
              WHERE rtl.recording_id = r.id AND rtl.user_id = r.user_id
            ) AS tags
     FROM recordings r
     WHERE ${where.join(' AND ')}
     ORDER BY r.recorded_at DESC, r.created_at DESC`,
    params
  );
  return (rows || []).map(serializeRecording);
}

async function getRecordingForUser(userId: string, recordingId: string) {
  const [rows] = await db.execute<RecordingRow[]>(
    `SELECT r.*,
            (
              SELECT GROUP_CONCAT(rt.name ORDER BY rt.name SEPARATOR '\u001f')
              FROM recording_tag_links rtl
              INNER JOIN recording_tags rt ON rt.id = rtl.tag_id
              WHERE rtl.recording_id = r.id AND rtl.user_id = r.user_id
            ) AS tags
     FROM recordings r
     WHERE r.id = ? AND r.user_id = ?
     LIMIT 1`,
    [recordingId, userId]
  );
  return rows[0] || null;
}

async function withUploadLock<T>(uploadId: string, task: () => Promise<T>): Promise<T> {
  const previous = uploadLocks.get(uploadId) || Promise.resolve();
  const run = previous.then(task);
  const tail = run.catch(() => {});
  uploadLocks.set(uploadId, tail);
  try {
    return await run;
  } finally {
    if (uploadLocks.get(uploadId) === tail) uploadLocks.delete(uploadId);
  }
}

function serializeUpload(upload: Pick<UploadRow, 'id' | 'expires_at' | 'bytes_received' | 'total_bytes'>) {
  const expiresAt = upload.expires_at instanceof Date ? upload.expires_at.toISOString() : upload.expires_at;
  return {
    id: upload.id,
    bytes_received: Number(upload.bytes_received),
    total_bytes: Number(upload.total_bytes),
    max_chunk_bytes: MAX_CHUNK_BYTES,
    expires_at: expiresAt,
  };
}

async function findUpload(userId: string, uploadId: string) {
  const [rows] = await db.execute<UploadRow[]>(
    `SELECT *, expires_at < UTC_TIMESTAMP() AS is_expired
     FROM recording_uploads WHERE id = ? AND user_id = ? LIMIT 1`,
    [uploadId, userId]
  );
  return rows[0] || null;
}

async function startRecordingUpload(userId: string, input: UploadInput = {}) {
  const totalBytes = Number(input.total_bytes);
  if (!Number.isSafeInteger(totalBytes) || totalBytes <= 0) {
    return { error: 'total_bytes must be a positive number', status: 400 };
  }
  if (totalBytes > MAX_RECORDING_BYTES) {
    return { error: 'Recording exceeds the 500 MB limit', status: 400 };
  }

  // The client may name the upload so a start whose response was lost can be
  // repeated without leaving a second, abandoned upload behind.
  if (input.upload_id !== undefined) {
    const uploadId = String(input.upload_id).toLowerCase();
    if (!UPLOAD_ID_PATTERN.test(uploadId)) return { error: 'Invalid upload_id', status: 400 };
    return withUploadLock(uploadId, () => createRecordingUpload(userId, uploadId, totalBytes, input));
  }
  return createRecordingUpload(userId, crypto.randomUUID(), totalBytes, input);
}

async function createRecordingUpload(userId: string, uploadId: string, totalBytes: number, input: UploadInput) {
  const existing = await findUpload(userId, uploadId);
  if (existing) {
    if (Number(existing.total_bytes) !== totalBytes) return { error: 'Upload exists with a different size', status: 409 };
    if (Number(existing.is_expired)) return { error: 'Upload expired', status: 410 };
    return { upload: serializeUpload(existing) };
  }
  const recording = await getRecordingForUser(userId, uploadId);
  if (recording) return { completed: true, recording: serializeRecording(recording) };

  const title = normalizeTitle(input.title || input.original_filename);
  const originalFilename = sanitizeFilename(input.original_filename || `${title}.webm`, 'recording.webm');
  const contentType = normalizeContentType(input.content_type);
  const durationSeconds = input.duration_seconds === null || input.duration_seconds === undefined
    ? null
    : Math.max(0, Number(input.duration_seconds) || 0);
  const recordedAt = normalizeRecordedAt(input.recorded_at);
  const tempDir = path.join(RECORDINGS_ROOT, '.tmp', String(userId));
  const tempPath = path.join(tempDir, `${uploadId}.part`);
  await fs.promises.mkdir(tempDir, { recursive: true });
  // No upload row exists here, so a file at this path is left from a start
  // that failed before its row was written.
  await fs.promises.writeFile(tempPath, Buffer.alloc(0));
  const expiresAt = new Date(Date.now() + UPLOAD_TTL_HOURS * 60 * 60 * 1000);

  try {
    await db.execute(
      `INSERT INTO recording_uploads
        (id, user_id, title, description, original_filename, content_type, total_bytes, duration_seconds, source, category, recorded_at, metadata, tags, temp_path, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uploadId,
        userId,
        title,
        normalizeDescription(input.description),
        originalFilename,
        contentType,
        totalBytes,
        durationSeconds,
        normalizeSource(input.source),
        normalizeCategory(input.category),
        recordedAt,
        serializeMetadata(input.metadata),
        JSON.stringify(normalizeTags(input.tags)),
        tempPath,
        expiresAt,
      ]
    );
  } catch (error) {
    await fs.promises.rm(tempPath, { force: true });
    // Another account already uses this id.
    if ((error as NodeJS.ErrnoException).code === 'ER_DUP_ENTRY') return { error: 'Upload id is already in use', status: 409 };
    throw error;
  }

  return { upload: serializeUpload({ id: uploadId, bytes_received: 0, total_bytes: totalBytes, expires_at: expiresAt }) };
}

// The page and the service worker resume from here after a lost response or
// a closed app. A completed upload answers with its recording.
async function getRecordingUploadStatus(userId: string, uploadId: string) {
  const upload = await findUpload(userId, uploadId);
  if (upload) {
    if (Number(upload.is_expired)) return { error: 'Upload expired', status: 410 };
    return { upload: serializeUpload(upload) };
  }
  const recording = await getRecordingForUser(userId, uploadId);
  if (recording) return { completed: true, recording: serializeRecording(recording) };
  return { error: 'Upload not found', status: 404 };
}

async function appendRecordingUploadChunk(userId: string, uploadId: string, input: UploadInput = {}) {
  const chunkBase64 = String(input.data_base64 || '');
  if (!chunkBase64) return { error: 'data_base64 is required', status: 400 };
  let buffer;
  try {
    buffer = Buffer.from(chunkBase64, 'base64');
  } catch {
    return { error: 'Invalid base64 chunk', status: 400 };
  }
  if (!buffer.length) return { error: 'Chunk is empty', status: 400 };
  if (buffer.length > MAX_CHUNK_BYTES) return { error: 'Chunk exceeds max size', status: 413 };
  if (input.sha256 !== undefined) {
    const expectedHash = normalizeSha256(input.sha256);
    if (!expectedHash || crypto.createHash('sha256').update(buffer).digest('hex') !== expectedHash) {
      return { error: 'Recording chunk failed its integrity check. Please retry the upload.', status: 409 };
    }
  }

  return withUploadLock(uploadId, async () => {
    const upload = await findUpload(userId, uploadId);
    if (!upload) return { error: 'Upload not found', status: 404 };
    if (Number(upload.is_expired)) return { error: 'Upload expired', status: 410 };
    if (!isPathUnderRoot(upload.temp_path)) {
      return { error: 'Invalid upload path', status: 500 };
    }

    const received = Number(upload.bytes_received);
    const expectedOffset = Number(input.offset);
    if (!Number.isSafeInteger(expectedOffset) || expectedOffset !== received) {
      // The client resumes from bytes_received, e.g. after a lost response.
      return { error: msg`Invalid chunk offset; expected ${received}`, status: 409, upload: serializeUpload(upload) };
    }
    const nextBytes = received + buffer.length;
    if (nextBytes > Number(upload.total_bytes)) {
      return { error: 'Chunk exceeds declared upload size', status: 400 };
    }

    // Write at the recorded offset, not at the end of the file: bytes left by
    // a write whose database update never happened are cut off and replaced.
    const handle = await fs.promises.open(path.resolve(upload.temp_path), 'r+');
    try {
      await handle.truncate(received);
      let written = 0;
      while (written < buffer.length) {
        const { bytesWritten } = await handle.write(buffer, written, buffer.length - written, received + written);
        written += bytesWritten;
      }
      await handle.sync();
    } finally {
      await handle.close();
    }

    const expiresAt = new Date(Date.now() + UPLOAD_TTL_HOURS * 60 * 60 * 1000);
    const [result] = await db.execute<ResultSetHeader>(
      'UPDATE recording_uploads SET bytes_received = ?, expires_at = ? WHERE id = ? AND user_id = ? AND bytes_received = ?',
      [nextBytes, expiresAt, uploadId, userId, received]
    );
    if (!result?.affectedRows) {
      return { error: 'Upload changed while this chunk was written. Please retry.', status: 409 };
    }
    return { upload: serializeUpload({ ...upload, bytes_received: nextBytes, expires_at: expiresAt }) };
  });
}

async function completeRecordingUpload(userId: string, uploadId: string, input: UploadInput = {}) {
  return withUploadLock(uploadId, async () => {
    const upload = await findUpload(userId, uploadId);
    if (!upload) {
      // A retry after a lost response finds the recording this upload became.
      const existing = await getRecordingForUser(userId, uploadId);
      if (existing) return { recording: serializeRecording(existing) };
      return { error: 'Upload not found', status: 404 };
    }
    if (Number(upload.bytes_received) !== Number(upload.total_bytes)) {
      return { error: 'Upload is incomplete', status: 409, upload: serializeUpload(upload) };
    }
    if (!isPathUnderRoot(upload.temp_path)) {
      return { error: 'Invalid upload path', status: 500 };
    }

    const tempPath = path.resolve(upload.temp_path);
    const stat = await fs.promises.stat(tempPath);
    if (stat.size !== Number(upload.total_bytes)) {
      return { error: 'Uploaded file size does not match declared size', status: 409 };
    }

    const expectedSha256 = normalizeSha256(input.sha256);
    if (expectedSha256) {
      const actualSha256 = await calculateFileSha256(tempPath);
      if (actualSha256 !== expectedSha256) {
        return {
          error: 'Recording upload failed its integrity check. The saved bytes differ from the local preview.',
          status: 409,
        };
      }
    }

    const recordingId = upload.id;
    const finalDir = path.join(RECORDINGS_ROOT, String(userId));
    const audioFormat = await inspectRecordingAudio(tempPath);
    const storedContentType = audioFormat.contentType;
    const storedFilename = replaceFilenameExtension(upload.original_filename, audioFormat.extension);
    const finalPath = path.join(finalDir, `${recordingId}${audioFormat.extension}`);
    await fs.promises.mkdir(finalDir, { recursive: true });
    await fs.promises.rename(tempPath, finalPath);

    let connection;
    try {
      const storedStat = await fs.promises.stat(finalPath);
      connection = await db.getConnection();
      await connection.beginTransaction();
      await connection.execute(
        `INSERT INTO recordings
          (id, user_id, title, description, original_filename, content_type, size_bytes, duration_seconds, storage_path, source, category, recorded_at, metadata)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          recordingId,
          userId,
          upload.title,
          upload.description || null,
          storedFilename || null,
          storedContentType,
          storedStat.size,
          upload.duration_seconds === null ? null : Number(upload.duration_seconds),
          finalPath,
          upload.source || 'imported',
          normalizeCategory(upload.category),
          normalizeRecordedAt(upload.recorded_at),
          serializeMetadata(upload.metadata),
        ]
      );
      await ensureRecordingTags(userId, recordingId, parseTagsJson(upload.tags), connection);
      await connection.execute('DELETE FROM recording_uploads WHERE id = ? AND user_id = ?', [uploadId, userId]);
      await recordActivity({ module: 'recordings', action: 'created', itemType: 'recording', ownerId: userId, itemId: recordingId }, connection);
      await connection.commit();
    } catch (error) {
      if (connection) await connection.rollback().catch(() => {});
      // Keep the uploaded bytes so completing can be retried.
      await fs.promises.rename(finalPath, tempPath).catch(renameError => {
        console.error('Could not return a recording upload to its temporary path:', renameError.message);
      });
      throw error;
    } finally {
      connection?.release();
    }

    const recording = await getRecordingForUser(userId, recordingId);
    return { recording: serializeRecording(recording!) };
  });
}

async function abortRecordingUpload(userId: string, uploadId: string) {
  return withUploadLock(uploadId, async () => {
    const upload = await findUpload(userId, uploadId);
    if (!upload) return { deleted: false };
    if (upload.temp_path && isPathUnderRoot(upload.temp_path)) {
      await fs.promises.rm(path.resolve(upload.temp_path), { force: true });
    }
    await db.execute('DELETE FROM recording_uploads WHERE id = ? AND user_id = ?', [uploadId, userId]);
    return { deleted: true };
  });
}

async function updateRecording(userId: string, recordingId: string, input: UploadInput = {}) {
  if (Object.prototype.hasOwnProperty.call(input, 'metadata')) {
    const refused = chordsTooLong(input.metadata);
    if (refused) return refused;
  }
  const existing = await getRecordingForUser(userId, recordingId);
  if (!existing) return { error: 'Recording not found', status: 404 };
  const updates = [];
  const params = [];
  if (Object.prototype.hasOwnProperty.call(input, 'title')) {
    updates.push('title = ?');
    params.push(normalizeTitle(input.title));
  }
  if (Object.prototype.hasOwnProperty.call(input, 'description')) {
    updates.push('description = ?');
    params.push(normalizeDescription(input.description));
  }
  if (Object.prototype.hasOwnProperty.call(input, 'category')) {
    updates.push('category = ?');
    params.push(normalizeCategory(input.category));
  }
  if (Object.prototype.hasOwnProperty.call(input, 'recorded_at')) {
    updates.push('recorded_at = ?');
    params.push(normalizeRecordedAt(input.recorded_at, existing.created_at || new Date()));
  }
  if (Object.prototype.hasOwnProperty.call(input, 'metadata')) {
    updates.push('metadata = ?');
    params.push(serializeMetadata(input.metadata));
  }
  if (updates.length > 0) {
    params.push(recordingId, userId);
    await db.execute(`UPDATE recordings SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`, params);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'tags')) {
    await ensureRecordingTags(userId, recordingId, input.tags);
  }
  if (updates.length || Object.prototype.hasOwnProperty.call(input, 'tags')) await recordActivity({ module: 'recordings', action: 'changed', itemType: 'recording', ownerId: userId, itemId: recordingId });
  const recording = await getRecordingForUser(userId, recordingId);
  return { recording: serializeRecording(recording!) };
}

// --- The bin (bin.ts) ---------------------------------------------------------
//
// A deleted recording goes to the bin with its row and tags; its file moves
// to the bin folder of the person's recordings (<root>/<user>/bin/), out of
// every listing, and comes back with a restore. A move never leaves a
// committed row or bin item naming a file that is not there: the file gets
// its new name first (a hard link, or a copy), the transaction that changes
// the rows commits, and only then does the old name go. A stop before the
// commit leaves an extra name, which the next move reuses; one after it
// leaves the old name, which the purge or the next restore removes. A
// restore or the purge looks for the file in both places. MP3 copies made
// for playback are not kept: they are made again.
//
// A recording's delete, its restore and every removal of one of its names
// hold the recording's file lock (withRecordingFiles), and a name is removed
// only if, checked under that lock, no committed row names it: so a cleanup
// decided before another change committed (or run later from a queue) never
// takes a name that change adopted.

const RECORDING_COLUMNS = ['id', 'user_id', 'title', 'description', 'original_filename', 'content_type', 'size_bytes', 'duration_seconds', 'storage_path',
  'source', 'category', 'recorded_at', 'metadata', 'created_at', 'updated_at', 'uid'] as const;
const RECORDING_TIMES = new Set(['recorded_at', 'created_at', 'updated_at']);
const RECORDING_ID = /^[0-9a-f-]{36}$/i;
interface RecordingBinPayload {
  provider: 'local';
  origin: null;
  recording: Record<string, unknown>;
  tags: string[];
  /** Where the file waits; null for a file outside the recordings root, which stays where it is. */
  bin_path: string | null;
}

const binFolder = (userId: string) => path.join(RECORDINGS_ROOT, String(userId), 'bin');
// A path a payload names, only inside the person's own folder: an archive's payload is not trusted.
function ownPath(userId: string, file: unknown) {
  if (typeof file !== 'string' || !file) return null;
  const resolved = path.resolve(file);
  return resolved.startsWith(`${path.join(path.resolve(RECORDINGS_ROOT), String(userId))}${path.sep}`) ? resolved : null;
}

const unsafeFolder = () => new ApiError(409, 'RECORDING_FOLDER_UNSAFE', 'The recordings folder on the server is not a plain folder (it is a link or a file), so nothing was changed.');

/**
 * The person's recordings folder, or its bin folder, as a plain directory:
 * a component that is a symlink or not a directory is refused, and its real
 * path must be <real root>/<user>[/bin], so a planted link can never take a
 * file out of the recordings root. With create, missing folders are made one
 * level at a time, each checked before the next.
 */
async function ownFolder(userId: string, { bin = false, create = false } = {}) {
  if (!RECORDING_ID.test(String(userId))) throw unsafeFolder();
  const root = path.resolve(RECORDINGS_ROOT);
  if (create) await fs.promises.mkdir(root, { recursive: true });
  const levels = [String(userId), ...(bin ? ['bin'] : [])];
  let dir = root;
  for (const level of levels) {
    dir = path.join(dir, level);
    let stat = await fs.promises.lstat(dir).catch(() => null);
    if (!stat && create) {
      await fs.promises.mkdir(dir).catch(error => { if (error.code !== 'EEXIST') throw error; });
      stat = await fs.promises.lstat(dir).catch(() => null);
    }
    if (!stat) return null;
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw unsafeFolder();
  }
  const [realRoot, realDir] = await Promise.all([fs.promises.realpath(root), fs.promises.realpath(dir)]);
  if (realDir !== path.join(realRoot, ...levels)) throw unsafeFolder();
  return dir;
}


// A recording file of the person: a plain file (not a link) directly in their
// folder or its bin folder, as those folders really are.
async function ownFile(userId: string, file: string | null | undefined) {
  const resolved = ownPath(userId, file);
  if (!resolved) return null;
  const folder = path.dirname(resolved);
  const expected = [path.resolve(RECORDINGS_ROOT, String(userId)), path.resolve(binFolder(userId))];
  if (!expected.includes(folder)) return null;
  try { await ownFolder(userId, { bin: folder === expected[1] }); } catch { return null; }
  const stat = await fs.promises.lstat(resolved).catch(() => null);
  return stat?.isFile() && !stat.isSymbolicLink() ? resolved : null;
}

const fileInUse = async (executor: SqlExecutor, file: string) => (await executor.execute<RowDataPacket[]>('SELECT id FROM recordings WHERE storage_path = ? LIMIT 1', [file]))[0].length > 0;

/** Whether two names are the same file on disk (a hard link of it). */
async function sameFile(a: string, b: string) {
  const [first, second] = await Promise.all([fs.promises.stat(a).catch(() => null), fs.promises.stat(b).catch(() => null)]);
  return !!first && !!second && first.dev === second.dev && first.ino === second.ino;
}
const exists = (file: string) => fs.promises.lstat(file).then(() => true, () => false);

/**
 * Gives a recording's file a second name in the person's folders: a hard
 * link, or a copy where the file system has none. The source keeps its name
 * until the caller's commit (removeRecordingName).
 */
async function addName(from: string, to: string) {
  if (await sameFile(from, to)) return;
  try {
    await fs.promises.link(from, to);
  } catch (error) {
    if (!['EXDEV', 'EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EMLINK'].includes((error as NodeJS.ErrnoException).code || '')) throw error;
    await fs.promises.copyFile(from, to, fs.constants.COPYFILE_EXCL);
  }
}

const RECORDING_FILE_WAIT_SECONDS = 20;
const recordingBusy = () => new ApiError(409, 'RECORDING_BUSY', 'This recording is being changed right now. Try again in a moment.');

/** Runs fn holding the file lock of one recording, by its id (a bin item's item_id). */
async function withRecordingFiles<T>(recordingId: string, fn: (lease: Lease) => Promise<T>) {
  const held = await withNamedLock('recording-file', String(recordingId), fn, { waitSeconds: RECORDING_FILE_WAIT_SECONDS });
  if (!held) throw recordingBusy();
  return held.value;
}

/** Whether a committed row names this file: a recording, or a bin item that keeps it (file_refs, bin_path). */
async function nameInUse(executor: SqlExecutor, userId: string, file: string) {
  if (await fileInUse(executor, file)) return true;
  const [rows] = await executor.execute<RowDataPacket[]>(
    `SELECT id FROM bin_items WHERE user_id = ? AND item_type = 'recording'
       AND (JSON_CONTAINS(COALESCE(file_refs, '[]'), JSON_QUOTE(?)) OR JSON_VALUE(payload, '$.bin_path') = ?) LIMIT 1`, [userId, file, file]);
  return rows.length > 0;
}

/**
 * Removes one of a recording's file names (with remove, also its MP3
 * copies), under the recording's file lock and only if no committed row
 * names it then. Called after the commit that stopped using the name, by
 * the purge, or later from a queue: the check is made at removal time, never
 * taken from the caller. A lock that stays busy leaves the name for later.
 * While an instance backup copies files the whole removal waits for it
 * (file-removal-gate.ts), lock and check included; the caller holds neither.
 */
async function removeRecordingName(userId: string, recordingId: string, file: string, remove: (name: string) => Promise<unknown> = name => fs.promises.rm(name, { force: true })) {
  await fileRemovalGate.run(() => withNamedLock('recording-file', String(recordingId), async lease => {
    if (await nameInUse(db, userId, file) || !await stillHeld(db, lease)) return;
    await remove(file);
  }, { waitSeconds: RECORDING_FILE_WAIT_SECONDS }).catch(() => null));
}

const removeMp3Copies = (file: string) => Promise.all([getConvertedMp3Path(file), getLegacyConvertedMp3Path(file)].map(copy => fs.promises.rm(copy, { force: true }).catch(() => {})));

async function deleteRecording(userId: string, recordingId: string) {
  const recording = await getRecordingForUser(userId, recordingId);
  if (!recording) return { error: 'Recording not found', status: 404 };
  const converted = path.extname(String(recording.storage_path ?? '')).toLowerCase() !== '.mp3';
  // The bin item of the committed attempt (a deadlock retry starts again), for Undo.
  let binItemIds: string[] = [];
  if (recording.storage_path && converted) await mp3ConversionJobs.get(getConvertedMp3Path(path.resolve(recording.storage_path)))?.catch(() => {});
  const { found, original, named } = await withRecordingFiles(recordingId, async lease => {
    // The file moves only from the person's own folder into its bin folder,
    // both checked before anything changes.
    const original = await ownFile(userId, recording.storage_path);
    const binDir = original ? await ownFolder(userId, { bin: true, create: true }) : null;
    let binPath = original && binDir ? path.join(binDir, path.basename(original)) : null;
    // A name an earlier, interrupted delete gave the same file is used again.
    if (binPath && await exists(binPath) && !await sameFile(original!, binPath)) binPath = path.join(binDir!, `${crypto.randomUUID()}${path.extname(original!)}`);
    // The bin's name of the file is made in the transaction that bins the
    // row, under its lock, so a restore of the item (which locks its bin row
    // first) never finds the item without its file.
    let named = false;
    try {
      const found = await withTransaction(async connection => {
        binItemIds = [];
        const [[row]] = await connection.execute<RowDataPacket[]>('SELECT * FROM recordings WHERE id = ? AND user_id = ? FOR UPDATE', [recordingId, userId]);
        if (!row) return false;
        const { tags, ...stored } = { ...row, tags: recording.tags };
        const payload: RecordingBinPayload = {
          provider: 'local', origin: null, bin_path: binPath, tags: tags ? String(tags).split('\u001f').filter(Boolean) : [],
          recording: Object.fromEntries(Object.entries(stored).map(([key, value]) => [key, value instanceof Date ? value.toISOString() : value])),
        };
        const keepFile = !!(original && binPath && String(row.storage_path) === recording.storage_path && await ownFile(userId, original));
        binItemIds = await putInBin(connection, userId, [{ module: 'recordings', itemType: 'recording', itemId: recordingId, title: String(row.title ?? ''), reason: 'deleted', payload,
          fileRefs: keepFile ? [binPath!] : null }]);
        await connection.execute('DELETE FROM recordings WHERE id = ? AND user_id = ?', [recordingId, userId]);
        if (keepFile && !named) {
          if (!await stillHeld(connection, lease)) throw recordingBusy();
          await addName(original!, binPath!);
          named = true;
        }
        return true;
      });
      return { found, original, named };
    } catch (error) {
      // Not binned (the row is still there): the bin's name goes again.
      if (named && binPath && original && await fileInUse(db, original) && !await nameInUse(db, userId, binPath) && await exists(original)) {
        await fs.promises.rm(binPath, { force: true }).catch(() => {});
      }
      throw error;
    }
  });
  if (!found) return { error: 'Recording not found', status: 404 };
  if (original && named) await removeRecordingName(userId, recordingId, original, deleteRecordingFiles);
  else if (original && converted) await removeRecordingName(userId, recordingId, original, removeMp3Copies);
  return { deleted: true, binned: true, bin_item_ids: binItemIds };
}

/**
 * Settings → Delete data → Recordings: every recording of the person for
 * good (data.clear); the bin keeps what is in it. The rows go first, then
 * each file as a recording's delete removes it (removeRecordingName).
 */
// inTransaction: written with the deletion (data-clear.ts, the administrator's entry).
async function clearRecordings(userId: string, { authorize, record }: {
  /** The final check (final-step.ts), under the recordings' rows. */
  authorize?: (connection: SqlExecutor) => Promise<unknown>;
  record?: (connection: SqlExecutor, deleted: number) => Promise<unknown>;
} = {}) {
  const removed = await withTransaction(async connection => {
    const [rows] = await connection.execute<RowDataPacket[]>('SELECT id, storage_path FROM recordings WHERE user_id = ? FOR UPDATE', [userId]);
    if (authorize) await authorize(connection);
    if (rows.length) await connection.execute('DELETE FROM recordings WHERE user_id = ?', [userId]);
    if (record) await record(connection, rows.length);
    return rows;
  });
  for (const row of removed) {
    const file = await ownFile(userId, row.storage_path);
    if (file) await removeRecordingName(userId, String(row.id), file, deleteRecordingFiles);
  }
  return removed.length;
}

async function restoreRecordingItem(userId: string, item: BinRow): Promise<BinRestored> {
  const { id, from } = await withRecordingFiles(String(item.item_id), lease => restoreUnderLock(userId, item, lease));
  // The bin's name goes after the commit, checked again then.
  if (from) await removeRecordingName(userId, String(item.item_id), from);
  return { id: item.id, item_type: 'recording', item_id: id, note: null };
}

async function restoreUnderLock(userId: string, item: BinRow, lease: Lease) {
  const folder = await ownFolder(userId, { create: true });
  if (!folder) throw unsafeFolder();
  // The name this attempt gave the file, so a retried transaction finds it
  // and a failed one removes it again; the bin's name goes after the commit.
  let named: { from: string; to: string } | null = null;
  try {
    const id = await withTransaction(async connection => {
      // The person first (bin.ts lockBinOwner), then the item: a second
      // restore, a delete for good or the purge of it waits here, and finds
      // it gone before it touches any file.
      await lockBinOwner(connection, userId);
      const [[locked]] = await connection.execute<BinRow[]>('SELECT * FROM bin_items WHERE id = ? AND user_id = ? AND restored_at IS NULL FOR UPDATE', [item.id, userId]);
      if (!locked) throw new ApiError(404, 'BIN_ITEM_NOT_FOUND', 'Not in the bin');
      const payload = parsePayload<RecordingBinPayload>(locked);
      const stored = payload?.recording;
      if (!payload || !stored) throw new ApiError(409, 'BIN_ITEM_UNREADABLE', 'This recording cannot be restored.');
      const original = ownPath(userId, stored.storage_path);
      // The file is in the bin folder, or still where it was (a delete that
      // stopped after its commit); never one a live recording uses.
      let source: string | null = null;
      for (const candidate of [named?.from, payload.bin_path, stored.storage_path]) {
        const file = await ownFile(userId, candidate as string | null | undefined);
        if (file && !await fileInUse(connection, file)) { source = file; break; }
      }
      if (!source && payload.bin_path !== null) throw new ApiError(409, 'RECORDING_FILE_MISSING', 'The file of this recording is missing, so it stays in the bin.');
      const [[idTaken]] = RECORDING_ID.test(String(stored.id)) ? await connection.execute<RowDataPacket[]>('SELECT id FROM recordings WHERE id = ?', [String(stored.id)]) : [[{ id: '' }]];
      const recordingId = idTaken ? crypto.randomUUID() : String(stored.id);
      // Back where it was, when that is the person's folder and free (or
      // already this file); else under its id.
      let target = source;
      if (source) {
        const free = original && path.dirname(original) === folder && (source === original || !await exists(original) || await sameFile(source, original));
        target = !idTaken && free ? original : path.join(folder, `${recordingId}${path.extname(source) || '.webm'}`);
        // A copy an interrupted restore left there is not this file's name.
        if (target !== source && named?.to !== target && await exists(target) && !await sameFile(source, target)) {
          target = path.join(folder, `${crypto.randomUUID()}${path.extname(source) || '.webm'}`);
        }
        if (target !== source && named?.to !== target) {
          if (!await stillHeld(connection, lease)) throw recordingBusy();
          await addName(source, target);
        }
        if (target !== source) named = { from: source, to: target };
      }
      const own = typeof stored.uid === 'string' && RECORDING_ID.test(stored.uid) ? stored.uid : recordingId;
      const [[uidTaken]] = await connection.execute<RowDataPacket[]>('SELECT id FROM recordings WHERE user_id = ? AND uid = ? LIMIT 1', [userId, own]);
      const row: Record<string, unknown> = { ...stored, id: recordingId, user_id: userId, uid: uidTaken ? recordingId : own, storage_path: target ?? stored.storage_path };
      await connection.execute(`INSERT INTO recordings (${RECORDING_COLUMNS.join(', ')}) VALUES (${RECORDING_COLUMNS.map(() => '?').join(', ')})`,
        RECORDING_COLUMNS.map(column => {
          const value = row[column];
          if (value == null) return null;
          if (RECORDING_TIMES.has(column)) return new Date(String(value));
          if (column === 'metadata') return typeof value === 'string' ? value : JSON.stringify(value);
          return typeof value === 'number' || typeof value === 'string' ? value : null;
        }) as (string | number | Date | null)[]);
      await ensureRecordingTags(userId, recordingId, payload.tags, connection);
      await connection.execute('DELETE FROM bin_items WHERE id = ? AND user_id = ?', [item.id, userId]);
      return recordingId;
    });
    const done = named as { from: string; to: string } | null;
    return { id, from: done?.from ?? null };
  } catch (error) {
    // Not restored: the name this attempt made goes again, unless a row
    // names it (the commit happened after all).
    const back = named as { from: string; to: string } | null;
    if (back && !await nameInUse(db, userId, back.to) && await exists(back.from)) await fs.promises.rm(back.to, { force: true }).catch(() => {});
    throw error;
  }
}

/** Files of recordings deleted for good, in the bin folder or still where they were, unless a recording uses them again. */
async function releaseRecordingFiles(userId: string, items: readonly BinRow[]) {
  for (const item of items) {
    const payload = parsePayload<RecordingBinPayload>(item);
    for (const candidate of new Set([...parseRefs(item.file_refs), payload?.recording?.storage_path])) {
      const file = await ownFile(userId, candidate as string | undefined);
      if (file) await removeRecordingName(userId, String(item.item_id), file, deleteRecordingFiles);
    }
  }
}

const recordingBinKind: BinKind = {
  async restore(userId, group) {
    const answers = [];
    for (const item of group) answers.push(await restoreRecordingItem(userId, item));
    return answers;
  },
  release: releaseRecordingFiles,
};

async function cleanupExpiredRecordingUploads() {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT id, temp_path FROM recording_uploads WHERE expires_at < UTC_TIMESTAMP() LIMIT 100'
  );
  for (const row of rows || []) {
    await withUploadLock(row.id, async () => {
      // A chunk that arrived meanwhile extended the upload.
      const [[current]] = await db.execute<RowDataPacket[]>(
        'SELECT expires_at < UTC_TIMESTAMP() AS is_expired FROM recording_uploads WHERE id = ?',
        [row.id]
      );
      if (!current || !Number(current.is_expired)) return;
      if (row.temp_path && isPathUnderRoot(row.temp_path)) {
        await fs.promises.rm(path.resolve(row.temp_path), { force: true }).catch(() => {});
      }
      await db.execute('DELETE FROM recording_uploads WHERE id = ?', [row.id]);
    }).catch(() => {});
  }
  return rows.length;
}

export {
  RECORDINGS_ROOT,
  MAX_CHUNK_BYTES,
  MAX_RECORDING_BYTES,
  isPathUnderRoot,
  isMp3Audio,
  replaceFilenameExtension,
  recordingDownloadName,
  getConvertedMp3Path,
  normalizeSha256,
  calculateFileSha256,
  normalizeCategory,
  normalizeMetadata,
  MAX_CHORDS_LENGTH,
  normalizeTags,
  serializeRecording,
  listRecordings,
  getRecordingForUser,
  ensureRecordingMp3,
  deleteRecordingFiles,
  clearRecordings,
  startRecordingUpload,
  getRecordingUploadStatus,
  appendRecordingUploadChunk,
  completeRecordingUpload,
  abortRecordingUpload,
  updateRecording,
  deleteRecording,
  recordingBinKind,
  cleanupExpiredRecordingUploads,
};
