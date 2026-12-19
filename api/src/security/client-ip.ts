import type { IncomingMessage } from 'node:http';
import net from 'node:net';
import { TRUST_PROXY_HEADERS, TRUSTED_PROXY_CIDRS } from '../config';

function normalizeIp(value: unknown) {
  const input = String(value || '').trim();
  const family = net.isIP(input);
  if (family === 4) return input;
  if (family !== 6 || input.includes('%')) return null;
  const normalized = new URL(`http://[${input}]/`).hostname.slice(1, -1);
  const mapped = normalized.match(/^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/);
  if (mapped) {
    const high = parseInt(mapped[1], 16), low = parseInt(mapped[2], 16);
    return [high >>> 8, high & 255, low >>> 8, low & 255].join('.');
  }
  return normalized;
}

/** The network of an address as CIDR text: IPv4 /24, IPv6 /64; null for anything else. */
function networkOf(value: unknown): string | null {
  const ip = normalizeIp(value);
  if (!ip) return null;
  if (net.isIP(ip) === 4) return `${ip.split('.').slice(0, 3).join('.')}.0/24`;
  // Expanded to eight groups, so the first four are the /64 whatever the shorthand.
  const [head, tail = ''] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  return normalizeIp(`${groups.slice(0, 4).join(':')}::`) + '/64';
}

/** An address or CIDR as family and prefix length; throws for anything else. */
function parseCidr(value: unknown) {
  const parts = String(value).trim().split('/');
  const family = net.isIP(parts[0]);
  const bits = family === 4 ? 32 : 128;
  const prefix = parts.length === 1 ? bits : Number(parts[1]);
  if (!family || parts.length > 2 || parts[1] === '' || !Number.isInteger(prefix) || prefix < 0 || prefix > bits) {
    throw new Error('TRUSTED_PROXY_CIDRS must contain valid IP addresses or CIDRs');
  }
  return { address: parts[0], prefix, family: family === 4 ? 'ipv4' as const : 'ipv6' as const };
}

/** Whether an address lies in one of the ranges. */
function rangeMatcher(cidrs: readonly string[]) {
  const list = new net.BlockList();
  for (const value of cidrs) { const { address, prefix, family } = parseCidr(value); list.addSubnet(address, prefix, family); }
  return (ip: string) => !!net.isIP(ip) && list.check(ip, net.isIP(ip) === 4 ? 'ipv4' : 'ipv6');
}

function createClientIpResolver({ trustProxyHeaders = false, trustedProxyCidrs = ['127.0.0.1/32', '::1/128'] as readonly string[] } = {}) {
  const isTrusted = rangeMatcher(trustedProxyCidrs);
  return (req: Pick<IncomingMessage, 'headers' | 'socket'>) => {
    let current = normalizeIp(req.socket?.remoteAddress) || 'unknown';
    if (!trustProxyHeaders || current === 'unknown' || !isTrusted(current)) return current;
    const header = req.headers['x-forwarded-for'];
    if (typeof header !== 'string' || header.length > 4096) return current;
    const chain = header.split(',');
    if (chain.length > 32) return current;
    // Each trusted proxy appends its actual peer. Stop at the first untrusted
    // hop, ignoring any client-supplied addresses farther to its left.
    for (let index = chain.length - 1; index >= 0 && isTrusted(current); index--) {
      const next = normalizeIp(chain[index]);
      if (!next) return current;
      current = next;
    }
    return current;
  };
}

// The proxies whose X-Forwarded-For is believed: the installation's
// configuration, or the ranges an administrator saved in Admin › Security
// (security-settings.ts), which take its place without a restart. The image's
// own Nginx on loopback stays trusted either way.
const LOOPBACK = ['127.0.0.1/32', '::1/128'];
const proxiesOf = (saved: readonly string[] | null) => saved ? [...LOOPBACK, ...saved] : TRUSTED_PROXY_CIDRS;
const resolverOf = (saved: readonly string[] | null) => createClientIpResolver({ trustProxyHeaders: TRUST_PROXY_HEADERS || !!saved, trustedProxyCidrs: proxiesOf(saved) });
let resolveClientIp = resolverOf(null);
let trustedNow: readonly string[] = TRUSTED_PROXY_CIDRS;

/** The visitor's address through the trusted proxies. */
const getClientIP = (req: Pick<IncomingMessage, 'headers' | 'socket'>) => resolveClientIp(req);

/** Uses the saved ranges (null: the configuration's); throws for a value the resolver refuses. */
function useTrustedProxies(saved: readonly string[] | null) {
  resolveClientIp = resolverOf(saved);
  trustedNow = proxiesOf(saved);
}
const trustedProxies = () => trustedNow;

export { normalizeIp, networkOf, parseCidr, rangeMatcher, createClientIpResolver, getClientIP, useTrustedProxies, trustedProxies, resolverOf };
