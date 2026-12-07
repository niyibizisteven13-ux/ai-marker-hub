import test from 'node:test';
import assert from 'node:assert/strict';
import { ifaBlocked, ifaLocalEnabled, ifaRoutingEnabled, ifaRoutingForUser } from '../server/services/ai/router/ifaPolicy.ts';
import { IfaAdapter } from '../server/services/ai/providers/ifaAdapter.ts';

const on = { AI_IFA_ROUTING: 'on', IFA_LOCAL_CHAT_ENABLED: '1' };

test('the local model is blocked by default, whatever the routing and chat settings say', () => {
  assert.equal(ifaBlocked({}), true);
  assert.equal(ifaRoutingEnabled(on), false);
  assert.equal(ifaLocalEnabled(on), false);
  assert.equal(ifaRoutingForUser('u1', on), false);
  assert.equal(ifaRoutingEnabled({ ...on, IFA_ALLOW_LOCAL_MODEL: 'yes' }), false, 'only the exact value "on" lifts the block');
});

test('only the separate, explicit allow setting lifts the block', () => {
  const allowed = { ...on, IFA_ALLOW_LOCAL_MODEL: 'on' };
  assert.equal(ifaBlocked(allowed), false); assert.equal(ifaRoutingEnabled(allowed), true); assert.equal(ifaLocalEnabled(allowed), true);
});

test('the adapter refuses to call the local model while it is blocked', async () => {
  const saved = { ...process.env };
  try {
    Object.assign(process.env, on); delete process.env.IFA_ALLOW_LOCAL_MODEL;
    const stream = new IfaAdapter().stream({ model: 'ifa-afrique-4b', messages: [{ role: 'user', content: 'hi' }] } as any);
    await assert.rejects(async () => { for await (const _ of stream as any) { /* drain */ } }, /not enabled/i);
  } finally { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); }
});
