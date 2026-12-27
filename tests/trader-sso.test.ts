import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTraderTicket, traderTarget } from '../server/auth/traderSso.js';

// A ticket signs its holder in, so it may only ever go to the trader's own addresses.
test('the trader ticket goes only to our own addresses', () => {
  const FIRST = 'https://trader.bwenge.space';
  assert.equal(traderTarget(undefined, undefined), FIRST);
  assert.equal(traderTarget('https://fidxtrade.com', undefined), FIRST); // not until TRADER_URL says so
  assert.equal(traderTarget('https://fidxtrade.com', 'https://fidxtrade.com/'), 'https://fidxtrade.com');
  assert.equal(traderTarget(FIRST, 'https://fidxtrade.com'), FIRST);
  for (const bad of ['https://evil.example', 'https://fidxtrade.com.evil.example', 'https://trader.bwenge.space@evil.example', 'http://trader.bwenge.space', ['https://evil.example'], {}]) assert.equal(traderTarget(bad, 'https://fidxtrade.com'), 'https://fidxtrade.com');
});

test('the ticket says whether the email was proved', () => {
  const read = (t: string) => JSON.parse(Buffer.from(t.split('.')[0]!, 'base64url').toString('utf8'));
  assert.equal(read(makeTraderTicket('u1', 'a@b.rw', 'A', 's'.repeat(32), true)).v, true);
  assert.equal(read(makeTraderTicket('u1', 'a@b.rw', 'A', 's'.repeat(32), false)).v, false);
});
