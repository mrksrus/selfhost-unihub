/**
 * An email link (RFC 6068, `mailto:`) as UniHub's composer takes it: to, cc,
 * bcc, subject and body, as plain text. Other headers (attachments among
 * them) are ignored; the composer only opens, nothing is sent by itself.
 * The same rules as the Android app's Mailto.kt.
 */
export interface MailtoFields { to: string[]; cc: string[]; bcc: string[]; subject: string; body: string }

// Bounds the composer's address: opened in a new tab it goes to Nginx, whose request line is 8 KB by default.
const MAX_PATH = 6_000;

// In a mailto link "+" is itself, not a space; a broken escape stays as written.
function decode(text: string) {
  try { return decodeURIComponent(text); } catch { return text; }
}

const addresses = (text: string) => text.split(',').map(address => address.trim()).filter(Boolean);

/** The link's fields, or null when it is not a mailto link. */
export function parseMailto(link: string): MailtoFields | null {
  if (!/^mailto:/i.test(link)) return null;
  // Half of a surrogate pair cannot be encoded again: composePath would throw.
  const rest = link.replace(/\p{Cs}/gu, '\ufffd').slice('mailto:'.length).split('#')[0];
  const query = rest.indexOf('?');
  const mail: MailtoFields = { to: addresses(decode(query < 0 ? rest : rest.slice(0, query))), cc: [], bcc: [], subject: '', body: '' };
  for (const pair of query < 0 ? [] : rest.slice(query + 1).split('&')) {
    const equals = pair.indexOf('=');
    const name = decode(equals < 0 ? pair : pair.slice(0, equals)).toLowerCase();
    const value = equals < 0 ? '' : decode(pair.slice(equals + 1));
    if (name === 'to' || name === 'cc' || name === 'bcc') mail[name].push(...addresses(value));
    else if ((name === 'subject' || name === 'body') && !mail[name]) mail[name] = value;
  }
  return mail;
}

/** The composer's page for `mail`: `/mail?action=compose&to=…`, every value encoded; `returnTo` is where closing it goes. */
export function composePath(mail: MailtoFields, returnTo?: string) {
  const line = (text: string) => text.replace(/[\r\n]+/g, ' ').trim();
  const fields: [string, string][] = [
    ['returnTo', returnTo ?? ''],
    ['to', mail.to.map(line).join(', ')],
    ['cc', mail.cc.map(line).join(', ')],
    ['bcc', mail.bcc.map(line).join(', ')],
    ['subject', line(mail.subject)],
    ['body', mail.body.replace(/\r\n/g, '\n')],
  ];
  let path = '/mail?action=compose';
  for (const [name, value] of fields) {
    // Code points, so a cut never splits a surrogate pair.
    let text = [...value];
    let encoded = encodeURIComponent(value);
    const room = MAX_PATH - path.length - name.length - 2;
    // A field too long for what is left keeps its start; the body is last, so it is the one cut.
    while (encoded.length > room && text.length) {
      text = text.slice(0, Math.max(0, Math.min(text.length - 1, Math.floor(text.length * room / encoded.length))));
      encoded = encodeURIComponent(text.join(''));
    }
    if (text.length) path += `&${name}=${encoded}`;
  }
  return path;
}
