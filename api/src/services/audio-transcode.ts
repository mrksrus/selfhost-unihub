import type { ApiError } from '../types';
import { spawn } from 'child_process';

const MAX_CONVERSION_MILLISECONDS = 15 * 60 * 1000;
const MAX_CONVERTED_BYTES = 500 * 1024 * 1024;
const ALLOWED_DEMUXERS = new Set(['wav', 'mp3', 'mov', 'ogg', 'matroska', 'flac', 'aac', 'aiff']);

function inputArgs(inputPath: string, demuxer: string, from = 0) {
  if (!ALLOWED_DEMUXERS.has(demuxer)) throw new Error('Unsupported audio format');
  return [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-max_alloc', String(64 * 1024 * 1024),
    '-filter_threads', '1',
    '-threads', '1',
    '-protocol_whitelist', 'file',
    '-format_whitelist', demuxer,
    '-probesize', String(1024 * 1024),
    '-analyzeduration', '5000000',
    '-max_streams', '8',
    '-fflags', '+genpts+discardcorrupt',
    '-f', demuxer,
    // MOV references must not open another file embedded in a recording.
    ...(demuxer === 'mov' ? ['-enable_drefs', '0', '-use_absolute_path', '0'] : []),
    ...(from ? ['-ss', String(from)] : []),
    '-vn', '-sn', '-dn',
    '-i', inputPath,
    '-map', '0:a:0', '-vn', '-sn', '-dn', '-map_metadata', '-1',
    '-af', 'asetpts=N/SR/TB',
  ];
}

function buildAudioConversionArgs(inputPath: string, outputPath: string, demuxer: string) {
  return [
    ...inputArgs(inputPath, demuxer),
    '-codec:a', 'libmp3lame', '-threads', '1', '-q:a', '2',
    '-fs', String(MAX_CONVERTED_BYTES),
    outputPath,
  ];
}

function runAudioConversion(inputPath: string, outputPath: string, demuxer: string, {
  spawnProcess = spawn,
  timeoutMs = MAX_CONVERSION_MILLISECONDS,
} = {}) {
  return runFfmpeg(buildAudioConversionArgs(inputPath, outputPath, demuxer), spawnProcess, timeoutMs);
}

/** Bytes a second of a piece: speech stays clear at 32 kbit/s. */
const PIECE_BYTES_PER_SECOND = 4000;
/**
 * The recording from `from` on, at most `seconds` of it, as an MP3 of its own in
 * speech quality; empty when the recording ends before. FFmpeg writes it to a
 * pipe, so no file is left whatever happens.
 * shortcut: FFmpeg cannot seek past the end of an Ogg file and answers its last second or two instead; ask only while a piece before was full.
 */
async function audioPiece(inputPath: string, demuxer: string, from: number, seconds: number, timeoutMs = 60_000) {
  const chunks: Buffer[] = [];
  await runFfmpeg([...inputArgs(inputPath, demuxer, from), '-t', String(seconds), '-codec:a', 'libmp3lame', '-threads', '1', '-ac', '1', '-ar', '16000',
    '-b:a', String(PIECE_BYTES_PER_SECOND * 8), '-write_xing', '0', '-id3v2_version', '0', '-f', 'mp3', 'pipe:1'], spawn, timeoutMs, chunk => chunks.push(chunk));
  return Buffer.concat(chunks);
}

function runFfmpeg(args: string[], spawnProcess: typeof spawn, timeoutMs: number, onOutput?: (chunk: Buffer) => void) {
  return new Promise<void>((resolve, reject) => {
    const child = spawnProcess('ffmpeg', args, { stdio: ['ignore', onOutput ? 'pipe' : 'ignore', 'pipe'] });
    if (onOutput) child.stdout!.on('data', onOutput);
    let stderr = '';
    let timeoutError: ApiError | undefined;
    const timer = setTimeout(() => {
      timeoutError = new Error('MP3 conversion took too long. The original recording is still available.');
      timeoutError.status = 503;
      // Keep the queue slot until close: otherwise a still-running encoder could
      // overlap the next job and defeat the one-conversion CPU limit.
      child.kill('SIGKILL');
    }, timeoutMs);
    timer.unref?.();
    child.stderr!.on('data', chunk => {
      stderr = (stderr + chunk.toString()).slice(0, 16000);
    });
    child.on('error', error => {
      clearTimeout(timer);
      reject((error as NodeJS.ErrnoException).code === 'ENOENT'
        ? new Error('MP3 conversion is unavailable because ffmpeg is not installed')
        : error);
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (timeoutError) reject(timeoutError);
      else if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `ffmpeg exited with code ${code}`));
    });
  });
}

export {
  MAX_CONVERSION_MILLISECONDS,
  MAX_CONVERTED_BYTES,
  PIECE_BYTES_PER_SECOND,
  audioPiece,
  buildAudioConversionArgs,
  runAudioConversion,
};
