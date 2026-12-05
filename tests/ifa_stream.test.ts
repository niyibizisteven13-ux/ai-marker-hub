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
test('ordinary local chat trims complete old pairs and preserves latest exchange and current query',()=>{
 const messages:ProviderRequest['messages']=[{role:'system',content:'system instruction'},{role:'user',content:'old'.repeat(600)},{role:'assistant',content:'old answer'.repeat(80)},{role:'user',content:'recent question'},{role:'assistant',content:'recent answer'},{role:'user',content:'current question'}];
 const req=prepareIfaRequest({model:ifaModelId(),messages});
 assert.deepEqual(req.messages,[messages[0],...messages.slice(-3)]);
 assert.equal(messages.length,6);
 assert.equal(req.fallbackModel,null);
});
