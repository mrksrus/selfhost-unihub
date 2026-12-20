import { createHash, randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import { pastedKeyFingerprint } from '@/lib/instance-backup-api';

// The first-run page names the pasted key's fingerprint beside the backup's: it must read a key as the server does.
const serverFingerprint = (key: Buffer) => createHash('sha256').update('unihub instance backup key fingerprint v1\0').update(key).digest('hex').slice(0, 16);

it('reads a hex, base64 and base64url key as the server does, and nothing else', async () => {
  const key = randomBytes(32);
  const expected = serverFingerprint(key);
  expect(await pastedKeyFingerprint(key.toString('hex'))).toBe(expected);
  expect(await pastedKeyFingerprint(` ${key.toString('base64')}\n`)).toBe(expected);
  expect(await pastedKeyFingerprint(key.toString('base64url'))).toBe(expected);
  expect(await pastedKeyFingerprint('not a key!')).toBeNull();
});
