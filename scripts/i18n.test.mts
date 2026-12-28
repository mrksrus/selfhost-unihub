// Tests of the text and catalogue tool on small trees: node --test scripts/i18n.test.mts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { check, extract, readsAsWords, sync } from './i18n.mts';

const OPEN = new Set(['calendar', 'todo', 'contacts', 'chat', 'recordings', 'settings', 'admin', 'security', 'organisation', 'server', 'android']);

function tree(files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-test-'));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  test.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
const page = (body: string) => `import { t, tn } from '@/i18n';\nexport const Page = ({ count }: { count: number }) => ${body};\n`;
const catalogue = (entries: string) => `export default {\n${entries}\n};\n`;
// shell and mail have German in these trees; every other area is pending.
const problems = (root: string) => check(root, OPEN).problems;

test('a text outside t() fails in an area with German and passes in a pending one', () => {
  const root = tree({ 'src/pages/Dashboard.tsx': page('<p title="Open the inbox">Nothing new today</p>'), 'src/pages/CalendarPage.tsx': page('<p>Nothing planned</p>') });
  assert.deepEqual(problems(root), [
    "src/pages/Dashboard.tsx:2: text outside t(): 'Open the inbox'",
    "src/pages/Dashboard.tsx:2: text outside t(): 'Nothing new today'",
  ]);
  // With every area pending nothing fails.
  assert.deepEqual(check(root, new Set([...OPEN, 'shell', 'mail'])).problems, []);
});

test('missing, unused and wrongly named German fails', () => {
  const root = tree({
    'src/pages/Dashboard.tsx': page("<p>{t('Save draft')}{t('Delete {name}?', { name: 'x' })}{tn('{count} message', '{count} messages', count)}</p>"),
    'src/i18n/de/shell.ts': catalogue("  'Delete {name}?': '{nmae} löschen?',\n  'Old text': 'Alter Text',\n  '{count} message': '{count} Nachricht',"),
  });
  assert.deepEqual(problems(root).sort(), [
    "src/i18n/de/shell.ts: '{count} message' is a tn() text and needs [one, other]",
    "src/i18n/de/shell.ts: no text uses 'Old text'",
    "src/i18n/de/shell.ts: values differ: 'Delete {name}?' -> '{nmae} löschen?'",
    "src/pages/Dashboard.tsx:2: no German for 'Save draft'",
  ]);
});

test('a text that is not a literal fails everywhere', () => {
  const root = tree({ 'src/pages/CalendarPage.tsx': page('<p>{t(String(count))}</p>') });
  assert.deepEqual(check(root).problems, ['src/pages/CalendarPage.tsx:2: t() needs literal texts']);
});

test('sync keeps German, adds what is missing, drops what is unused, and is stable', () => {
  const root = tree({
    'src/pages/Dashboard.tsx': page("<p>{t('Zebra')}{t('Apple')}{tn('{count} day', '{count} days', count)}</p>"),
    'src/components/mail/List.tsx': page("<p>{t('Apple')}{t('Inbox empty')}</p>"),
    'src/i18n/de/shell.ts': `// header kept\nexport default {\n  'Unused': 'Unbenutzt',\n  'Zebra': 'Zebra',\n} satisfies Record<string, unknown>;\n`,
    'src/i18n/de/mail.ts': catalogue("  'Apple': 'Apfel',"),
  });
  sync(root, OPEN);
  const shell = fs.readFileSync(path.join(root, 'src/i18n/de/shell.ts'), 'utf8');
  assert.equal(shell, `// header kept\nexport default {\n  'Zebra': 'Zebra',\n  '{count} day': ['', ''],\n} satisfies Record<string, unknown>;\n`);
  assert.equal(fs.readFileSync(path.join(root, 'src/i18n/de/mail.ts'), 'utf8'), catalogue("  'Apple': 'Apfel',\n  'Inbox empty': '',"));
  sync(root, OPEN);
  assert.equal(fs.readFileSync(path.join(root, 'src/i18n/de/shell.ts'), 'utf8'), shell);
  assert.deepEqual(problems(root).sort(), [
    "src/components/mail/List.tsx:2: no German for 'Inbox empty'",
    "src/pages/Dashboard.tsx:2: no German for '{count} day'",
  ]);
});

test('extract wraps texts, joins a sentence with its values, lists the rest, and changes nothing the second time', () => {
  const source = [
    "import { toast } from 'sonner';",
    'export function Notice({ count, name, open }: { count: number; name: string; open: boolean }) {',
    "  const late = () => toast({ title: `Moved ${name} to the bin` });",
    '  return <div className="flex items-center gap-2" title="Your mail">',
    '    You have {count} new messages',
    '    <p>Read the <a href="/x">upgrade notes</a> first.</p>',
    "    <p>{count} {count === 1 ? 'file' : 'files'}</p>",
    "    {open ? 'Close now' : 'Open'}",
    '  </div>;',
    '}',
    '',
  ].join('\n');
  const root = tree({ 'src/components/Notice.tsx': source });
  const first = extract(root, ['src/components/Notice.tsx']);
  const out = fs.readFileSync(path.join(root, 'src/components/Notice.tsx'), 'utf8');
  assert.equal(out, [
    "import { toast } from 'sonner';",
    "import { t } from '@/i18n';",
    'export function Notice({ count, name, open }: { count: number; name: string; open: boolean }) {',
    "  const late = () => toast({ title: t('Moved {name} to the bin', { name }) });",
    `  return <div className="flex items-center gap-2" title={t('Your mail')}>`,
    "    {t('You have {count} new messages', { count })}",
    '    <p>Read the <a href="/x">upgrade notes</a> first.</p>',
    "    <p>{count} {count === 1 ? 'file' : 'files'}</p>",
    "    {open ? t('Close now') : t('Open')}",
    '  </div>;',
    '}',
    '',
  ].join('\n'));
  assert.deepEqual(first.hand, ['src/components/Notice.tsx:6: a sentence with elements inside: use rich() or split it', 'src/components/Notice.tsx:7: a plural: use tn()']);
  extract(root, ['src/components/Notice.tsx']);
  assert.equal(fs.readFileSync(path.join(root, 'src/components/Notice.tsx'), 'utf8'), out);
});

test('extract puts the import right when a text comes before the last import, and a second run changes nothing', () => {
  const source = "import { a } from './a';\nexport const label = 'Clear the module';\nimport { b } from './b';\nexport const both = [a, b];\n";
  const root = tree({ 'src/lib/late-import.ts': source });
  extract(root, ['src/lib/late-import.ts']);
  const out = fs.readFileSync(path.join(root, 'src/lib/late-import.ts'), 'utf8');
  assert.equal(out, "import { a } from './a';\nexport const label = t('Clear the module');\nimport { b } from './b';\nimport { t } from '@/i18n';\nexport const both = [a, b];\n");
  extract(root, ['src/lib/late-import.ts']);
  assert.equal(fs.readFileSync(path.join(root, 'src/lib/late-import.ts'), 'utf8'), out);
});

test('sync keeps both sides of a catalogue conflict and refuses what it cannot read', () => {
  const conflict = "export default {\n<<<<<<< HEAD\n  'Apple': 'Apfel',\n=======\n  'Zebra': 'Zebra',\n>>>>>>> other\n};\n";
  const root = tree({ 'src/pages/Dashboard.tsx': page("<p>{t('Apple')}{t('Zebra')}</p>"), 'src/i18n/de/shell.ts': conflict });
  sync(root, OPEN);
  assert.equal(fs.readFileSync(path.join(root, 'src/i18n/de/shell.ts'), 'utf8'), catalogue("  'Apple': 'Apfel',\n  'Zebra': 'Zebra',"));
  const differ = "export default {\n<<<<<<< HEAD\n  'Apple': 'Apfel',\n=======\n  'Apple': 'Ein Apfel',\n>>>>>>> other\n};\n";
  const unreadable = catalogue("  'Apple': 'Ein ' + 'Apfel',");
  for (const text of [differ, unreadable]) {
    const other = tree({ 'src/pages/Dashboard.tsx': page("<p>{t('Apple')}</p>"), 'src/i18n/de/shell.ts': text });
    assert.throws(() => sync(other, OPEN), /sync wrote nothing/);
    assert.equal(fs.readFileSync(path.join(other, 'src/i18n/de/shell.ts'), 'utf8'), text);
  }
});

test('words, not classes, keys or technical strings', () => {
  for (const text of ['Cancel', 'Done.', 'joined the chat', 'Move to In progress', 'AI access is off', 'PIN required', '2FA code']) assert.ok(readsAsWords(text), text);
  for (const text of ['flex items-center gap-2', 'data-[state=open]:opacity-100 [&_svg]:size-3.5', 'application/json', 'MailPage', 'en-GB', 'GET', '/api/mail', 'd MMM yyyy', 'MMMM yyyy']) assert.ok(!readsAsWords(text), text);
});

test('server sentences and Android strings need German once their area is open', () => {
  const root = tree({
    'api/src/routes/notes.ts': "export const f = (n: number) => { if (n) throw badRequest('NAME', 'Name is required'); return { error: `Too long by ${n}`, status: 400 }; };\n"
      + "// i18n-skip: read by a program\nexport const g = (n: number) => badRequest('CODE', `Only for programs ${n}`);\n",
    'api/src/i18n/de.ts': catalogue("  'Gone': 'Weg',"),
    'android/app/src/main/res/values/strings.xml': '<resources>\n  <string name="connect">Connect to %1$s</string>\n  <string name="app" translatable="false">UniHub</string>\n</resources>\n',
    'android/app/src/main/res/values-de/strings.xml': '<resources>\n  <string name="connect">Verbinden</string>\n</resources>\n',
  });
  assert.deepEqual(check(root, new Set(['server', 'android'])).problems, []);
  assert.deepEqual(check(root, new Set()).problems, [
    "api/src/routes/notes.ts:1: a refusal with values needs msg``: 'Too long by {n}'",
    "api/src/i18n/de.ts: no text uses 'Gone'",
    "api/src/routes/notes.ts:1: no German for 'Name is required'",
    'android/app/src/main/res/values-de/strings.xml: values differ in connect',
  ]);
});

test('rich() from its own module is a text like t()', () => {
  const root = tree({
    'src/pages/Dashboard.tsx': "import { rich } from '@/i18n/rich';\nexport const Page = () => <p>{rich('Read the <a>notes</a> first.', { a: text => <b>{text}</b> })}</p>;\n",
    'src/i18n/de/shell.ts': catalogue("  'Read the <a>notes</a> first.': 'Lies zuerst die <a>Hinweise</a>.',"),
  });
  assert.deepEqual(problems(root), []);
});
