const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { Msg, msg, tr, trMaybe } = require('../dist/src/i18n') as typeof import('../src/i18n');
const { refusalError, clientError } = require('../dist/src/http/errors') as typeof import('../src/http/errors');

test('a sentence inside a sentence is put into German with it, and stays English in English', () => {
  const refusal = msg`For ${msg`the group ${'Sales'}`}: ${new Msg('Allow at least one mail mode. To stop new mail accounts, forbid adding accounts instead.', [])}`;
  assert.equal(String(refusal), 'For the group Sales: Allow at least one mail mode. To stop new mail accounts, forbid adding accounts instead.');
  assert.equal(tr('de', refusal), 'Für die Gruppe Sales: Erlaube mindestens einen E-Mail-Modus. Um neue E-Mail-Konten zu verhindern, verbiete stattdessen das Hinzufügen von Konten.');
});

test('the app-lock sentence lists its modules in the reader\'s language', () => {
  const { appLockRequiredReason } = require('../dist/src/services/settings-registry') as typeof import('../src/services/settings-registry');
  assert.equal(appLockRequiredReason(['recordings', 'calendar', 'mail'], 'de'), 'Deine Administration verlangt die App-Sperre für E-Mail, Kalender und Aufgaben sowie Aufnahmen und Musik.');
  assert.equal(appLockRequiredReason(['contacts', 'mail'], 'de'), 'Deine Administration verlangt die App-Sperre für E-Mail und Kontakte.');
});

test('a stored sentence finds its most specific German; a short pattern never rewrites a provider\'s text', () => {
  assert.equal(trMaybe('de', 'The backup did not run: backup.key cannot be checked now, so it cannot make sure a key stays out. Put the file back or restart without it.'),
    'Das Backup ist nicht gelaufen: backup.key lässt sich gerade nicht prüfen, daher ist nicht sichergestellt, dass kein Schlüssel hineingerät. Lege die Datei zurück oder starte ohne sie neu.');
  assert.equal(trMaybe('de', 'Kim is deactivated.'), 'Kim ist deaktiviert.');
  // A whole sentence inside the stored one is read in German too; a name that equals a catalogue text is not.
  assert.equal(trMaybe('de', 'The backup did not run: INSTANCE_BACKUP_DIR must be its own volume or mount, outside /app/uploads and the stored files.'),
    `Das Backup ist nicht gelaufen: ${tr('de', 'INSTANCE_BACKUP_DIR must be its own volume or mount, outside /app/uploads and the stored files.')}`);
  assert.notEqual(tr('de', 'INSTANCE_BACKUP_DIR must be its own volume or mount, outside /app/uploads and the stored files.'), 'INSTANCE_BACKUP_DIR must be its own volume or mount, outside /app/uploads and the stored files.');
  // Two reasons, a line each, are both read in German.
  assert.equal(trMaybe('de', 'The backup did not run: INSTANCE_BACKUP_DIR must be its own volume or mount, outside /app/uploads and the stored files.\nJWT_SECRET_FILE (/app/uploads/jwt) is inside the stored files, which backups copy; keep secret files outside /app/uploads.'),
    `Das Backup ist nicht gelaufen: ${tr('de', 'INSTANCE_BACKUP_DIR must be its own volume or mount, outside /app/uploads and the stored files.')}\nJWT_SECRET_FILE (/app/uploads/jwt) liegt in den gespeicherten Dateien, die Backups kopieren; bewahre geheime Dateien außerhalb von /app/uploads auf.`);
  assert.equal(trMaybe('de', 'Local Calendar is deactivated.'), 'Local Calendar ist deaktiviert.');
  // "{0} deleted {1}" and "{0} on {1}" are sentences of notifications, never matched against stored text.
  for (const theirs of ['Mailbox deleted by server', 'Error on line 5', 'NO [ALERT] quota: exceeded']) assert.equal(trMaybe('de', theirs), theirs);
});

test('a refusal helper\'s error keeps its values for the request boundary', () => {
  const error = refusalError(msg`This folder has ${3} subfolders. Delete them first.`, { status: 409 });
  assert.equal(error.message, 'This folder has 3 subfolders. Delete them first.');
  const answer = clientError(error, 'Failed to delete mail folder');
  assert.equal(answer.status, 409);
  assert.equal(tr('de', answer.error), 'Dieser Ordner hat 3 Unterordner. Lösche sie zuerst.');
});

test('a number grouped for English gets German points; the English is unchanged', () => {
  const tooMany = msg`The file holds more than ${(20000).toLocaleString('en')} contacts. Split it and import the parts.`;
  assert.equal(String(tooMany), 'The file holds more than 20,000 contacts. Split it and import the parts.');
  assert.equal(tr('de', tooMany), 'Die Datei enthält mehr als 20.000 Kontakte. Teile sie und importiere die Teile.');
});
