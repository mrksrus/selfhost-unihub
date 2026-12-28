// Text and German catalogue tool, one detector for all commands:
//
//   node scripts/i18n.mts check                 every text has German (run by `npm run lint`)
//   node scripts/i18n.mts extract <paths>       wraps the texts of these files in t()
//   node scripts/i18n.mts sync                  rewrites the catalogues in a fixed order
//   node scripts/i18n.mts compare <base> <paths>  English literals of <base> against t() texts now
//   node scripts/i18n.mts report [--shared] [--sample N] [--seed S]
//
// A text is JSX text with a letter, a string in a JSX attribute that is not
// technical, or a string or template elsewhere that reads as words and is not
// compared, a key, an import, a type, classes or a technical call's argument.
// `i18n-skip: <reason>` on the line, or the line above, exempts a place.
// The English is the key: src/i18n/de/<area>.ts and api/src/i18n/de.ts hold
// the German, a string or [one, other] for a tn() text, 'Text [context]' for tc().
// Tests: node --test scripts/i18n.test.mts
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const AREAS = ['shell', 'mail', 'calendar', 'todo', 'contacts', 'chat', 'recordings', 'settings', 'admin', 'security', 'organisation'];
// Areas without German yet. It only shrinks; the release needs it empty.
export const PENDING = new Set<string>();
// Single texts without German yet, by their English. It only shrinks too.
const KNOWN = new Set(['PIN changed', 'PIN set', 'PO box']);

const AREA_RULES: [string, RegExp][] = [
  ['security', /^src\/(components\/security\/|pages\/AdminSecurity|lib\/security-api)/],
  ['organisation', /^src\/(components\/organisation\/|pages\/(AdminGroups|GroupPage|MyGroupsPage)|lib\/(groups|directory)-api|hooks\/use-organisation)/],
  ['admin', /^src\/(components\/(admin|policies)\/|pages\/Admin|lib\/(admin|logs|instance-backup|server-mail|policies)-api|hooks\/use-policies)/],
  ['mail', /^src\/(components\/mail\/|pages\/MailPage|lib\/(mail-|compose-|email-privacy|recipient-chips|notification-folders|smime-api)|hooks\/use-(mail-|attachment|source-email))/],
  ['calendar', /^src\/(components\/calendar\/|pages\/CalendarPage|lib\/calendar-|hooks\/use-(calendar-|event-))/],
  ['todo', /^src\/(components\/todo\/|pages\/TodoPage|lib\/(tasks|task-order|email-tasks)|hooks\/use-task)/],
  ['contacts', /^src\/(components\/contacts\/|pages\/Contacts|lib\/(contact-|contacts-|address-books)|hooks\/use-(address-books|book-contact|contact-))/],
  ['chat', /^src\/(components\/chat\/|pages\/(ChatPage|CallPage)|lib\/chat|hooks\/use-(chat-|call-))/],
  ['recordings', /^src\/(components\/recordings\/|pages\/(Recordings|Music)|lib\/(recording|wav)|hooks\/use-(recording|audio|voice)|sw\/recording)/],
  ['settings', /^src\/(components\/(settings|app-lock)\/|pages\/Settings|lib\/(settings-|account-api|devices-api|export-api|app-lock|google-api|microsoft-api)|hooks\/use-(settings|app-lock|provider-sign-in)|contexts\/AppLock)/],
];
export const areaOf = (file: string) => AREA_RULES.find(([, rule]) => rule.test(file))?.[0] ?? 'shell';

const CLIENT_CATALOGUE = 'src/i18n/de';
const SERVER_CATALOGUE = 'api/src/i18n/de.ts';
const ANDROID = 'android/app/src/main/res';
const WRAPPERS = new Set(['t', 'tn', 'tc', 'rich']);

const TECH_ATTRS = new Set(('className class id type variant size href to key name role src srcSet rel target method action htmlFor autoComplete inputMode pattern accept form value defaultValue side align orientation dir lang mode as style color fill stroke viewBox d xmlns enterKeyHint autoCapitalize autoCorrect spellCheck download sandbox allow loading decoding crossOrigin referrerPolicy sizes media tabIndex step min max icon position placement path element kind tone state status format locale timeZone accessKey testId queryKey').split(' '));
const TEXT_ARIA = new Set(['aria-label', 'aria-description', 'aria-valuetext', 'aria-roledescription', 'aria-placeholder']);
const TECH_KEYS = new Set(('id key type variant href to path pathname className class icon value method mode kind code status role color tone accept mime mimeType contentType format pattern locale timeZone queryKey mutationKey headers credentials cache redirect referrerPolicy rel target src url endpoint route module permission scope event testId sameSite inputMode autoComplete side align placement position dir orientation size storageKey tag sort order direction').split(' '));
const TECH_CALLS = new Set(('querySelector querySelectorAll getElementById getElementsByClassName getElementsByTagName closest matches createElement setAttribute getAttribute removeAttribute hasAttribute toggleAttribute addEventListener removeEventListener dispatchEvent getItem setItem removeItem matchMedia cn clsx cva twMerge require startsWith endsWith includes indexOf lastIndexOf split replace replaceAll padStart padEnd getPropertyValue setProperty removeProperty has get set delete append getAll format formatISO parse parseISO isMatch toLocaleString toLocaleDateString toLocaleTimeString fetch encodeURIComponent decodeURIComponent atob btoa postMessage execCommand getComputedStyle Symbol test match matchAll search localeCompare normalize getContext Event CustomEvent RegExp URL URLSearchParams DateTimeFormat NumberFormat PluralRules RelativeTimeFormat Collator ListFormat DisplayNames Worker BroadcastChannel Blob File').split(' '));
const TECH_OBJECTS = new Set(['console', 'classList', 'localStorage', 'sessionStorage', 'JSON', 'Intl']);
const CLASS_WORDS = new Set('flex grid hidden block inline relative absolute fixed sticky static truncate italic underline uppercase lowercase capitalize rounded border shadow container transition grow shrink contents invisible visible isolate outline ring antialiased group peer'.split(' '));
const COMPARE = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.InKeyword]);
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', middot: '·', bull: '•', times: '×', copy: '©', larr: '←', rarr: '→' };

const classLike = (token: string) => CLASS_WORDS.has(token) || (/^!?-?[a-z0-9[]/.test(token) && /^[a-z0-9!:\-/.[\]#%()_,@=&>*~+'"]+$/.test(token) && /[-:[/]/.test(token));

export function readsAsWords(text: string) {
  const s = text.trim();
  if (!/\p{L}/u.test(s) || /^(\/|\.\/|#|https?:|mailto:|tel:|data:|blob:)/.test(s) || s.includes('://')) return false;
  const tokens = s.split(/\s+/);
  if (tokens.every(classLike)) return false;
  if (tokens.length === 1) {
    const core = s.replace(/[.!?:…,]+$/, '');
    if (/[_./@=]|^[A-Z0-9-]+$|^[a-z]+[A-Z]|^[A-Z][a-z0-9]+[A-Z]/.test(core)) return false;
    return /^[A-Z][a-z]/.test(core);
  }
  // The last: an acronym with one word ("PIN required", "2FA code"), but no date pattern.
  return /[A-Z][a-z]/.test(s) || /\b[a-z]{2,}\s+[a-z]{2,}\b/.test(s) || /^[A-Z0-9]*[A-Z]{2,}s?\s+(?!y+\b)[a-z]{2,}\b/.test(s);
}

// What React renders for a JSX text: lines trimmed and joined by one space.
export function cleanJsx(raw: string) {
  const lines = raw.split(/\r\n|\n|\r/);
  let last = 0;
  lines.forEach((line, i) => { if (/[^ \t]/.test(line)) last = i; });
  let out = '';
  lines.forEach((line, i) => {
    let trimmed = line.replace(/\t/g, ' ');
    if (i > 0) trimmed = trimmed.replace(/^ +/, '');
    if (i < lines.length - 1) trimmed = trimmed.replace(/ +$/, '');
    if (trimmed) out += trimmed + (i === last ? '' : ' ');
  });
  return out.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, name: string) => name[0] === '#'
    ? String.fromCodePoint(name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1)))
    : ENTITIES[name] ?? all);
}

export const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t').replace(/\u00a0/g, '\\u00a0')}'`;
const lineOf = (sf: ts.SourceFile, node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
const isLiteral = (node: ts.Node): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
const propName = (name: ts.Node) => ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : '';
const calleeName = (call: ts.CallExpression | ts.NewExpression) => { const e = call.expression; return ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : ''; };
const calleeObject = (call: ts.CallExpression | ts.NewExpression) => { const e = call.expression; return ts.isPropertyAccessExpression(e) ? (ts.isIdentifier(e.expression) ? e.expression.text : ts.isPropertyAccessExpression(e.expression) ? e.expression.name.text : '') : ''; };
const technicalAttr = (attr: ts.JsxAttribute) => { const name = attr.name.getText(); return name.startsWith('data-') || (name.startsWith('aria-') && !TEXT_ARIA.has(name)) || TECH_ATTRS.has(name); };

// A value's name in a text: the expression's last identifier.
export function nameOf(expr: ts.Expression): string {
  let name = 'value';
  if (ts.isParenthesizedExpression(expr) || ts.isNonNullExpression(expr) || ts.isAsExpression(expr)) return nameOf(expr.expression);
  if (ts.isIdentifier(expr)) name = expr.text;
  else if (ts.isPropertyAccessExpression(expr)) name = expr.name.text === 'length' ? 'count' : expr.name.text;
  else if (ts.isElementAccessExpression(expr)) name = nameOf(expr.expression).replace(/s$/, '');
  else if (ts.isCallExpression(expr)) { const callee = nameOf(expr.expression).replace(/^(format|get|to)(?=[A-Z])/, ''); name = callee[0].toLowerCase() + callee.slice(1); }
  if (/^[A-Z0-9_]+$/.test(name)) name = name.toLowerCase().replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
  return /^[A-Za-z_]\w*$/.test(name) ? name : 'value';
}

export class Names {
  private byExpr = new Map<string, string>();
  readonly values: [string, string][] = [];
  add(expr: ts.Expression, sf: ts.SourceFile) {
    const text = expr.getText(sf);
    let name = this.byExpr.get(text);
    if (!name) {
      const base = nameOf(expr);
      name = base;
      for (let i = 2; this.values.some(([taken]) => taken === name); i++) name = `${base}${i}`;
      this.byExpr.set(text, name);
      this.values.push([name, text]);
    }
    return `{${name}}`;
  }
  object() { return `{ ${this.values.map(([name, text]) => name === text ? name : `${name}: ${text}`).join(', ')} }`; }
}

const templateKey = (node: ts.TemplateExpression, sf: ts.SourceFile, names = new Names()) =>
  node.head.text + node.templateSpans.map(span => names.add(span.expression, sf) + span.literal.text).join('');

const skipLines = (source: string) => {
  const lines = new Set<number>();
  source.split('\n').forEach((line, i) => { if (line.includes('i18n-skip:')) { lines.add(i + 1); lines.add(i + 2); } });
  return lines;
};

// Why a word-like literal is not a text, or '' when it is one.
function excludedBy(node: ts.Node): string {
  const parent = node.parent;
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent) || ts.isLiteralTypeNode(parent) || ts.isComputedPropertyName(parent)) return 'technical';
  if ((ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent) || ts.isPropertySignature(parent) || ts.isEnumMember(parent)) && parent.name === node) return 'technical';
  if (ts.isElementAccessExpression(parent) && parent.argumentExpression === node) return 'technical';
  if ((ts.isBinaryExpression(parent) && COMPARE.has(parent.operatorToken.kind)) || ts.isCaseClause(parent)) return 'compared';
  if (ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword) return 'technical';
  if (ts.isArrayLiteralExpression(parent) && ts.isPropertyAccessExpression(parent.parent) && ['includes', 'indexOf'].includes(parent.parent.name.text)) return 'compared';
  for (let child: ts.Node = node, up = parent; up && !ts.isSourceFile(up); child = up, up = up.parent) {
    if (ts.isFunctionLike(up) && !ts.isTypeNode(up)) return '';
    if (ts.isTypeNode(up)) return 'technical';
    if (ts.isJsxAttribute(up)) return technicalAttr(up) ? 'technical' : '';
    if (ts.isJsxElement(up) || ts.isJsxSelfClosingElement(up)) return '';
    if (ts.isPropertyAssignment(up) && up.initializer === child && TECH_KEYS.has(propName(up.name))) return 'technical';
    if ((ts.isCallExpression(up) || ts.isNewExpression(up)) && up.arguments?.includes(child as ts.Expression)
      && (TECH_CALLS.has(calleeName(up)) || TECH_OBJECTS.has(calleeObject(up)))) return 'technical';
    if (ts.isTaggedTemplateExpression(up)) return 'technical';
  }
  return '';
}

export type Kind = 'jsx' | 'attribute' | 'string' | 'template';
export interface Place { file: string; line: number; key: string; kind: Kind; node: ts.Node }
export interface Text { key: string; english: string; form: 't' | 'tn' | 'tc' | 'rich'; file: string; line: number }
export interface Scan { file: string; places: Place[]; texts: Text[]; problems: string[]; formats: number[]; skips: number; compared: Place[] }

// The wrapper functions this file imports from the i18n module, by local name.
function wrappersOf(sf: ts.SourceFile) {
  const local = new Map<string, string>();
  for (const statement of sf.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !/(^@\/i18n|\/i18n)(\/(index|rich)(\.tsx?)?)?$/.test(statement.moduleSpecifier.text)) continue;
    const named = statement.importClause?.namedBindings;
    if (named && ts.isNamedImports(named)) for (const spec of named.elements) {
      const imported = (spec.propertyName ?? spec.name).text;
      if (WRAPPERS.has(imported)) local.set(spec.name.text, imported);
    }
  }
  return local;
}

export function scanClient(file: string, source: string, sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)): Scan {
  const scan: Scan = { file, places: [], texts: [], problems: [], formats: [], skips: 0, compared: [] };
  const skips = skipLines(source), consumed = new Set<ts.Node>(), wrappers = wrappersOf(sf);
  const dateFns = new Set<string>();
  for (const statement of sf.statements) if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text.startsWith('date-fns')) {
    const named = statement.importClause?.namedBindings;
    if (named && ts.isNamedImports(named)) for (const spec of named.elements) if ((spec.propertyName ?? spec.name).text.startsWith('format')) dateFns.add(spec.name.text);
  }
  const place = (node: ts.Node, key: string, kind: Kind) => {
    const line = lineOf(sf, node);
    if (skips.has(line)) scan.skips++;
    else scan.places.push({ file, line, key, kind, node });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && wrappers.has(node.expression.text)) {
      const form = wrappers.get(node.expression.text) as Text['form'];
      const args = node.arguments, line = lineOf(sf, node);
      const textArgs = form === 'tn' ? [args[0], args[1]] : form === 'tc' ? [args[0], args[1]] : [args[0]];
      if (textArgs.every(arg => arg && isLiteral(arg))) {
        textArgs.forEach(arg => consumed.add(arg));
        const [first, second] = textArgs.map(arg => (arg as ts.StringLiteral).text);
        scan.texts.push({ form, file, line, english: form === 'tc' ? second : first, key: form === 'tc' ? `${second} [${first}]` : first });
      } else scan.problems.push(`${file}:${line}: ${form}() needs literal texts`);
    }
    if (ts.isCallExpression(node) && ((ts.isPropertyAccessExpression(node.expression) && /^toLocale(Date|Time)?String$/.test(node.expression.name.text))
      || (ts.isIdentifier(node.expression) && dateFns.has(node.expression.text)))) scan.formats.push(lineOf(sf, node));
    if (ts.isJsxText(node)) {
      const text = cleanJsx(node.text).trim();
      if (/\p{L}/u.test(text)) place(node, text, 'jsx');
    } else if (isLiteral(node) && !consumed.has(node) && readsAsWords(node.text)) {
      const why = excludedBy(node);
      if (why === 'compared') scan.compared.push({ file, line: lineOf(sf, node), key: node.text, kind: 'string', node });
      else if (!why) place(node, node.text, ts.isJsxAttribute(node.parent) || (ts.isJsxExpression(node.parent) && ts.isJsxAttribute(node.parent.parent)) ? 'attribute' : 'string');
    } else if (ts.isTemplateExpression(node) && !ts.isTaggedTemplateExpression(node.parent)) {
      const statics = node.head.text + node.templateSpans.map(span => span.literal.text).join('');
      const words = node.head.text + node.templateSpans.map(span => 'value' + span.literal.text).join('');
      const classes = statics.split(/\s+/).filter(Boolean).every(classLike);
      if (/\p{L}/u.test(statics) && !classes && readsAsWords(words) && !excludedBy(node)) place(node, templateKey(node, sf), 'template');
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return scan;
}

const SERVER_HELPERS = new Set(['badRequest', 'unauthorized', 'forbidden', 'notFound', 'conflict', 'clientError']);
// Refusal helpers of one file or area: every sentence among their arguments.
const LOCAL_HELPERS = new Set(('fail failed invalid refuse refused failure routeError calendarErrorResponse oneChangeAtATime davError ewsError graphError syncError'
  + ' networkPolicyError attachmentError policyForbids serverFailure notSigned allowance unsupported InstanceBackupError').split(' '));
export interface ServerScan { texts: Text[]; needsMsg: Place[] }

// Server sentences: refusal helpers, `error:` fields, clientError fallbacks, msg``, s() and tr().
export function scanServer(file: string, source: string): ServerScan {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const scan: ServerScan = { texts: [], needsMsg: [] }, skips = skipLines(source);
  // words: false takes any literal; 'only' also leaves a template that is no sentence (a code built from a value).
  const sink = (expr: ts.Expression | undefined, words: boolean | 'only' = true): void => {
    if (!expr || skips.has(lineOf(sf, expr))) return;
    if (ts.isParenthesizedExpression(expr)) return sink(expr.expression, words);
    if (ts.isConditionalExpression(expr)) { sink(expr.whenTrue, words); return sink(expr.whenFalse, words); }
    if (ts.isBinaryExpression(expr) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(expr.operatorToken.kind)) return sink(expr.right, words);
    if (isLiteral(expr) && (!words || readsAsWords(expr.text))) scan.texts.push({ key: expr.text, english: expr.text, form: 't', file, line: lineOf(sf, expr) });
    else if (ts.isTemplateExpression(expr) && (words !== 'only' || readsAsWords(expr.head.text + expr.templateSpans.map(span => 'value' + span.literal.text).join('')))) scan.needsMsg.push({ file, line: lineOf(sf, expr), key: templateKey(expr, sf), kind: 'template', node: expr });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const name = calleeName(node), args = node.arguments ?? [];
      if (SERVER_HELPERS.has(name)) sink(args[1]);
      else if (LOCAL_HELPERS.has(name)) args.forEach(arg => sink(arg, 'only'));
      else if (ts.isNewExpression(node) && name === 'ApiError') sink(args[2]);
      else if (ts.isCallExpression(node) && name === 's') sink(args[0], false);
      else if (ts.isCallExpression(node) && name === 'tr') sink(args[1], false);
    } else if (ts.isPropertyAssignment(node) && propName(node.name) === 'error') sink(node.initializer);
    else if (ts.isTaggedTemplateExpression(node) && ts.isIdentifier(node.tag) && node.tag.text === 'msg' && !skips.has(lineOf(sf, node))) {
      const t = node.template;
      const key = ts.isNoSubstitutionTemplateLiteral(t) ? t.text : t.head.text + t.templateSpans.map((span, i) => `{${i}}${span.literal.text}`).join('');
      scan.texts.push({ key, english: key, form: 't', file, line: lineOf(sf, node) });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return scan;
}

function walk(root: string, dir: string, test: (file: string) => boolean, out: string[] = []) {
  const full = path.join(root, dir);
  if (!fs.existsSync(full)) return out;
  for (const entry of fs.readdirSync(full, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
    const file = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) { if (!['node_modules', 'dist', 'test', 'tests'].includes(entry.name)) walk(root, file, test, out); }
    else if (test(file)) out.push(file);
  }
  return out;
}
const isSource = (file: string) => /\.tsx?$/.test(file) && !/\.(test|spec)\.tsx?$|\.d\.ts$/.test(file);
export const clientFiles = (root: string) => walk(root, 'src', isSource).filter(file => !file.startsWith('src/i18n/'));
// The catalogue itself, and two files that speak to no person: route declarations checked at start, and the restore command.
export const serverFiles = (root: string) => walk(root, 'api/src', isSource).filter(file => !/^api\/src\/(i18n\/|http\/route\.ts$|instance-restore\.ts$)/.test(file));

export type Entry = string | [string, string];
export interface Catalogue { file: string; area: string; entries: Map<string, Entry>; before: string; after: string; problems: string[] }

export function readCatalogue(root: string, file: string, area: string): Catalogue {
  // Both sides of a merge conflict are read (the parser would skip one), so sync keeps every German entry.
  const source = (fs.existsSync(path.join(root, file)) ? fs.readFileSync(path.join(root, file), 'utf8') : '')
    .replace(/^\|{7}[^\n]*\n[\s\S]*?(?=^={7}$)/gm, '').replace(/^(<{7}|={7}|>{7})[^\n]*\n/gm, '');
  const catalogue: Catalogue = { file, area, entries: new Map(), before: '', after: '', problems: [] };
  if (!source) return catalogue;
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let object: ts.ObjectLiteralExpression | undefined;
  const find = (node: ts.Node): void => { if (!object && ts.isObjectLiteralExpression(node)) object = node; else if (!object) ts.forEachChild(node, find); };
  find(sf);
  if (!object) { catalogue.problems.push(`${file}: no catalogue object`); return catalogue; }
  catalogue.before = source.slice(0, object.getStart(sf));
  catalogue.after = source.slice(object.end);
  for (const property of object.properties) {
    let value: ts.Expression | undefined = ts.isPropertyAssignment(property) ? property.initializer : undefined;
    while (value && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))) value = value.expression;
    const key = property.name && propName(property.name);
    const line = lineOf(sf, property);
    if (!key || !value) catalogue.problems.push(`${file}:${line}: cannot read this entry`);
    else if (catalogue.entries.has(key)) { if (!isLiteral(value) || catalogue.entries.get(key) !== value.text) catalogue.problems.push(`${file}:${line}: ${quote(key)} is there twice`); }
    else if (isLiteral(value)) catalogue.entries.set(key, value.text);
    else if (ts.isArrayLiteralExpression(value) && value.elements.length === 2 && value.elements.every(isLiteral)) catalogue.entries.set(key, value.elements.map(e => (e as ts.StringLiteral).text) as [string, string]);
    else catalogue.problems.push(`${file}:${line}: ${quote(key)} is neither a text nor [one, other]`);
  }
  return catalogue;
}

const clientCatalogues = (root: string) => walk(root, CLIENT_CATALOGUE, file => file.endsWith('.ts') && !file.endsWith('/index.ts'))
  .map(file => readCatalogue(root, file, path.basename(file, '.ts')));

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
const tags = (s: string) => [...s.matchAll(/<\/?([A-Za-z][\w-]*)>/g)].map(m => m[0]).sort().join(',');
const androidFormats = (s: string) => [...s.matchAll(/%(\d+\$)?[sdf]/g)].map(m => m[0]).sort().join(',');

function entryProblems(where: string, key: string, english: string, entry: Entry, form: Text['form'] | undefined) {
  const problems: string[] = [];
  const forms = Array.isArray(entry) ? entry : [entry];
  if (form === 'tn' && !Array.isArray(entry)) problems.push(`${where}: ${quote(key)} is a tn() text and needs [one, other]`);
  if (form && form !== 'tn' && Array.isArray(entry)) problems.push(`${where}: ${quote(key)} is not a tn() text and needs one German text`);
  if (forms.every(german => german === '')) return problems;
  for (const german of forms) {
    if (placeholders(german) !== placeholders(english)) problems.push(`${where}: values differ: ${quote(english)} -> ${quote(german)}`);
    if (tags(german) !== tags(english)) problems.push(`${where}: tags differ: ${quote(english)} -> ${quote(german)}`);
  }
  return problems;
}
const hasGerman = (entry: Entry | undefined) => entry !== undefined && (Array.isArray(entry) ? entry.every(Boolean) : entry !== '');

interface Usage { text: Text; areas: Set<string>; first: string }
function usages(texts: Text[], pending: Set<string>) {
  const used = new Map<string, Usage>();
  for (const text of texts) {
    const area = areaOf(text.file);
    const usage = used.get(text.key) ?? { text, areas: new Set(), first: area };
    if (pending.has(usage.first) && !pending.has(area)) usage.first = area;
    usage.areas.add(area);
    used.set(text.key, usage);
  }
  return used;
}

const read = (root: string, file: string) => fs.readFileSync(path.join(root, file), 'utf8');
export function scanTree(root: string) {
  const client = clientFiles(root).map(file => scanClient(file, read(root, file)));
  const server = serverFiles(root).map(file => scanServer(file, read(root, file)));
  return { client, server, texts: client.flatMap(s => s.texts), serverTexts: server.flatMap(s => s.texts) };
}

export function check(root: string, pending: Set<string> = PENDING) {
  const tree = scanTree(root), problems: string[] = [];
  for (const scan of tree.client) {
    problems.push(...scan.problems);
    if (pending.has(areaOf(scan.file))) continue;
    for (const p of scan.places) if (!KNOWN.has(p.key)) problems.push(`${p.file}:${p.line}: text outside t(): ${quote(p.key)}`);
    for (const line of scan.formats) problems.push(`${scan.file}:${line}: format dates and numbers with src/i18n/format.ts`);
  }
  const catalogues = clientCatalogues(root);
  problems.push(...catalogueProblems(catalogues, usages(tree.texts, pending), pending, area => AREAS.includes(area)));
  if (!pending.has('server')) {
    for (const p of tree.server.flatMap(s => s.needsMsg)) problems.push(`${p.file}:${p.line}: a refusal with values needs msg\`\`: ${quote(p.key)}`);
    const server = readCatalogue(root, SERVER_CATALOGUE, 'server');
    problems.push(...catalogueProblems([server], usages(tree.serverTexts, new Set()), new Set(), () => true));
  }
  if (!pending.has('android')) problems.push(...androidProblems(root));
  return { problems, skips: tree.client.reduce((sum, s) => sum + s.skips, 0), texts: tree.texts.length };
}

function catalogueProblems(catalogues: Catalogue[], used: Map<string, Usage>, pending: Set<string>, known: (area: string) => boolean) {
  const problems: string[] = [], german = new Map<string, [Entry, Catalogue]>();
  for (const catalogue of catalogues) {
    problems.push(...catalogue.problems);
    if (!known(catalogue.area)) problems.push(`${catalogue.file}: no area is called ${catalogue.area}`);
    for (const [key, entry] of catalogue.entries) {
      const other = german.get(key);
      if (other) problems.push(`${catalogue.file}: ${quote(key)} is also in ${other[1].file}`);
      german.set(key, [entry, catalogue]);
      const usage = used.get(key);
      if (!usage && !pending.has(catalogue.area)) problems.push(`${catalogue.file}: no text uses ${quote(key)}`);
      problems.push(...entryProblems(catalogue.file, key, usage?.text.english ?? key.replace(/ \[[^\]]*\]$/, ''), entry, usage?.text.form));
    }
  }
  for (const [key, usage] of used) {
    const missing = [...usage.areas].filter(area => !pending.has(area));
    if (missing.length && !hasGerman(german.get(key)?.[0])) problems.push(`${usage.text.file}:${usage.text.line}: no German for ${quote(key)}`);
  }
  return problems;
}

function androidStrings(root: string, dir: string) {
  const file = path.join(root, ANDROID, dir, 'strings.xml');
  const strings = new Map<string, string>();
  if (fs.existsSync(file)) for (const m of fs.readFileSync(file, 'utf8').matchAll(/<(string|plurals|string-array)\s+name="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/g)) {
    if (!/translatable="false"/.test(m[3])) strings.set(m[2], m[4]);
  }
  return strings;
}
function androidProblems(root: string) {
  const english = androidStrings(root, 'values'), german = androidStrings(root, 'values-de'), problems: string[] = [];
  for (const [name, text] of english) {
    if (!german.has(name)) problems.push(`${ANDROID}/values-de/strings.xml: no German for ${name}`);
    else if (androidFormats(german.get(name)!) !== androidFormats(text)) problems.push(`${ANDROID}/values-de/strings.xml: values differ in ${name}`);
  }
  for (const name of german.keys()) if (!english.has(name)) problems.push(`${ANDROID}/values-de/strings.xml: ${name} is not in values/strings.xml`);
  return problems;
}

const renderEntry = (key: string, entry: Entry) => `  ${quote(key)}: ${Array.isArray(entry) ? `[${entry.map(quote).join(', ')}]` : quote(entry)},`;
const byKey = (a: [string, Entry], b: [string, Entry]) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
function writeCatalogue(root: string, catalogue: Catalogue, entries: [string, Entry][], header: string) {
  const body = entries.length ? `{\n${entries.sort(byKey).map(([k, v]) => renderEntry(k, v)).join('\n')}\n}` : '{}';
  const text = catalogue.before || catalogue.after ? catalogue.before + body + catalogue.after : `${header}\nexport default ${body};\n`;
  fs.mkdirSync(path.dirname(path.join(root, catalogue.file)), { recursive: true });
  fs.writeFileSync(path.join(root, catalogue.file), text);
}

// Keeps every German entry that a text uses, adds the texts that need German
// under the area of their first place, drops the rest, sorted by the English.
export function sync(root: string, pending: Set<string> = PENDING) {
  const tree = scanTree(root), written: string[] = [];
  const catalogues = clientCatalogues(root);
  const server = readCatalogue(root, SERVER_CATALOGUE, 'server');
  // Rewriting a catalogue it cannot fully read would drop German; the person settles it first.
  const unreadable = [...catalogues, server].flatMap(c => c.problems);
  if (unreadable.length) throw new Error(`sync wrote nothing:\n${unreadable.join('\n')}`);
  const german = new Map(catalogues.flatMap(c => [...c.entries]));
  const byArea = new Map<string, [string, Entry][]>();
  for (const [key, usage] of usages(tree.texts, pending)) {
    const entry = german.get(key) ?? ([...usage.areas].some(area => !pending.has(area)) ? (usage.text.form === 'tn' ? ['', ''] as [string, string] : '') : undefined);
    if (entry !== undefined) byArea.set(usage.first, [...byArea.get(usage.first) ?? [], [key, entry]]);
  }
  for (const area of AREAS) {
    const file = `${CLIENT_CATALOGUE}/${area}.ts`;
    const existing = catalogues.find(c => c.file === file);
    if (!existing && !byArea.has(area)) continue;
    writeCatalogue(root, existing ?? readCatalogue(root, file, area), byArea.get(area) ?? [], `// German of the ${area} area, keyed by the English text. \`node scripts/i18n.mts sync\` keeps it in order.`);
    written.push(file);
  }
  if (server.before || !pending.has('server')) {
    const entries = new Map<string, Entry>();
    for (const text of tree.serverTexts) { const entry = server.entries.get(text.key) ?? (pending.has('server') ? undefined : ''); if (entry !== undefined) entries.set(text.key, entry); }
    writeCatalogue(root, server, [...entries], '// German of the server sentences, keyed by the English text (msg`` patterns with {0}). `node scripts/i18n.mts sync` keeps it in order.');
    written.push(SERVER_CATALOGUE);
  }
  return written;
}

const lineOfPos = (source: string, pos: number) => source.slice(0, pos).split('\n').length;

// Wraps the texts check would find, using the type checker to join a JSX
// sentence with its string and number values. Returns what needs a hand.
export function extract(root: string, files: string[]) {
  const configFile = path.join(root, 'tsconfig.app.json');
  const options: ts.CompilerOptions = fs.existsSync(configFile)
    ? ts.parseJsonConfigFileContent(ts.readConfigFile(configFile, ts.sys.readFile).config, ts.sys, root).options
    : { jsx: ts.JsxEmit.ReactJSX, strict: true, noEmit: true };
  const program = ts.createProgram(files.map(file => path.join(root, file)), options);
  const checker = program.getTypeChecker(), hand: string[] = [], changed: string[] = [];
  for (const file of files) {
    const sf = program.getSourceFile(path.join(root, file))!, source = sf.text;
    const scan = scanClient(file, source, sf);
    const texts = new Set(scan.places.map(p => p.node));
    const edits: { start: number; end: number; text: string }[] = [], inSentence = new Set<ts.Node>();
    const note = (node: ts.Node, why: string) => hand.push(`${file}:${lineOf(sf, node)}: ${why}`);
    const textual = (type: ts.Type): boolean => type.isUnion() ? type.types.every(textual) : !!(type.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BigIntLike));
    const holdsText = (node: ts.Node): boolean => texts.has(node) || !!ts.forEachChild(node, holdsText);
    const pluralish = (node: ts.Node): boolean => (ts.isConditionalExpression(node) && /[!=]==?\s*1\b|\b1\s*[!=]==?|[<>]=?\s*1\b/.test(node.condition.getText(sf)))
      || (ts.isCallExpression(node) && nameOf(node.expression) === 'plural') || !!ts.forEachChild(node, pluralish);
    const shadowed = (node: ts.Node) => checker.getSymbolsInScope(node, ts.SymbolFlags.Value).some(symbol => symbol.name === 't'
      && !symbol.declarations?.some(d => ts.isImportSpecifier(d) && /i18n/.test((d.parent.parent.parent as ts.ImportDeclaration).moduleSpecifier.getText(sf))));
    const why = (node: ts.Node): string => {
      if (shadowed(node)) return 'a local `t` hides the import';
      for (let child: ts.Node = node, up = node.parent; up && !ts.isSourceFile(up) && !ts.isFunctionLike(up); child = up, up = up.parent) {
        if (ts.isBinaryExpression(up) && up.operatorToken.kind === ts.SyntaxKind.PlusToken) return 'a concatenation: make it one sentence';
        if (ts.isConditionalExpression(up) && child !== up.condition && pluralish(up)) return 'a plural: use tn()';
        if (ts.isCallExpression(up) && ts.isObjectLiteralExpression(child) && /(^|\.)(api\w*|fetch|post|put|patch|request|mutate|mutateAsync)$/i.test(up.expression.getText(sf))) return 'sent to the server: check that it is shown';
        if (ts.isJsxAttribute(up) || ts.isJsxElement(up)) break;
      }
      return '';
    };
    // JSX children: runs of text and string or number values between elements.
    const visitJsx = (children: ts.NodeArray<ts.JsxChild>) => {
      const runs: ts.JsxChild[][] = [[]];
      for (const child of children) {
        const value = ts.isJsxExpression(child) && child.expression && !holdsText(child.expression) && textual(checker.getTypeAtLocation(child.expression));
        if (ts.isJsxText(child) || value) runs[runs.length - 1].push(child); else runs.push([]);
      }
      const worded = runs.filter(run => run.some(c => ts.isJsxText(c) && texts.has(c)));
      if (worded.length > 1) {
        // The words of an inline element belong to the sentence around it.
        for (const child of children) if (ts.isJsxElement(child) && child.children.every(c => ts.isJsxText(c) || ts.isJsxExpression(c))) inSentence.add(child);
        note(worded[0][0], 'a sentence with elements inside: use rich() or split it');
        return;
      }
      for (const run of worded) {
        if (run.some(c => ts.isJsxExpression(c) && pluralish(c))) { note(run[0], 'a plural: use tn()'); continue; }
        const reason = why(run[0]);
        if (reason) { note(run[0], reason); continue; }
        const blank = (c: ts.JsxChild) => ts.isJsxText(c) && !/\S/.test(c.text);
        while (blank(run[0])) run.shift();
        while (blank(run[run.length - 1])) run.pop();
        const names = new Names();
        const key = run.map(c => ts.isJsxText(c) ? cleanJsx(c.text) : names.add((c as ts.JsxExpression).expression!, sf)).join('');
        const first = run[0], last = run[run.length - 1];
        const start = ts.isJsxText(first) ? first.pos + (first.text.length - first.text.trimStart().length) : first.getStart(sf);
        const end = ts.isJsxText(last) ? last.end - (last.text.length - last.text.trimEnd().length) : last.end;
        edits.push({ start, end, text: `{t(${quote(key.trim())}${names.values.length ? `, ${names.object()}` : ''})}` });
      }
    };
    const visit = (node: ts.Node): void => {
      if (inSentence.has(node)) return;
      if (ts.isConditionalExpression(node) && pluralish(node) && [node.whenTrue, node.whenFalse].some(e => isLiteral(e) && /\p{L}/u.test(e.text))) note(node, 'a plural: use tn()');
      if (ts.isJsxElement(node) || ts.isJsxFragment(node)) visitJsx(node.children);
      else if (texts.has(node) && !ts.isJsxText(node)) {
        const reason = why(node);
        if (reason) note(node, reason);
        else if (ts.isTemplateExpression(node)) {
          if (node.templateSpans.some(span => holdsText(span.expression))) note(node, 'a text inside a text: wrap it by hand');
          else { const names = new Names(); const key = templateKey(node, sf, names); edits.push({ start: node.getStart(sf), end: node.end, text: `t(${quote(key)}, ${names.object()})` }); }
        } else {
          const literal = node as ts.StringLiteral;
          const call = `t(${quote(literal.text)})`;
          edits.push({ start: literal.getStart(sf), end: literal.end, text: ts.isJsxAttribute(literal.parent) ? `{${call}}` : call });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    for (const p of scan.compared) note(p.node, `compared, left as it is: ${quote(p.key)}`);
    if (!edits.length) continue;
    // The import is one more edit on the original positions, applied with the wraps.
    if (!wrappersOf(sf).has('t')) {
      const imports = sf.statements.filter(ts.isImportDeclaration);
      const existing = imports.find(i => ts.isStringLiteral(i.moduleSpecifier) && i.moduleSpecifier.text === '@/i18n' && i.importClause?.namedBindings && ts.isNamedImports(i.importClause.namedBindings));
      if (existing) {
        const named = existing.importClause!.namedBindings as ts.NamedImports;
        const at = named.elements.length ? named.elements[0].getStart(sf) : named.getStart(sf) + 1;
        edits.push({ start: at, end: at, text: named.elements.length ? 't, ' : ' t ' });
      } else {
        const at = imports.length ? imports[imports.length - 1].end : 0;
        edits.push({ start: at, end: at, text: `${at ? '\n' : ''}import { t } from '@/i18n';${at ? '' : '\n'}` });
      }
    }
    let out = source;
    for (const edit of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
    fs.writeFileSync(path.join(root, file), out);
    changed.push(`${file}: ${edits.length} wrapped`);
  }
  return { hand: [...new Set(hand)], changed };
}

const filesIn = (root: string, paths: string[]) => paths.flatMap(p => {
  const rel = path.relative(root, path.resolve(p)).split(path.sep).join('/');
  return fs.statSync(path.join(root, rel)).isDirectory() ? walk(root, rel, isSource) : [rel];
}).filter(file => !file.startsWith('src/i18n/'));

// English literals of <base> that are no t() text now, and t() texts now that <base> did not have.
export function compare(root: string, base: string, paths: string[]) {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  const rels = paths.map(p => path.relative(root, path.resolve(p)).split(path.sep).join('/') || '.');
  const before = new Set<string>(), now = new Set<string>();
  for (const file of git('ls-tree', '-r', '--name-only', base, '--', ...rels).split('\n').filter(f => isSource(f) && !f.startsWith('src/i18n/'))) {
    for (const p of scanClient(file, git('show', `${base}:${file}`)).places) before.add(p.key);
  }
  for (const file of filesIn(root, paths)) {
    const scan = scanClient(file, read(root, file));
    for (const text of scan.texts) now.add(text.english);
    for (const p of scan.places) now.add(`(still a literal) ${p.key}`);
  }
  return { gone: [...before].filter(k => !now.has(k)).sort(), added: [...now].filter(k => !before.has(k)).sort() };
}

const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x ^= x + Math.imul(x ^ (x >>> 7), 61 | x); return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32; };

export function report(root: string, options: { shared?: boolean; sample?: number; seed?: number } = {}) {
  const tree = scanTree(root), lines: string[] = [];
  const german = new Map(clientCatalogues(root).flatMap(c => [...c.entries]));
  const rows = new Map(AREAS.map(area => [area, { jsx: 0, attribute: 0, string: 0, template: 0, wrapped: 0, keys: new Set<string>() }]));
  const all = tree.client.flatMap(s => [...s.places.map(p => ({ key: p.key, at: `${p.file}:${p.line}`, file: p.file })), ...s.texts.map(t => ({ key: t.key, at: `${t.file}:${t.line}`, file: t.file }))]);
  for (const scan of tree.client) {
    for (const p of scan.places) { const row = rows.get(areaOf(p.file))!; row[p.kind]++; row.keys.add(p.key); }
    for (const t of scan.texts) { const row = rows.get(areaOf(t.file))!; row.wrapped++; row.keys.add(t.key); }
  }
  const pad = (cells: (string | number)[]) => cells.map((c, i) => i ? String(c).padStart(10) : String(c).padEnd(13)).join('');
  lines.push(pad(['area', 'jsx', 'attribute', 'string', 'template', 'literals', 'wrapped', 'texts', 'pending']));
  const total = { jsx: 0, attribute: 0, string: 0, template: 0, wrapped: 0 };
  for (const [area, row] of rows) {
    for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += row[k];
    lines.push(pad([area, row.jsx, row.attribute, row.string, row.template, row.jsx + row.attribute + row.string + row.template, row.wrapped, row.keys.size, PENDING.has(area) ? 'yes' : 'no']));
  }
  lines.push(pad(['total', total.jsx, total.attribute, total.string, total.template, total.jsx + total.attribute + total.string + total.template, total.wrapped, new Set(all.map(a => a.key)).size, '']));
  const needsMsg = tree.server.flatMap(s => s.needsMsg).length;
  lines.push(`server: ${tree.serverTexts.length} sentences (${new Set(tree.serverTexts.map(t => t.key)).size} different), ${needsMsg} refusals with values${PENDING.has('server') ? ', pending' : ''}`);
  lines.push(`android: ${androidStrings(root, 'values').size} strings, ${androidStrings(root, 'values-de').size} German${PENDING.has('android') ? ', pending' : ''}`);
  const placesOf = new Map<string, string[]>();
  for (const a of all) placesOf.set(a.key, [...placesOf.get(a.key) ?? [], a.at]);
  if (options.shared) {
    lines.push('', 'Short texts in more than one place:');
    for (const [key, at] of [...placesOf].filter(([key, at]) => at.length > 1 && key.split(/\s+/).length <= 2).sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))) {
      lines.push(`${quote(key)} ×${at.length}`, ...at.map(a => `    ${a}`));
    }
  }
  if (options.sample) {
    const next = random(options.seed ?? Date.now()), keys = [...placesOf.keys()];
    lines.push('', `Sample of ${Math.min(options.sample, keys.length)}:`);
    for (let i = 0; i < options.sample && keys.length; i++) {
      const [key] = keys.splice(Math.floor(next() * keys.length), 1);
      const entry = german.get(key);
      lines.push(`${quote(key)} -> ${entry === undefined ? '(no German)' : Array.isArray(entry) ? `[${entry.map(quote).join(', ')}]` : quote(entry)}`, ...placesOf.get(key)!.map(a => `    ${a}`));
    }
  }
  return { lines, total: total.jsx + total.attribute + total.string + total.template };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(import.meta.dirname, '..');
  const [command, ...args] = process.argv.slice(2);
  const flag = (name: string) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
  if (command === 'check') {
    const { problems, skips, texts } = check(root);
    for (const problem of problems) console.error(problem);
    console.log(`i18n check: ${texts} texts, ${skips} skipped places, ${problems.length} problems; pending: ${[...PENDING].join(', ') || 'none'}`);
    process.exitCode = problems.length ? 1 : 0;
  } else if (command === 'extract' && args.length) {
    const { hand, changed } = extract(root, filesIn(root, args));
    console.log([...changed, ...(hand.length ? ['', 'Needs a hand:', ...hand] : [])].join('\n') || 'nothing to wrap');
  } else if (command === 'sync') console.log(sync(root).map(file => `wrote ${file}`).join('\n') || 'no catalogue to write');
  else if (command === 'compare' && args.length >= 2) {
    const { gone, added } = compare(root, args[0], args.slice(1));
    console.log([...gone.map(k => `- ${quote(k)}`), ...added.map(k => `+ ${quote(k)}`)].join('\n') || 'no difference');
  } else if (command === 'report') {
    const sample = flag('--sample'), seed = flag('--seed');
    console.log(report(root, { shared: args.includes('--shared'), sample: sample ? Number(sample) : undefined, seed: seed ? Number(seed) : undefined }).lines.join('\n'));
  } else {
    console.error('usage: node scripts/i18n.mts check | extract <paths> | sync | compare <base> <paths> | report [--shared] [--sample N] [--seed S]');
    process.exitCode = 2;
  }
}
