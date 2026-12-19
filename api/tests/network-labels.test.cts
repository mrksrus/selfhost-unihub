const test: typeof import('node:test') = require('node:test');
const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { parseRanges } = require('../dist/src/services/network-labels') as typeof import('../src/services/network-labels');
const { networkOf } = require('../dist/src/security/client-ip') as typeof import('../src/security/client-ip');

test('a label import reads one address or range per line, the first CSV column, and names the lines it could not read', () => {
  const text = [
    '# office and VPN exits',
    '203.0.113.0/24',
    '"198.51.100.7",Branch office,2026',
    '',
    '2001:DB8:0:0::/48; IPv6 office',
    'office.example.test',
    '192.0.2.1/33',
    '203.0.113.0/24',
    '  2001:db8::1  ',
  ].join('\r\n');
  assert.deepEqual(parseRanges(text), {
    ranges: ['203.0.113.0/24', '198.51.100.7/32', '2001:db8::/48', '2001:db8::1/128'],
    skipped: [6, 7],
  });
});

test('a network is the /24 of an IPv4 address and the /64 of an IPv6 one, whatever the spelling', () => {
  assert.equal(networkOf('203.0.113.7'), '203.0.113.0/24');
  assert.equal(networkOf('::ffff:198.51.100.9'), '198.51.100.0/24');
  assert.equal(networkOf('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2::/64');
  assert.equal(networkOf('2001:0DB8::1'), '2001:db8::/64');
  assert.equal(networkOf('2001:db8:0:0:1::1'), '2001:db8::/64');
  for (const value of ['unknown', '', null, 'fe80::1%eth0']) assert.equal(networkOf(value), null);
});
