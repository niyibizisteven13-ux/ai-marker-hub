import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isIfaModel } from '../server/services/ai/router/ifaPolicy.js';

// A deployment copied from .env.example must serve IFA: a model alias the code rejects makes every local request
// fail with "IFA model configuration mismatch".
const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
const value = (key: string) => example.match(new RegExp(`^${key}=(.*)$`, 'm'))?.[1]?.trim();

test('.env.example names a model alias that the IFA policy accepts', () => {
  const alias = value('IFA_LOCAL_MODEL_ID');
  assert.ok(alias, 'IFA_LOCAL_MODEL_ID is documented');
  assert.equal(isIfaModel(alias), true, `${alias} must match the reserved IFA model pattern`);
});

test('.env.example keeps local chat off and documents the fair-use cap', () => {
  assert.equal(value('IFA_LOCAL_CHAT_ENABLED'), '0', 'off until the loopback worker is verified');
  const cap = Number(value('IFA_LOCAL_HOURLY_REQUESTS'));
  assert.ok(Number.isInteger(cap) && cap >= 1, 'IFA_LOCAL_HOURLY_REQUESTS is a positive integer');
});
