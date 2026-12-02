// Data schema 9: a checklist point carries whether it is in progress and its
// due day (calendar_event_subtasks in_progress, due_date). Who an item is
// given to stays out of a personal backup. Archives up to schema 8 have
// neither: nothing is converted, the schema number makes an older release
// refuse this archive as newer instead of failing on fields it does not know.
import type { BackupPayload } from '../../types';
import { readV8 } from './v8';

function readV9<T extends BackupPayload>(backup: T): T {
  return readV8(backup);
}

export { readV9 };
