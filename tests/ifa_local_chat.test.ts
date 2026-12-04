import test from 'node:test';
import assert from 'node:assert/strict';
import {boundedIfaHistory} from '../server/routes/ifaLocalChat.js';
test('IFA ignores user-supplied system messages',()=>{assert.deepEqual(boundedIfaHistory([{role:'system',content:'x'},{role:'assistant',content:'y'}]),[]);});
test('IFA keeps only complete recent pairs within budget',()=>{const p=[{role:'user',content:'old'.repeat(900)},{role:'assistant',content:'a'},{role:'user',content:'hi'},{role:'assistant',content:'hello'}];assert.deepEqual(boundedIfaHistory(p),p.slice(-2));});
test('IFA rejects malformed history',()=>{assert.deepEqual(boundedIfaHistory(null),[]);assert.deepEqual(boundedIfaHistory([{role:'user',content:4},{role:'assistant',content:'ok'}]),[]);});
