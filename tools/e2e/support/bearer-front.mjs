import https from 'node:https';

// Google's CalDAV takes a sign-in token, Radicale a name and a password. This
// front refuses a token `holder` does not know with 401 and passes the request
// on to Radicale as the token's holder. Google's principal address
// /caldav/v2/<address>/user is Radicale's /<address>/; Radicale's own links follow.

/** Starts the front on `host`:`port`; `target` is Radicale's origin. */
export function startBearerFront({ host, port, key, cert, ca, target, password, holder }) {
  https.createServer({ key, cert }, (req, res) => {
    const name = holder(/^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1]);
    if (!name) return req.resume().on('end', () => res.writeHead(401, { 'www-authenticate': 'Bearer realm="made-up Google"' }).end());
    const path = req.url.replace(/^\/caldav\/v2\/([^/]+)\/user\/?/, '/$1/');
    const login = `Basic ${Buffer.from(`${name}:${password}`).toString('base64')}`;
    const upstream = https.request(new URL(path, target), { method: req.method, ca, headers: { ...req.headers, host: new URL(target).host, authorization: login } },
      (answer) => { res.writeHead(answer.statusCode, answer.headers); answer.pipe(res); });
    upstream.on('error', () => res.headersSent ? res.destroy() : res.writeHead(502).end());
    req.pipe(upstream);
  }).listen(port, host);
}
