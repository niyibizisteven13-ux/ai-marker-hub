import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeIfaNotebook, IFA_COMMIT } from '../server/routes/ifaStudio.js';
const id='12345678-1234-1234-1234-123456789abc';
test('IFA text notebook pins source, checks GPU, mounts Drive and uses Kinyarwanda only',()=>{
  const n=makeIfaNotebook({recipe:'text',steps:300,articles:1000},id);
  const s=JSON.stringify(n);
  assert.equal(n.nbformat,4);
  for(const value of [IFA_COMMIT,id,'drive.mount','torch.cuda.is_available','kinyarwanda_corpus.py','native_scale_pretrain.py','metrics.json'])assert.ok(s.includes(value));
  assert.ok(!s.includes('kinyarwanda_asr_train.py'));
});
test('IFA voice notebook uses consented speech dataset, not text pretraining',()=>{
  const s=JSON.stringify(makeIfaNotebook({recipe:'speech',epochs:10},id));
  assert.ok(s.includes('kinyarwanda_asr_train.py'));
  assert.ok(s.includes('voice_rw'));
  assert.ok(!s.includes('native_scale_pretrain.py'));
});
test('IFA notebook rejects invalid recipes, shell-like input and invalid numeric settings',()=>{
  for(const input of [null,{recipe:'vision'},{recipe:'text',steps:0},{recipe:'text',steps:'300; echo hi'},{recipe:'speech',epochs:51},{recipe:'text',articles:1.5}])assert.throws(()=>makeIfaNotebook(input,id));
  assert.throws(()=>makeIfaNotebook({recipe:'text'},'../bad'));
});
