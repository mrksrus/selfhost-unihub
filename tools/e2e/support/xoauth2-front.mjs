import net from 'node:net';
import tls from 'node:tls';

// GreenMail has no XOAUTH2. These fronts take a sign-in token as Microsoft's
// IMAP (implicit TLS) and SMTP (STARTTLS) do, refuse one `check` does not
// accept, and log in to GreenMail with the mailbox's password in its place.
// Only the lines before the login are read; after it bytes pass unchanged.

function relay(client, server, login, rewriteReply = (text) => text) {
  let buffer = '', authed = false;
  server.on('data', (chunk) => client.write(authed ? chunk : Buffer.from(rewriteReply(chunk.toString('latin1')), 'latin1')));
  client.on('data', (chunk) => {
    if (authed) return server.write(chunk);
    buffer += chunk.toString('latin1');
    for (let at; !authed && (at = buffer.indexOf('\n')) >= 0;) {
      const line = buffer.slice(0, at + 1);
      buffer = buffer.slice(at + 1);
      const replaced = login(line); // undefined: pass the line on; null: refused and answered
      if (replaced === undefined) server.write(line, 'latin1');
      else if (replaced) { authed = true; server.write(replaced + buffer, 'latin1'); buffer = ''; }
    }
  });
  const close = () => { client.destroy(); server.destroy(); };
  for (const socket of [client, server]) socket.on('close', close).on('error', close);
}

// XOAUTH2's initial response: "user=<name>\x01auth=Bearer <token>\x01\x01".
function signedIn(response, check) {
  const [user = '', auth = ''] = Buffer.from(response, 'base64').toString('utf8').split('\x01');
  const name = user.replace(/^user=/, '');
  return check(name, auth.replace(/^auth=Bearer /, '')) ? name : null;
}

/** Starts both fronts on `host`; GreenMail listens there on `imapsPort` and `smtpsPort`. */
export function startFronts({ host, imapPort, smtpPort, imapsPort, smtpsPort, key, cert, ca, password, check }) {
  const greenmail = (port) => tls.connect({ host, port, ca });
  tls.createServer({ key, cert }, (client) => {
    relay(client, greenmail(imapsPort), (line) => {
      const auth = /^(\S+) AUTHENTICATE XOAUTH2 (\S+)\r?\n$/i.exec(line);
      if (!auth) return undefined;
      const name = signedIn(auth[2], check);
      if (name) return `${auth[1]} LOGIN "${name}" "${password}"\r\n`;
      client.write(`${auth[1]} NO AUTHENTICATE failed.\r\n`);
      return null;
    }, (text) => text.replace(/CAPABILITY IMAP4rev1/g, '$& AUTH=XOAUTH2'));
  }).listen(imapPort, host);

  net.createServer((plain) => {
    const server = greenmail(smtpsPort);
    server.on('error', () => plain.destroy());
    server.once('data', () => {
      plain.write('220 made-up Microsoft ESMTP\r\n');
      const commands = (chunk) => {
        for (const line of chunk.toString('latin1').split(/\r?\n/).filter(Boolean)) {
          if (/^(EHLO|HELO) /i.test(line)) plain.write('250-made-up Microsoft\r\n250 STARTTLS\r\n');
          else if (/^QUIT/i.test(line)) plain.end('221 2.0.0 Bye\r\n');
          else if (!/^STARTTLS$/i.test(line)) plain.write('530 5.7.0 Must issue a STARTTLS command first\r\n');
          else {
            plain.off('data', commands);
            plain.write('220 2.0.0 Ready to start TLS\r\n');
            const client = new tls.TLSSocket(plain, { isServer: true, key, cert });
            // GreenMail's greeting went to this front; the client's EHLO after TLS goes to GreenMail.
            relay(client, server, (command) => {
              const auth = /^AUTH XOAUTH2 (\S+)\r?\n$/i.exec(command);
              if (!auth) return undefined;
              const name = signedIn(auth[1], check);
              if (name) return `AUTH PLAIN ${Buffer.from(`\0${name}\0${password}`).toString('base64')}\r\n`;
              client.write('535 5.7.3 Authentication unsuccessful\r\n');
              return null;
            });
            return;
          }
        }
      };
      plain.on('data', commands);
    });
    plain.on('error', () => server.destroy());
  }).listen(smtpPort, host);
}
