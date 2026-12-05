import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');

test('IFA-routed text turns skip the tool agent so no premium card appears', () => {
  assert.match(src, /const ifaAnswersAll = ifaRoutingForUser\(userId\) && !requestedHaiku && !hasFile && !hasVisualFiles/);
  assert.match(src, /usePaidAgent \|\| \(!ifaAnswersAll && useToolAgent\(/);
});

test('local turns that would use tools get an honest limits note', () => {
  assert.match(src, /localLimitNote/);
  assert.match(src, /Never claim to have searched or created a file/);
  assert.match(src, /localMemory, localLimitNote\]/);
});
