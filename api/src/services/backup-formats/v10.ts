// Data schema 10: a message carries its S/MIME state (emails smime_signature,
// smime_encryption, smime_detail), so a restored message keeps its badge and
// a restored draft its choice. Certificates and keys stay out of a personal
// backup. Archives up to schema 9 have neither: nothing is converted, the
// schema number makes an older release refuse this archive as newer.
import type { BackupPayload } from '../../types';
import { readV9 } from './v9';

function readV10<T extends BackupPayload>(backup: T): T {
  return readV9(backup);
}

export { readV10 };
