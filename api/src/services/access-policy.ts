import type { SqlExecutor } from '../types';

import { db } from '../state';
import { isModuleEnabled, isModuleBackgroundEnabled, getBackgroundPausedModulesByUser } from './module-settings';

// One answer to "may this module do work for this user right now": the user
// must have the module enabled and, for unattended work, background work allowed.
async function canRunModule(userId: string, moduleId: string, { background = false, executor = db }: { background?: boolean; executor?: SqlExecutor } = {}) {
  return background ? isModuleBackgroundEnabled(userId, moduleId, executor) : isModuleEnabled(userId, moduleId, executor);
}

// For workers that scan every user in one pass: per user, the modules whose
// background work is paused (module or background switched off).
async function blockedBackgroundModulesByUser(connection: SqlExecutor = db) {
  return getBackgroundPausedModulesByUser(connection);
}

export { canRunModule, blockedBackgroundModulesByUser };
