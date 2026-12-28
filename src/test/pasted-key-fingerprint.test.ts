import { randomBytes } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { pastedKeyFingerprint } from '@/lib/instance-backup-api';
import { decodeKeyText } from '../../api/src/config';
import { keyFingerprint } from '../../api/src/services/instance-backup-format';

// The first-run page names the pasted key's fingerprint beside the backup's: it must read a key as the server does.

afterEach(() => localStorage.clear());

it('reads a hex, base64 and base64url key as the server does, and nothing else', async () => {
  const key = randomBytes(32);
  const expected = keyFingerprint(key);
  expect(await pastedKeyFingerprint(key.toString('hex'))).toBe(expected);
  expect(await pastedKeyFingerprint(` ${key.toString('base64')}\n`)).toBe(expected);
  expect(await pastedKeyFingerprint(key.toString('base64url'))).toBe(expected);
  expect(await pastedKeyFingerprint('not a key!')).toBeNull();
});

it.each(['en', 'de'])('the file "Save as file" writes in %s is the key to the server and to the page, whatever an editor made of it', async language => {
  vi.resetModules();
  localStorage.setItem('unihub-language', language);
  const { keyFileText } = await import('@/lib/instance-backup-api');
  const key = randomBytes(32);
  const file = keyFileText({ key: key.toString('base64'), key_fingerprint: keyFingerprint(key) });
  expect(file).toContain(language === 'de' ? 'Schlüssel: ' : 'Key: ');
  const windows = file.replace(/\n/g, '\r\n');
  // The last one: pasted into the first run's one-line field, which drops the line ends.
  for (const text of [file, windows, `\uFEFF${windows}`, file.trimEnd(), file.replace(/\n/g, '')]) {
    expect(decodeKeyText(text)?.equals(key), JSON.stringify(text)).toBe(true);
    expect(await pastedKeyFingerprint(text)).toBe(keyFingerprint(key));
  }
  expect(decodeKeyText(`${key.toString('base64')}\n${key.toString('base64')}`)).toBeNull();
});
