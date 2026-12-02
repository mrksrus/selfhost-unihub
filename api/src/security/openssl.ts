import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Writable } from 'node:stream';
import { log } from '../log';

// The `openssl` command of the image, S/MIME's only tool. Arguments are
// constants and generated paths; nothing a person typed is among them. A
// private key reaches the tool only through a pipe: written to descriptor 3,
// which the fixed shell line below turns into a real pipe at /dev/fd/5 (Node's
// own pipes are sockets, which `-inkey /dev/fd/N` cannot open). Never argv,
// the environment or a file. Public certificates are files in a private
// folder that is removed after the call. OpenSSL's error text can quote names
// from a certificate: a caller may test it, never return, log or store it.

const KEY_PIPE = 'exec 4<&0; cat <&3 | openssl "$@" 5<&0 0<&4 3<&- 4<&-';
const KEY_PATH = '/dev/fd/5';
const MAX_RUNNING = 4;
const STDERR_LIMIT = 64 * 1024;

/** ok: exit 0; refused: exit 4 (a signature or decryption failed); unreadable: 2, 3, 5; failed: anything else, a timeout, no tool. */
type Outcome = 'ok' | 'refused' | 'unreadable' | 'failed';
interface Call {
  /** The arguments; `file(name)` is the path of `files[name]` or of an output to read back. */
  args: (file: (name: string) => string) => string[];
  /** Public material only: certificates, the trust list. */
  files?: Record<string, string | Buffer>;
  /** Files the tool writes, read back into the result. */
  outputs?: string[];
  input?: Buffer | string;
  /** A private key as PEM, at KEY_PATH. */
  key?: string;
  /** A password, read by `-passin fd:3`. */
  password?: string;
  timeoutMs?: number;
  maxOutput?: number;
}
interface Result { outcome: Outcome; code: number | null; stdout: Buffer; outputs: Record<string, Buffer>; stderr: string }

let running = 0;
const waiting: (() => void)[] = [];
async function slot() {
  if (running < MAX_RUNNING) { running++; return; }
  await new Promise<void>(resolve => waiting.push(resolve));
}
function release() {
  const next = waiting.shift();
  if (next) next(); else running--;
}

function outcomeOf(code: number | null): Outcome {
  return code === 0 ? 'ok' : code === 4 ? 'refused' : code === 2 || code === 3 || code === 5 ? 'unreadable' : 'failed';
}

function spawnTool(args: string[], call: Call): Promise<{ code: number | null; stdout: Buffer; stderr: string }> {
  // -passin fd: reads one line: an empty password is a line too.
  const secret = call.key ?? (call.password === undefined ? undefined : `${call.password}\n`);
  const options: SpawnOptions = { env: { PATH: process.env.PATH || '/usr/bin:/bin' }, detached: true, stdio: ['pipe', 'pipe', 'pipe', secret === undefined ? 'ignore' : 'pipe'] };
  const child: ChildProcess = call.key === undefined ? spawn('openssl', args, options) : spawn('sh', ['-c', KEY_PIPE, 'openssl', ...args], options);
  return new Promise(resolve => {
    const chunks: Buffer[] = [];
    let size = 0, stderr = '', failed = false;
    const killGroup = () => { failed = true; try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* already gone */ } };
    const timer = setTimeout(killGroup, call.timeoutMs ?? 60_000);
    child.stdout!.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > (call.maxOutput ?? 64 * 1024 * 1024)) killGroup(); else chunks.push(chunk);
    });
    child.stderr!.on('data', (chunk: Buffer) => { if (stderr.length < STDERR_LIMIT) stderr += chunk.toString('utf8'); });
    child.on('error', () => { failed = true; });
    child.on('close', (code: number | null) => {
      clearTimeout(timer);
      resolve({ code: failed ? null : code, stdout: Buffer.concat(chunks), stderr });
    });
    // A tool that stops reading early (wrong password, bad input) closes its end: not an error of ours.
    const secretPipe = child.stdio[3] as Writable | null;
    for (const stream of [child.stdin, secretPipe]) stream?.on('error', () => {});
    if (secret !== undefined) secretPipe!.end(secret);
    child.stdin!.end(call.input ?? '');
  });
}

/** Runs one call; at most four at once for the whole server, further calls wait. */
async function runOpenssl(call: Call): Promise<Result> {
  await slot();
  let dir: string | null = null;
  try {
    if (call.files || call.outputs) dir = await fs.mkdtemp(path.join(os.tmpdir(), 'unihub-openssl-'));
    for (const [name, content] of Object.entries(call.files || {})) await fs.writeFile(path.join(dir!, name), content, { mode: 0o600 });
    const { code, stdout, stderr } = await spawnTool(call.args(name => path.join(dir!, name)), call);
    const outputs: Record<string, Buffer> = {};
    for (const name of call.outputs || []) outputs[name] = await fs.readFile(path.join(dir!, name)).catch(() => Buffer.alloc(0));
    return { outcome: outcomeOf(code), code, stdout, outputs, stderr };
  } finally {
    if (dir) await fs.rm(dir, { recursive: true, force: true });
    release();
  }
}

// Checked until it passes once: the tool runs, and a key generated here reaches it through the pipe.
let status: Promise<{ available: boolean; version: string | null }> | null = null;
async function opensslStatus() {
  status ??= (async () => {
    const version = await runOpenssl({ args: () => ['version'], timeoutMs: 10_000 });
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const key = await runOpenssl({ args: () => ['pkey', '-noout', '-in', KEY_PATH], key: String(privateKey.export({ type: 'pkcs8', format: 'pem' })), timeoutMs: 10_000 });
    const available = version.outcome === 'ok' && key.outcome === 'ok';
    if (!available) log.warn('SMIME', 'OpenSSL is not available: S/MIME is off', { version: version.outcome, key_pipe: key.outcome });
    return { available, version: available ? /^OpenSSL \S+/.exec(version.stdout.toString('utf8'))?.[0] ?? null : null };
  })();
  const checked = await status;
  if (!checked.available) status = null;
  return checked;
}

export { KEY_PATH, opensslStatus, runOpenssl };
export type { Outcome as OpensslOutcome, Result as OpensslResult };
