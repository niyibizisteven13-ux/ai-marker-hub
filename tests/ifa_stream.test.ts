import test from 'node:test';
import assert from 'node:assert/strict';
import {IfaSseParser} from '../shared/ifaSse.js';
import {streamIfaHistory} from '../server/routes/ifaLocalChat.js';
test('SSE parser handles fragmented frames and multiple events',()=>{
 const p=new IfaSseParser();
 assert.deepEqual(p.push('data: {"a":'),[]);
 assert.deepEqual(p.push('1}\r\n\r\n: ping\n\ndata: [DONE]\n\n'),['{"a":1}','[DONE]']);
});
test('SSE supports multiline data',()=>{assert.deepEqual(new IfaSseParser().push('data: a\ndata: b\n\n'),['a\nb']);});
test('stream history preserves long complete pairs and rejects system injection',()=>{
 const a={role:'user',content:'a'.repeat(5000)},b={role:'assistant',content:'b'};
 assert.deepEqual(streamIfaHistory([{role:'system',content:'x'},b,a,b]),[a,b]);
});

import {prepareIfaRequest} from '../server/services/ai/providers/ifaAdapter.js';
import {ifaModelId} from '../server/services/ai/router/ifaPolicy.js';
import type {ProviderRequest} from '../server/services/ai/providers/types.js';
// The history policy changed from a 2,400-byte sliding window to cache-stable hysteresis (8,000-byte cap, newest 1,600 bytes kept on a cut) (see ifaHistory.ts and tests/ifa_history_stability.test.ts):
// the sliding window moved the start of the prompt every turn, so llama.cpp never reused its cache. This test keeps its original
// intent (whole old exchanges are trimmed, the latest exchange and the current question are kept) with an old exchange above the new limit.
test('ordinary local chat trims complete old pairs and preserves latest exchange and current query',()=>{
 const messages:ProviderRequest['messages']=[{role:'system',content:'system instruction'},{role:'user',content:'old'.repeat(2800)},{role:'assistant',content:'old answer'.repeat(160)},{role:'user',content:'recent question'},{role:'assistant',content:'recent answer'},{role:'user',content:'current question'}];
 const req=prepareIfaRequest({model:ifaModelId(),messages});
 assert.deepEqual(req.messages,[messages[0],...messages.slice(-3)]);
 assert.equal(messages.length,6);
 assert.equal(req.fallbackModel,null);
});

import {recallIfaHistory} from '../server/services/ai/providers/ifaRecall.js';
test('recall preserves older relevant facts and newest pair within budget',()=>{
 const messages:ProviderRequest['messages']=[
  {role:'system',content:'system'},
  {role:'user',content:'My astronomy project is called Kivu.'},{role:'assistant',content:'Noted: astronomy project Kivu.'},
  {role:'user',content:'irrelevant '.repeat(500)},{role:'assistant',content:'unrelated answer'},
  {role:'user',content:'hello'},{role:'assistant',content:'hi'},
  {role:'user',content:'What is my astronomy project called?'}
 ];
 assert.deepEqual(recallIfaHistory(messages,420),[messages[0],...messages.slice(1,3),...messages.slice(-3)]);
 assert.equal(messages.length,8);
});
test('recall does not rewrite tool history or system messages',()=>{
 const messages:ProviderRequest['messages']=[{role:'system',content:'system'},{role:'user',content:'x'},{role:'assistant',content:null,tool_calls:[{id:'1',type:'function',function:{name:'calculate_arithmetic',arguments:'{}'}}]},{role:'tool',content:'4',tool_call_id:'1'},{role:'assistant',content:'4'},{role:'user',content:'again'}];
 assert.equal(recallIfaHistory(messages,10),messages);
});
