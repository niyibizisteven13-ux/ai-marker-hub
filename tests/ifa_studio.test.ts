import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { makeIfaNotebook, IFA_COMMIT, validateExternalRun, validateWorkerJob, validateDatasetSample, validateKaggleManifest, IFA_KAGGLE_COMMIT } from '../server/routes/ifaStudio.js';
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
  for(const input of [null,{recipe:'invalid'},{recipe:'text',steps:0},{recipe:'text',steps:'300; echo hi'},{recipe:'speech',epochs:51},{recipe:'text',articles:1.5}])assert.throws(()=>makeIfaNotebook(input,id));
  assert.throws(()=>makeIfaNotebook({recipe:'text'},'../bad'));
});

test('vision and uploaded text notebooks use real bundle import',()=>{
  const vision=JSON.stringify(makeIfaNotebook({recipe:'vision',source:'bundle'},id));
  assert.ok(vision.includes('studio_dataset_import.py'));assert.ok(vision.includes('studio_vision_train.py'));
  const text=JSON.stringify(makeIfaNotebook({recipe:'text',source:'bundle',profile:'25m'},id));
  assert.ok(text.includes('25m'));assert.ok(!text.includes('kinyarwanda_corpus.py'));
  assert.throws(()=>makeIfaNotebook({recipe:'text',profile:'1b'},id));
});

test('every generated notebook code cell parses as Python, including recovery and reporting', (t)=>{
  const probe=spawnSync('python3',['--version']);
  if(probe.error && (probe.error as NodeJS.ErrnoException).code==='ENOENT'){t.skip('Python 3 not installed');return;}
  for(const config of [{recipe:'text'},{recipe:'text',source:'bundle',profile:'100m'},{recipe:'speech'},{recipe:'speech',source:'bundle'},{recipe:'vision'}]){
    const n=makeIfaNotebook(config,id,{token:'a'.repeat(64)});
    for(const c of n.cells.filter(c=>c.cell_type==='code')){
      const result=spawnSync('python3',['-c','import ast,sys; ast.parse(sys.stdin.read())'],{input:c.source.join(''),encoding:'utf8'});
      assert.equal(result.status,0,result.stderr||String(result.error??''));
    }
    assert.ok(JSON.stringify(n).includes('/bwenge-runs/'+id));
    assert.ok(JSON.stringify(n).includes('training_complete'));
  }
});

test('small authorized bundle is embedded safely without a second upload prompt',()=>{
 const data={kind:'text',samples:[{consent:true,text:"Muraho. Iyi ni inyandiko."}]};
 const n=makeIfaNotebook({recipe:'text',source:'bundle',bundle:data},id);
 const s=JSON.stringify(n);
 assert.ok(s.includes('base64.b64decode'));
 assert.ok(s.includes(Buffer.from(JSON.stringify(data)).toString('base64')));
 assert.ok(!s.includes('uploaded = files.upload()'));
 assert.throws(()=>makeIfaNotebook({recipe:'text',source:'bundle',bundle:{kind:'text',samples:[{consent:false}]}},id));
 assert.throws(()=>makeIfaNotebook({recipe:'text',source:'wiki',bundle:data},id));
});

test('external report-only registration distinguishes the actual 120k model and rejects invalid metadata',()=>{
 assert.deepEqual(validateExternalRun({name:' IFA 120K ',recipe:'text',profile:'120k',role:'ADMIN',token:'not accepted'}),{name:'IFA 120K',recipe:'text',profile:'120k'});
 for(const input of [null,{name:'',recipe:'text',profile:'120k'},{name:'x',recipe:'shell',profile:'120k'},{name:'x',recipe:'text',profile:'../../bad'}])assert.throws(()=>validateExternalRun(input));
});

test('dedicated worker accepts only bounded native text jobs',()=>{
 const valid={name:'IFA 5M',recipe:'text',source:'wiki',profile:'5m',steps:300,articles:1000,batch:4,accum:8};
 assert.deepEqual(validateWorkerJob({...valid,command:'echo forbidden',url:'https://bad.example'}),valid);
 for(const b of [{...valid,recipe:'speech'},{...valid,source:'bundle'},{...valid,profile:'1b'},{...valid,steps:3001},{...valid,batch:'4'},{...valid,accum:0},{...valid,name:''}])assert.throws(()=>validateWorkerJob(b));
});

test('durable IFA sample validation preserves authorized text and strips arbitrary fields',()=>{
 const sample={id,name:'document.txt',consent:true,text:'Muraho. '.repeat(20),owner:'someone else',token:'private'};
 assert.deepEqual(validateDatasetSample(sample,'text',id),{id,name:sample.name,consent:true,text:sample.text});
 for(const bad of [{...sample,consent:false},{...sample,id:'bad'},{...sample,text:'short'},{...sample,name:''}])assert.throws(()=>validateDatasetSample(bad,'text',id));
});
test('durable IFA media validation rejects invalid base64, labels and speaker metadata',()=>{
 const audio={id,name:'voice.webm',consent:true,data:Buffer.from('sample bytes').toString('base64'),text:'amahoro',speaker:'speaker-001'};
 assert.equal((validateDatasetSample(audio,'speech',id) as any).speaker,'speaker-001');
 assert.throws(()=>validateDatasetSample({...audio,speaker:'Full Name'},'speech',id));
 assert.throws(()=>validateDatasetSample({...audio,data:'!!'},'speech',id));
 const image={id,name:'image.jpg',consent:true,data:Buffer.from([255,216,255,217]).toString('base64'),label:'inka'};
 assert.equal((validateDatasetSample(image,'vision',id) as any).label,'inka');
 assert.throws(()=>validateDatasetSample({...image,label:''},'vision',id));
 assert.throws(()=>validateDatasetSample({...image,data:audio.data},'vision',id));
});

test('Kaggle vision manifest pins dataset version, requires rights and rejects unsafe paths',()=>{
 const manifest={kind:'kaggle-vision',dataset:'owner/dataset/versions/1',rights_confirmed:true,license_note:'Reviewed for this test',classes:{'train/cows':'inka','train/books':'igitabo'},max_per_class:50};
 assert.equal(validateKaggleManifest(manifest).dataset,manifest.dataset);
 for(const bad of [{...manifest,dataset:'owner/dataset'},{...manifest,rights_confirmed:false},{...manifest,classes:{'../bad':'inka','good':'igitabo'}},{...manifest,max_per_class:2001}])assert.throws(()=>validateKaggleManifest(bad));
 const notebook=makeIfaNotebook({recipe:'vision',source:'kaggle',kaggle:manifest},id);
 const raw=JSON.stringify(notebook);
 for(const token of [IFA_KAGGLE_COMMIT,'kaggle_vision_import.py','best.pt','load_state_dict','inference_mode','manifest.json'])assert.ok(raw.includes(token));
 assert.throws(()=>makeIfaNotebook({recipe:'text',source:'kaggle',kaggle:manifest},id));
 const probe=spawnSync('python3',['--version']);
 if(probe.error&&(probe.error as NodeJS.ErrnoException).code==='ENOENT')return;
 for(const c of notebook.cells.filter(c=>c.cell_type==='code')){
  const result=spawnSync('python3',['-c','import ast,sys; ast.parse(sys.stdin.read())'],{input:c.source.join(''),encoding:'utf8'});
  assert.equal(result.status,0,result.stderr||String(result.error??''));
 }
});


test('voice synthesis metadata requires explicit consent and a designated voice',()=>{
 const sample={id,name:'recording.wav',consent:true,data:Buffer.from('audio').toString('base64'),text:'Muraho',speaker:'speaker-001'};
 const accepted=validateDatasetSample({...sample,voice_id:'mugisha',tts_consent:true},'speech',id) as any;
 assert.equal(accepted.voice_id,'mugisha');assert.equal(accepted.tts_consent,true);
 for(const extra of [{voice_id:'gasaro'},{tts_consent:true},{voice_id:'invalid',tts_consent:true},{voice_id:'gasaro',tts_consent:false}])assert.throws(()=>validateDatasetSample({...sample,...extra},'speech',id));
});
