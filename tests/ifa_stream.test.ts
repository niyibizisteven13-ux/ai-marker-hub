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
