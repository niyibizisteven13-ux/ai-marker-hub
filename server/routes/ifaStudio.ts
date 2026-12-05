import { Router } from 'express';
import { ifaMetricsSnapshot } from '../services/ai/providers/ifaMetrics.js';
import { ifaModelId, ifaRoutingForUser, ifaToolsEnabled } from '../services/ai/router/ifaPolicy.js';
import { randomUUID, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { prisma } from '../db.js';
import {voiceConfigured,validateVoiceTurn,runVoiceTurn,runtimeRequest,runtimeStatus} from '../services/ifaVoiceTurn.js';

export const IFA_COMMIT = '4c76c41771e9359f0231f0bc879bd24c2c71f937';
export const IFA_KAGGLE_COMMIT='7e0a7364dd4aa413f6acbf75ccc2ac378b536baa';
export function validateKaggleManifest(input:unknown){
 const b=input as any;
 if(!b||b.kind!=='kaggle-vision'||b.rights_confirmed!==true||typeof b.dataset!=='string'||! /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\/versions\/[1-9][0-9]*$/.test(b.dataset)||b.dataset.length>240||typeof b.license_note!=='string'||!b.license_note.trim()||b.license_note.length>500)throw Error('Use a version-pinned Kaggle dataset and confirm reviewed rights.');
 if(!b.classes||typeof b.classes!=='object'||Array.isArray(b.classes))throw Error('Provide a class folder to Kinyarwanda label mapping.');
 const entries=Object.entries(b.classes);
 const cap=b.max_per_class??500;
 if(entries.length<2||entries.length>50||!Number.isInteger(cap)||cap<5||cap>2000||cap*entries.length>20000)throw Error('Choose 2–50 classes, 5–2000 images per class, at most 20,000 images total.');
 const classes:Record<string,string>=Object.create(null);
 for(const [folder,label] of entries){
  if(!folder||folder.length>240||folder.includes('\\')||folder.split('/').some(p=>!p||p==='.'||p==='..'||p==='__proto__'||p==='constructor'||p==='prototype')||typeof label!=='string'||!label.trim()||label.length>80)throw Error('Invalid relative folder or class label.');
  classes[folder]=label.normalize('NFC').trim();
 }
 if(new Set(Object.values(classes)).size<2)throw Error('At least two different class labels are needed.');
 return {kind:'kaggle-vision',dataset:b.dataset,rights_confirmed:true,license_note:b.license_note.trim(),classes,max_per_class:cap};
}
const repo = 'https://github.com/niyibizisteven13-ux/Bwenge.IFA.git';
type Recipe = 'text' | 'speech' | 'vision';
type Report = { token: string };
const cell = (source: string) => ({ cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: source.split('\n').map(s => s + '\n') });

export function makeIfaNotebook(body: unknown, runId: string = randomUUID(), report?: Report) {
  const b = body as { recipe?: Recipe; steps?: number; articles?: number; epochs?: number; profile?: string; source?: string; batch?: number; accum?: number; name?: string; bundle?: unknown; kaggle?:unknown } | null;
  if (!b || !['text','speech','vision'].includes(b.recipe ?? '')) throw new Error('Choose text, speech recognition or vision');
  const recipe = b.recipe;
  const steps = b.steps ?? 300;
  const articles = b.articles ?? 1000;
  const epochs = b.epochs ?? 10;
  if (![steps, articles, epochs].every(Number.isInteger) || steps < 100 || steps > 3000 || articles < 100 || articles > 5000 || epochs < 1 || epochs > 50) throw new Error('Training settings are outside the supported range');
  if (!/^[a-f0-9-]{36}$/.test(runId)) throw new Error('Invalid run ID');
  const profile=b.profile ?? '5m', source=b.source ?? (recipe==='text'?'wiki':recipe==='speech'?'drive':'bundle');
  const batch=b.batch ?? 4, accum=b.accum ?? 8;
  if (!['5m','25m','100m'].includes(profile) || !['wiki','drive','bundle','kaggle'].includes(source) || (recipe==='text' && source==='drive') || (recipe==='vision' && !['bundle','kaggle'].includes(source)) || (source==='kaggle'&&recipe!=='vision') || (recipe==='speech' && source==='wiki') || !Number.isInteger(batch) || batch<1 || batch>8 || !Number.isInteger(accum) || accum<1 || accum>32) throw new Error('Invalid architecture or dataset settings');
  const kaggle=source==='kaggle'?validateKaggleManifest(b.kaggle):null;
  const revision=kaggle?IFA_KAGGLE_COMMIT:IFA_COMMIT;
  let embedded='';
  if(b.bundle!==undefined){
    const bundle=b.bundle as {kind?:unknown;samples?:unknown[]};
    if(source!=='bundle'||!bundle||bundle.kind!==recipe||!Array.isArray(bundle.samples)||bundle.samples.length<1||bundle.samples.length>1000)throw new Error('Invalid dataset bundle');
    const raw=JSON.stringify(bundle);
    if(Buffer.byteLength(raw)>4*1024*1024)throw new Error('Embedded bundle exceeds 4 MiB');
    if(bundle.samples.some((sample:any)=>!sample||sample.consent!==true))throw new Error('Every sample requires permission');
    embedded=Buffer.from(raw,'utf8').toString('base64');
  }
  const root = '/content/drive/MyDrive/IFA-native';
  const out = root + '/bwenge-runs/' + runId;
  const setup = [
    'from google.colab import drive',
    'from pathlib import Path',
    'import subprocess, sys, torch, json, ast, time, requests, re, base64',
    'drive.mount("/content/drive")',
    'assert torch.cuda.is_available(), "Select Runtime > Change runtime type > GPU"',
    'print("GPU:", torch.cuda.get_device_name(0))',
    'ROOT = Path(' + JSON.stringify(root) + ')',
    'OUT = Path(' + JSON.stringify(out) + ')',
    'OUT.mkdir(parents=True, exist_ok=True)',
    'probe=OUT/".drive_write_probe"',
    'probe.write_text("IFA Studio storage test")',
    'assert probe.read_text()=="IFA Studio storage test"',
    'probe.unlink()',
    'REPO = Path("/content/ifa-pinned-' + revision.slice(0,12) + '")',
    'REPORT_URL = ' + JSON.stringify(report ? 'https://bwenge.space/api/ifa-report/'+runId : ''),
    'REPORT_TOKEN = ' + JSON.stringify(report?.token ?? ''),
    'def report_state(status, **kw):',
    '    if not REPORT_URL: return',
    '    try:',
    '        free,total = torch.cuda.mem_get_info()',
    '        gpu = {"name":torch.cuda.get_device_name(0),"memoryUsed":round((total-free)/2**30,3),"memoryTotal":round(total/2**30,3)}',
    '        response = requests.post(REPORT_URL, json={"status":status,"gpu":gpu,**kw}, headers={"Authorization":"Bearer "+REPORT_TOKEN},timeout=5)',
    '        if not response.ok: print("Dashboard report rejected:",response.status_code)',
    '    except Exception as e: print("Dashboard reporting unavailable:",type(e).__name__)',
    'def run(*args): subprocess.run([str(x) for x in args], check=True)',
    'def train(*args):',
    '    (OUT/"training_complete").unlink(missing_ok=True)',
    '    report_state("running",message="Training command started")',
    '    p = subprocess.Popen([str(x) for x in args],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,bufsize=1)',
    '    last = 0',
    '    try:',
    '        for line in p.stdout:',
    '            print(line,end="",flush=True)',
    '            value = None',
    '            try: value = ast.literal_eval(line.strip())',
    '            except (ValueError,SyntaxError): pass',
    '            if isinstance(value,dict) and (time.monotonic()-last>3 or "checkpoint_step" in value):',
    '                metrics = {k:float(v) for k,v in value.items() if k in ("loss","eval_loss","train_loss","epoch","accuracy","cer","wer","perplexity","global_step","max_steps","parameters","checkpoint_step","learning_rate") and isinstance(v,(float,int)) and __import__("math").isfinite(v)}',
    '                report_state("running",message=line.strip()[:500],metrics=metrics)',
    '                last=time.monotonic()',
    '            elif time.monotonic()-last>30:',
    '                report_state("running",message=line.strip()[:500]);last=time.monotonic()',
    '        if p.wait()!=0: raise RuntimeError("Training subprocess failed")',
    '        (OUT/"training_complete").touch()',
    '    except BaseException:',
    '        if p.poll() is None: p.terminate();p.wait()',
    '        report_state("failed",message="Training stopped or failed; see notebook logs")',
    '        raise',
    'if not REPO.exists():',
    '    run("git", "clone", ' + JSON.stringify(repo) + ', REPO)',
    'run("git", "-C", REPO, "checkout", "--detach", ' + JSON.stringify(revision) + ')',
    'report_state("preparing",message="GPU detected, Drive write verified, pinned GitHub revision checked out")',
    'run(sys.executable, "-m", "pip", "install", "-q", "datasets>=3,<5", "transformers>=4.46,<5", "tokenizers", "accelerate", "soundfile", "pillow")',
  ].join('\n');
  const prepare = source==='bundle' ? [
    'from google.colab import files',
    'DATA = OUT/"uploaded_dataset"',
    'if not (DATA/".ready").exists():',
    '    assert not DATA.exists(), "Incomplete prior dataset import; export a new run"',
    '    bundle = OUT/"dataset_bundle.json"',
    ...(embedded?['    bundle.write_bytes(base64.b64decode('+JSON.stringify(embedded)+'))']:['    if not bundle.exists():','        uploaded = files.upload()','        assert len(uploaded)==1, "Upload one IFA dataset bundle JSON"','        bundle.write_bytes(next(iter(uploaded.values())))']),

    '    run(sys.executable, "-u", REPO/"scripts/studio_dataset_import.py", "--bundle",bundle,"--out",DATA,"--kind",'+JSON.stringify(recipe)+')',
    '    (DATA/".ready").touch()',
  ] : kaggle ? [
    'DATA = OUT/"kaggle_dataset"',
    'if not DATA.exists():',
    '    run(sys.executable,"-m","pip","install","-q","kagglehub")',
    '    config = OUT/"kaggle_manifest.json"',
    '    config.write_bytes(base64.b64decode('+JSON.stringify(Buffer.from(JSON.stringify(kaggle)).toString('base64'))+'))',
    '    run(sys.executable,"-u",REPO/"scripts/kaggle_vision_import.py","--manifest",config,"--out",DATA)',
    'assert (DATA/"manifest.jsonl").is_file(), "Dataset preparation incomplete"',
  ] : [];
  const training = [...prepare,...(recipe==='text' ? [
    ...(source==='wiki'?['CORPUS = OUT / "corpus"',
    'if not (CORPUS / "latest_snapshot.txt").exists():',
    '    run(sys.executable, "-u", REPO/"scripts/kinyarwanda_corpus.py", "--root", CORPUS, "--wiki", ' + articles + ')',
    'snapshot = (CORPUS/"latest_snapshot.txt").read_text().strip()']:['snapshot = str(DATA)']),
    'train(sys.executable, "-u", REPO/"scripts/native_scale_pretrain.py", "--languages", "rw", "--profile", '+JSON.stringify(profile)+', "--data", snapshot, "--out", OUT/"model", "--steps", ' + steps + ', "--batch", '+batch+', "--accum", '+accum+')',
  ] : recipe==='speech' ? [
    'VOICE = '+(source==='bundle'?'DATA':'ROOT/"studio"/"voice_rw"'),
    'assert (VOICE/"manifest.jsonl").exists(), "Add consented recordings using IFA Voice Studio first"',
    'train(sys.executable, "-u", REPO/"scripts/kinyarwanda_asr_train.py", "--root", VOICE, "--out", OUT/"model", "--epochs", ' + epochs + ')',
  ] : [
    'train(sys.executable, "-u", REPO/"scripts/studio_vision_train.py", "--root", DATA, "--out", OUT/"model", "--epochs", '+epochs+')',
  ])].join('\n');
  return { nbformat: 4, nbformat_minor: 0, metadata: { kernelspec: { name:'python3', display_name:'Python 3', language:'python' }, accelerator:'GPU', colab:{ provenance:[] } }, cells:[
    {cell_type:'markdown', metadata:{}, source:['# Bwenge IFA Studio — Kinyarwanda training\n','Run this notebook in Colab with a GPU. Authorize Drive when prompted. Training and evaluation are real; this notebook does not expose a remote-control service.\n','Run ID: '+runId+'\n','Code commit: '+revision+'\n','Private notebook: do not share; may include authorized dataset samples and a scoped reporting token.\n']},
    cell(setup), cell(training), cell('from google.colab import files\nmetrics = OUT/"model"/"metrics.json"\nassert (OUT/"training_complete").exists() and metrics.is_file(), "Training has not completed successfully"\nprint(metrics.read_text())\nraw = json.loads(metrics.read_text())\nlast = raw[-1] if isinstance(raw,list) else raw\nreport_state("succeeded",message="Evaluation saved to Drive",metrics={k:float(v) for k,v in last.items() if k in ("loss","eval_loss","train_loss","epoch","accuracy","cer","wer","perplexity","global_step","max_steps","parameters","checkpoint_step","learning_rate") and isinstance(v,(int,float)) and __import__("math").isfinite(v)})\nfiles.download(str(metrics))\nprint("Artifacts are saved in", OUT)')
    ,...(recipe==='vision'?[cell("# Test the actual trained image classifier on a new image.\nfrom google.colab import files\nfrom PIL import Image, ImageOps\nfrom torch import nn\nimport io, numpy as np\ncheckpoint = torch.load(OUT/\"model\"/\"best.pt\",map_location=\"cpu\",weights_only=True)\nlabels = checkpoint[\"labels\"]\nmodel = nn.Sequential(nn.Conv2d(3,32,3,padding=1),nn.ReLU(),nn.MaxPool2d(2),nn.Conv2d(32,64,3,padding=1),nn.ReLU(),nn.MaxPool2d(2),nn.Conv2d(64,128,3,padding=1),nn.ReLU(),nn.AdaptiveAvgPool2d((1,1)),nn.Flatten(),nn.Linear(128,len(labels)))\nmodel.load_state_dict(checkpoint[\"model\"])\nmodel.eval()\nmanifest={\"kind\":\"vision\",\"architecture\":\"ifa-cnn-v1\",\"labels\":labels,\"checkpoint\":\"best.pt\",\"epoch\":checkpoint[\"epoch\"],\"parameters\":sum(p.numel() for p in model.parameters())}\n(OUT/\"model\"/\"manifest.json\").write_text(json.dumps(manifest,ensure_ascii=False,indent=2))\nprint(\"Model manifest saved. To classify a new image, run the next cell.\")\n"),cell("# Optional interactive inference; this does not change weights.\nuploaded=files.upload()\nassert len(uploaded)==1,\"Upload one test image\"\nim=ImageOps.exif_transpose(Image.open(io.BytesIO(next(iter(uploaded.values()))))).convert(\"RGB\").resize((96,96))\nx=torch.from_numpy(np.asarray(im,dtype=np.float32)/255).permute(2,0,1).unsqueeze(0)\nwith torch.inference_mode():\n    probs=model(x).softmax(-1)[0]\n    score,idx=probs.max(0)\nprint(\"IFA prediction:\",{v:k for k,v in labels.items()}[int(idx)],\"model score:\",float(score))\n")]:[])
  ]};
}
const prefix='ifa-studio-run:';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const owner=(req:any)=>String(req.user?.userId ?? '');
const publicRun=(value:any)=>{const {tokenHash,expiresAt,...rest}=value;return rest;};
export const ifaStudioRouter = Router();
ifaStudioRouter.get('/performance', (_req,res)=>{res.setHeader('Cache-Control','no-store');res.json(ifaMetricsSnapshot());});
ifaStudioRouter.get('/capabilities',async(req,res)=>{
 if(!owner(req)){res.sendStatus(403);return;}
 res.set('Cache-Control','no-store');
 const flag=(name:string)=>process.env[name]==='on';
 const localEnabled=process.env.IFA_LOCAL_CHAT_ENABLED==='1'&&ifaRoutingForUser(owner(req));
 let localReady=false;
 try{
  if(localEnabled){
   const reply=await fetch('http://127.0.0.1:18080/v1/models',{signal:AbortSignal.timeout(2000),redirect:'error'});
   const value=reply.ok?await reply.json():null;
   localReady=Array.isArray(value?.data)&&value.data.some((m:any)=>m?.id===ifaModelId());
  }
 }catch{/* report not ready, no inference */}
 // Runtime health checks must not start inference or disclose credentials or filesystem paths.
 let nativeReady=false,visionReady=false;
 const port=Number(process.env.IFA_RUNTIME_PORT||8765);
 if(typeof process.env.IFA_RUNTIME_TOKEN==='string'&&process.env.IFA_RUNTIME_TOKEN.length>=32&&Number.isInteger(port)&&port>=1024&&port<=65535){
  try{
   const reply=await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(2000),redirect:'error',headers:{Authorization:'Bearer '+process.env.IFA_RUNTIME_TOKEN}});
   const value=reply.ok?await reply.json():null;
   nativeReady=value?.ready===true;visionReady=nativeReady&&value?.vqa===true;
  }catch{/* report not ready */}
 }
 return res.json({localEnabled,localReady,fast:localReady&&flag('IFA_FAST_ENGINE'),tools:localReady&&ifaToolsEnabled(),knowledge:localEnabled&&flag('IFA_LOCAL_KNOWLEDGE'),memory:localEnabled&&flag('IFA_LOCAL_MEMORY'),research:localEnabled&&flag('IFA_FAST_ENGINE')&&flag('IFA_PUBLIC_RESEARCH'),voiceConfigured:voiceConfigured(),nativeReady,visionReady,checkedAt:new Date().toISOString()});
});
export const ifaReportRouter = Router();
ifaStudioRouter.get('/voice/status',async(req,res)=>{
 if(!owner(req)){res.sendStatus(403);return;}
 res.set('Cache-Control','no-store').json(await runtimeStatus());
});
ifaStudioRouter.post('/runtime/test',async(req,res)=>{
 if(!owner(req)){res.sendStatus(403);return;}
 res.set('Cache-Control','no-store');
 const b=req.body;
 if(!b||!['text','image'].includes(b.kind)||typeof b.question!=='string'||!b.question.trim()||b.question.length>4000){res.status(400).json({error:'Invalid test question'});return;}
 if(b.kind==='image'&&(typeof b.image!=='string'||b.image.length>4*1024*1024||! /^[A-Za-z0-9+/]+={0,2}$/.test(b.image))){res.status(400).json({error:'Invalid test image'});return;}
 try{res.json(await runtimeRequest(b.kind==='text'?'/text':'/image',{question:b.question,...(b.kind==='image'?{image:b.image}:{})}));}catch{res.status(503).json({error:'Approved native runtime not ready or model failed the test'});}
});
ifaStudioRouter.post('/voice/turn',async(req,res)=>{
 if(!owner(req)){res.sendStatus(403);return;}
 res.set('Cache-Control','no-store');
 if(!voiceConfigured()){res.status(503).json({error:'Native voice inference is not configured on this server.'});return;}
 let body:ReturnType<typeof validateVoiceTurn>;
 try{body=validateVoiceTurn(req.body);}catch{res.status(400).json({error:'Invalid voice recording or conversation history.'});return;}
 try{res.json(await runVoiceTurn(body));}catch(e){res.status(503).json({error:e instanceof Error?e.message:'Voice inference unavailable'});}
});
ifaStudioRouter.get('/runs',async(req,res)=>{
  try{
    const rows=await prisma.appSetting.findMany({where:{key:{startsWith:prefix},updatedBy:owner(req)},orderBy:{updatedAt:'desc'},take:50});
    res.set('Cache-Control','no-store').json(rows.map(r=>publicRun(r.value)));
  }catch{res.status(500).json({error:'Run registry unavailable'});}
});
ifaStudioRouter.post('/notebook', async(req,res)=>{
  try {
    const id=randomUUID(),token=randomBytes(32).toString('hex');
    const notebook=makeIfaNotebook(req.body,id,{token});
    const name=String(req.body?.name??'').trim().slice(0,80)||'IFA '+req.body.recipe;
    const uid=owner(req);if(!uid){res.status(403).json({error:'Missing account'});return;}
    await prisma.appSetting.create({data:{key:prefix+id,updatedBy:uid,value:{id,name,recipe:req.body.recipe,profile:req.body.profile??'5m',config:{recipe:req.body.recipe,profile:req.body.profile??'5m',source:req.body.source??(req.body.recipe==='text'?'wiki':req.body.recipe==='speech'?'drive':'bundle'),steps:req.body.steps??300,articles:req.body.articles??1000,epochs:req.body.epochs??10,batch:req.body.batch??4,accum:req.body.accum??8},status:'awaiting_compute',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),tokenHash:hash(token),expiresAt:Date.now()+7*86400000,history:[],codeCommit:req.body.source==='kaggle'?IFA_KAGGLE_COMMIT:IFA_COMMIT,drivePath:'IFA-native/bwenge-runs/'+id}}});
    res.set('Cache-Control','no-store').set('X-IFA-Run',id);
    res.attachment('IFA_Kinyarwanda_Training.ipynb').type('application/json').send(JSON.stringify(notebook,null,2));
  } catch (e) {
    res.status(400).json({error: e instanceof Error ? e.message : 'Invalid training settings'});
  }
});
// Existing notebook connections are report-only; they cannot enumerate or launch jobs.
export function validateExternalRun(body:unknown){
  const b=body as {name?:unknown;recipe?:unknown;profile?:unknown}|null;
  if(!b||typeof b.name!=='string'||!b.name.trim()||b.name.trim().length>80)throw new Error('Enter a run name of 1–80 characters');
  if(b.recipe!=='text'&&b.recipe!=='speech'&&b.recipe!=='vision')throw new Error('Invalid training modality');
  if(typeof b.profile!=='string'||!['120k','5m','25m','100m','custom','1.5b-qlora','4b-qlora'].includes(b.profile))throw new Error('Invalid profile');
  return {name:b.name.trim(),recipe:b.recipe,profile:b.profile};
}
ifaStudioRouter.post('/external-runs',async(req,res)=>{
  let config:ReturnType<typeof validateExternalRun>;
  try{config=validateExternalRun(req.body);}catch(e){res.status(400).json({error:e instanceof Error?e.message:'Invalid run'});return;}
  try{
    const uid=owner(req);
    if(!uid){res.sendStatus(403);return;}
    const id=randomUUID(),token=randomBytes(32).toString('hex'),now=new Date().toISOString(),expiresAt=Date.now()+7*86400000;
    await prisma.appSetting.create({data:{key:prefix+id,updatedBy:uid,value:{id,...config,external:true,status:'awaiting_compute',createdAt:now,updatedAt:now,tokenHash:hash(token),expiresAt,history:[],codeCommit:'external',drivePath:'Not verified — existing notebook'}}});
    res.set('Cache-Control','no-store').json({runId:id,reportUrl:'https://bwenge.space/api/ifa-report/'+id,token,expiresAt:new Date(expiresAt).toISOString(),scope:'report-only'});
  }catch{res.status(500).json({error:'Could not create notebook connection'});}
});
ifaStudioRouter.post('/runs/:id/revoke-reporting',async(req,res)=>{
  try{
    const id=req.params.id;
    if(!/^[a-f0-9-]{36}$/.test(id)){res.sendStatus(404);return;}
    const row=await prisma.appSetting.findUnique({where:{key:prefix+id}}),v=row?.value as any;
    if(!row||row.updatedBy!==owner(req)){res.sendStatus(404);return;}
    const now=new Date().toISOString();
    const updated=await prisma.appSetting.updateMany({where:{key:row.key,updatedAt:row.updatedAt},data:{value:{...v,expiresAt:0,reportingRevoked:true,status:v.status==='succeeded'||v.status==='failed'?v.status:'disconnected',updatedAt:now}}});
    res.sendStatus(updated.count===1?204:409);
  }catch{res.sendStatus(500);}
});
// Reissue only the same text training configuration, path and code revision.
ifaStudioRouter.post('/runs/:id/resume',async(req,res)=>{
  try {
    const id=req.params.id;
    if(!/^[a-f0-9-]{36}$/.test(id)){res.sendStatus(404);return;}
    const row=await prisma.appSetting.findUnique({where:{key:prefix+id}}),v=row?.value as any;
    if(!row||row.updatedBy!==owner(req)){res.sendStatus(404);return;}
    if(!v.config||v.recipe!=='text'||v.codeCommit!==IFA_COMMIT||v.status==='succeeded'){
      res.status(409).json({error:'Only unfinished text runs with a saved matching configuration can resume.'});return;
    }
    if(['running','preparing'].includes(v.status)&&Date.now()-Date.parse(v.updatedAt)<180000){res.status(409).json({error:'Stop the active notebook before requesting recovery.'});return;}
    const token=randomBytes(32).toString('hex'),notebook=makeIfaNotebook(v.config,id,{token});
    const updated=await prisma.appSetting.updateMany({where:{key:row.key,updatedAt:row.updatedAt},data:{value:{...v,status:'awaiting_compute',updatedAt:new Date().toISOString(),tokenHash:hash(token),reportingRevoked:false,expiresAt:Date.now()+7*86400000}}});
    if(updated.count!==1){res.sendStatus(409);return;}
    res.set('Cache-Control','no-store').set('X-IFA-Run',id);
    res.attachment('IFA_Resume.ipynb').type('application/json').send(JSON.stringify(notebook,null,2));
  }catch{res.status(500).json({error:'Could not prepare recovery notebook'});}
});
ifaReportRouter.post('/:id',async(req,res)=>{
  try{
    const id=req.params.id,token=(req.get('authorization')??'').replace(/^Bearer /,'');
    if(!/^[a-f0-9-]{36}$/.test(id)||!/^[a-f0-9]{64}$/.test(token)){res.sendStatus(401);return;}
    const row=await prisma.appSetting.findUnique({where:{key:prefix+id}}), v=row?.value as any;
    if(!row||!v||typeof v.tokenHash!=='string'||v.tokenHash.length!==64||v.expiresAt<Date.now()||!timingSafeEqual(Buffer.from(hash(token),'hex'),Buffer.from(v.tokenHash,'hex'))){res.sendStatus(401);return;}
    const b=req.body;
    if(!b||!['preparing','running','succeeded','failed'].includes(b.status)||Buffer.byteLength(JSON.stringify(b))>8192){res.sendStatus(400);return;}
    if(v.status==='succeeded'||v.reportingRevoked){res.sendStatus(409);return;}
    const metrics:Record<string,number>={};
    for(const k of ['loss','eval_loss','train_loss','epoch','accuracy','cer','wer','perplexity','global_step','max_steps','parameters','checkpoint_step','learning_rate','eval_en_loss','eval_rw_loss','eval_fr_loss','base_en_loss','base_rw_loss','base_fr_loss','base_accuracy','adapter_accuracy','trainable_parameters'])if(typeof b.metrics?.[k]==='number'&&Number.isFinite(b.metrics[k])&&b.metrics[k]>=0)metrics[k]=b.metrics[k];
    const gpu=b.gpu&&typeof b.gpu.name==='string'&&Number.isFinite(b.gpu.memoryUsed)&&Number.isFinite(b.gpu.memoryTotal)&&b.gpu.memoryTotal>0&&b.gpu.memoryUsed>=0&&b.gpu.memoryUsed<=b.gpu.memoryTotal?{name:b.gpu.name.slice(0,80),memoryUsed:b.gpu.memoryUsed,memoryTotal:b.gpu.memoryTotal}:null;
    const entry={at:new Date().toISOString(),message:String(b.message??'').slice(0,500),metrics};
    const next={...v,status:b.status,updatedAt:entry.at,gpu,history:[...(Array.isArray(v.history)?v.history:[]),entry].slice(-200)};
    const updated=await prisma.appSetting.updateMany({where:{key:row.key,updatedAt:row.updatedAt},data:{value:next}});
    res.sendStatus(updated.count===1?204:409);
  }catch{res.sendStatus(500);}
});

// Dedicated workers only: no shell commands, arbitrary code, external URLs or account JWT.
const workerPrefix='ifa-studio-worker:';
const uuidPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const terminal=(s:string)=>['succeeded','failed','cancelled'].includes(s);
export function validateWorkerJob(input:unknown){
  const b=input as any;
  if(!b||b.recipe!=='text'||b.source!=='wiki'||!['5m','25m','100m'].includes(b.profile))throw Error('Dedicated mode currently supports native Kinyarwanda Wikipedia text training only');
  const steps=b.steps??300,articles=b.articles??1000,batch=b.batch??4,accum=b.accum??8;
  if(![steps,articles,batch,accum].every(Number.isInteger)||steps<100||steps>3000||articles<100||articles>5000||batch<1||batch>8||accum<1||accum>32)throw Error('Invalid training limits');
  if(typeof b.name!=='string'||!b.name.trim()||b.name.trim().length>80)throw Error('Invalid run name');
  return {recipe:'text',source:'wiki',profile:b.profile as string,steps,articles,batch,accum,name:b.name.trim()};
}
function workerView(v:any){return {id:v.id,name:v.name,lastSeen:v.lastSeen??null,expiresAt:v.expiresAt,revoked:!!v.revoked,slot:v.slot??null,gpu:v.gpu??null};}
ifaStudioRouter.get('/workers',async(req,res)=>{
  try{
    const rows=await prisma.appSetting.findMany({where:{key:{startsWith:workerPrefix},updatedBy:owner(req)},take:30,orderBy:{updatedAt:'desc'}});
    res.set('Cache-Control','no-store').json(rows.map(r=>workerView(r.value)));
  }catch{res.sendStatus(500);}
});
ifaStudioRouter.post('/workers',async(req,res)=>{
  try{
    const uid=owner(req),name=typeof req.body?.name==='string'?req.body.name.trim():'';
    if(!uid||!name||name.length>60){res.sendStatus(400);return;}
    const id=randomUUID(),token=randomBytes(32).toString('hex'),expiresAt=Date.now()+7*86400000;
    await prisma.appSetting.create({data:{key:workerPrefix+id,updatedBy:uid,value:{id,name,tokenHash:hash(token),expiresAt,revoked:false,slot:null,lastSeen:null}}});
    res.set('Cache-Control','no-store').json({workerId:id,token,scope:'dedicated-training-worker',expiresAt:new Date(expiresAt).toISOString(),pollUrl:'https://bwenge.space/api/ifa-report/worker/'+id+'/poll'});
  }catch{res.sendStatus(500);}
});
ifaStudioRouter.post('/workers/:id/revoke',async(req,res)=>{
  try{
    if(!uuidPattern.test(req.params.id)){res.sendStatus(404);return;}
    const row=await prisma.appSetting.findUnique({where:{key:workerPrefix+req.params.id}}),v=row?.value as any;
    if(!row||row.updatedBy!==owner(req)){res.sendStatus(404);return;}
    const u=await prisma.appSetting.updateMany({where:{key:row.key,updatedAt:row.updatedAt},data:{value:{...v,revoked:true,expiresAt:0}}});
    res.sendStatus(u.count===1?204:409);
  }catch{res.sendStatus(500);}
});
ifaStudioRouter.post('/worker-jobs',async(req,res)=>{
  let config:ReturnType<typeof validateWorkerJob>;
  try{config=validateWorkerJob(req.body);}catch(e){res.status(400).json({error:(e as Error).message});return;}
  try{
    const uid=owner(req),workerId=req.body.workerId;
    if(typeof workerId!=='string'||!uuidPattern.test(workerId)){res.sendStatus(400);return;}
    const w=await prisma.appSetting.findUnique({where:{key:workerPrefix+workerId}}),v=w?.value as any;
    if(!w||w.updatedBy!==uid||v.revoked||v.expiresAt<Date.now()||Date.now()-Date.parse(v.lastSeen??'')>60000||!v.lastSeen){res.status(409).json({error:'Connect an online dedicated GPU worker first'});return;}
    if(v.slot){
      const prior=await prisma.appSetting.findUnique({where:{key:prefix+v.slot}});
      if(prior&&!terminal(String((prior.value as any).status))){res.status(409).json({error:'Worker already has an unfinished job'});return;}
    }
    const id=randomUUID(),now=new Date().toISOString();
    const run={id,name:config.name,recipe:'text',profile:config.profile,config,workerId,status:'queued',createdAt:now,updatedAt:now,history:[],codeCommit:IFA_COMMIT,drivePath:'Worker storage / bwenge-runs/'+id};
    await prisma.appSetting.create({data:{key:prefix+id,updatedBy:uid,value:run}});
    const assigned=await prisma.appSetting.updateMany({where:{key:w.key,updatedAt:w.updatedAt},data:{value:{...v,slot:id}}});
    if(assigned.count!==1){
      await prisma.appSetting.update({where:{key:prefix+id},data:{value:{...run,status:'failed',history:[{at:now,message:'Worker reservation changed; submit again',metrics:{}}]}}});
      res.status(409).json({error:'Worker reservation changed; submit again'});return;
    }
    res.status(201).json({runId:id,status:'queued'});
  }catch{res.sendStatus(500);}
});
ifaStudioRouter.post('/worker-jobs/:id/cancel',async(req,res)=>{
  try{
    if(!uuidPattern.test(req.params.id)){res.sendStatus(404);return;}
    const row=await prisma.appSetting.findUnique({where:{key:prefix+req.params.id}}),v=row?.value as any;
    if(!row||row.updatedBy!==owner(req)||!v.workerId){res.sendStatus(404);return;}
    if(v.status!=='queued'){res.status(409).json({error:'Only queued jobs can be cancelled here. Stop an active job on its GPU machine.'});return;}
    const u=await prisma.appSetting.updateMany({where:{key:row.key,updatedAt:row.updatedAt},data:{value:{...v,status:'cancelled',updatedAt:new Date().toISOString()}}});
    res.sendStatus(u.count===1?204:409);
  }catch{res.sendStatus(500);}
});
ifaReportRouter.post('/worker/:id/poll',async(req,res)=>{
  try{
    const id=req.params.id,token=(req.get('authorization')??'').replace(/^Bearer /,'');
    if(!uuidPattern.test(id)||!/^[a-f0-9]{64}$/.test(token)){res.sendStatus(401);return;}
    const row=await prisma.appSetting.findUnique({where:{key:workerPrefix+id}}),v=row?.value as any;
    if(!row||!v||v.revoked||v.expiresAt<Date.now()||typeof v.tokenHash!=='string'||v.tokenHash.length!==64||!timingSafeEqual(Buffer.from(hash(token),'hex'),Buffer.from(v.tokenHash,'hex'))){res.sendStatus(401);return;}
    const g=req.body?.gpu;
    if(!g||typeof g.name!=='string'||!Number.isFinite(g.memoryTotal)||g.memoryTotal<=0||!Number.isFinite(g.memoryUsed)||g.memoryUsed<0||g.memoryUsed>g.memoryTotal){res.sendStatus(400);return;}
    const gpu={name:g.name.slice(0,80),memoryUsed:g.memoryUsed,memoryTotal:g.memoryTotal};
    const heartbeat=await prisma.appSetting.updateMany({where:{key:row.key,updatedAt:row.updatedAt},data:{value:{...v,lastSeen:new Date().toISOString(),gpu}}});
    if(heartbeat.count!==1){res.sendStatus(409);return;}
    if(!v.slot||req.body?.busy===true){res.json({job:null});return;}
    const run=await prisma.appSetting.findUnique({where:{key:prefix+v.slot}}),j=run?.value as any;
    if(!run||run.updatedBy!==row.updatedBy||j.workerId!==id||j.status!=='queued'){res.json({job:null});return;}
    const reportToken=randomBytes(32).toString('hex'),expiresAt=Date.now()+7*86400000,now=new Date().toISOString();
    const claimed=await prisma.appSetting.updateMany({where:{key:run.key,updatedAt:run.updatedAt},data:{value:{...j,status:'preparing',updatedAt:now,gpu,tokenHash:hash(reportToken),expiresAt,history:[{at:now,message:'Dedicated GPU accepted job',metrics:{}}]}}});
    if(claimed.count!==1){res.sendStatus(409);return;}
    res.set('Cache-Control','no-store').json({job:{runId:j.id,config:j.config,codeCommit:j.codeCommit,report:{runId:j.id,reportUrl:'https://bwenge.space/api/ifa-report/'+j.id,token:reportToken,expiresAt:new Date(expiresAt).toISOString(),scope:'report-only'}}});
  }catch{res.sendStatus(500);}
});

// Private, account-scoped durable samples. Never expose these through public reporting APIs.
const datasetPrefix=(uid:string)=>'ifa-dataset:'+hash(uid)+':';
const datasetKinds=['text','speech','vision'] as const;
type DatasetKind=typeof datasetKinds[number];
export function validateDatasetSample(input:unknown,kind:DatasetKind,id:string){
 const b=input as any;
 if(!uuidPattern.test(id)||!datasetKinds.includes(kind)||!b||b.id!==id||b.consent!==true||typeof b.name!=='string'||!b.name.trim()||b.name.length>255)throw Error('Invalid sample or missing permission');
 const base={id,name:b.name.trim(),consent:true as const};
 if(kind==='text'){
  if(typeof b.text!=='string'||b.text.trim().length<80||b.text.length>200000)throw Error('Text must contain 80–200,000 characters');
  return {...base,text:b.text};
 }
 if(typeof b.data!=='string'||b.data.length>Math.ceil(8*1024*1024/3)*4||!b.data.length||b.data.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(b.data))throw Error('Invalid media payload');
 const bytes=Buffer.from(b.data,'base64');
 if(!bytes.length||bytes.length>8*1024*1024||bytes.toString('base64')!==b.data)throw Error('Invalid media payload');
 if(kind==='speech'){
  if(typeof b.text!=='string'||!b.text.trim()||b.text.length>500||typeof b.speaker!=='string'||!/^[A-Za-z0-9_-]{3,40}$/.test(b.speaker))throw Error('Invalid transcript or anonymous speaker code');
  if(b.tts_consent!==undefined||b.voice_id!==undefined){if(b.tts_consent!==true||!['mugisha','gasaro'].includes(b.voice_id))throw Error('Explicit synthesis permission and valid voice identity required');return {...base,data:b.data,text:b.text.trim(),speaker:b.speaker,voice_id:b.voice_id,tts_consent:true};}
  return {...base,data:b.data,text:b.text.trim(),speaker:b.speaker};
 }
 if(typeof b.label!=='string'||!b.label.trim()||b.label.length>80)throw Error('Invalid image class label');
 // Vision Lab exports normalized JPEGs. Reject other data disguised as images.
 if(bytes.length<4||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)throw Error('Expected a normalized JPEG');
 return {...base,data:b.data,label:b.label.normalize('NFC').trim(),...(typeof b.sourcePath==='string'?{sourcePath:b.sourcePath.slice(0,500)}:{})};
}
function datasetKind(value:string):value is DatasetKind{return (datasetKinds as readonly string[]).includes(value);}
ifaStudioRouter.get('/dataset-storage',async(req,res)=>{
 const uid=owner(req);if(!uid){res.sendStatus(403);return;}
 res.set('Cache-Control','no-store').json({scope:hash(uid),maxSamples:1000,maxBytes:30*1024*1024});
});
ifaStudioRouter.get('/dataset-storage/:kind',async(req,res)=>{
 const uid=owner(req),kind=req.params.kind;
 if(!uid||!datasetKind(kind)||req.get('X-IFA-Dataset-Scope')!==hash(uid)){res.sendStatus(403);return;}
 try{
  const rows=await prisma.appSetting.findMany({where:{key:{startsWith:datasetPrefix(uid)+kind+':'},updatedBy:uid},orderBy:{key:'asc'}});
  const samples=rows.map(r=>r.value as any).filter(v=>v&&!v.deleted&&v.sample).map(v=>v.sample);
  res.set('Cache-Control','no-store').json({samples});
 }catch{res.status(500).json({error:'Dataset storage unavailable'});}
});
// Each transaction serializes edits for this account and modality using a durable quota row.
// Retries of the same sample ID are idempotent; deleted IDs cannot be resurrected.
ifaStudioRouter.put('/dataset-storage/:kind/:id',async(req,res)=>{
 const uid=owner(req),kind=req.params.kind,id=req.params.id;
 if(!uid||!datasetKind(kind)||!uuidPattern.test(id)||req.get('X-IFA-Dataset-Scope')!==hash(uid)){res.sendStatus(403);return;}
 let sample:ReturnType<typeof validateDatasetSample>;
 try{sample=validateDatasetSample(req.body,kind,id);}catch(e){res.status(400).json({error:(e as Error).message});return;}
 const prefix=datasetPrefix(uid)+kind+':',key=prefix+id,quota=datasetPrefix(uid)+'quota:'+kind;
 try{
  const result=await prisma.$transaction(async tx=>{
   // Upsert plus update obtains a per-kind database row lock before reading totals.
   await tx.appSetting.upsert({where:{key:quota},create:{key:quota,updatedBy:uid,value:{count:0,bytes:0}},update:{updatedBy:uid}});
   const q=await tx.appSetting.findUniqueOrThrow({where:{key:quota}});
   const totals=q.value as any;
   const row=await tx.appSetting.findUnique({where:{key}}),old=row?.value as any;
   if(old?.deleted)return 'deleted';
   const bytes=Buffer.byteLength(JSON.stringify(sample));
   const count=Number(totals.count)+(old?.sample?0:1),size=Number(totals.bytes)-(old?.bytes??0)+bytes;
   if(count>1000||size>30*1024*1024)return 'limit';
   await tx.appSetting.upsert({where:{key},create:{key,updatedBy:uid,value:{sample,bytes}},update:{value:{sample,bytes}}});
   await tx.appSetting.update({where:{key:quota},data:{value:{count,bytes:size}}});
   return 'saved';
  },{timeout:20000});
  if(result==='deleted'){res.status(410).json({error:'This sample was deleted. Export your local copy before discarding it.'});return;}
  if(result==='limit'){res.status(413).json({error:'Dataset limit reached (1,000 samples or 30 MiB per modality). Export and remove unneeded samples before adding more.'});return;}
  res.sendStatus(204);
 }catch{res.status(503).json({error:'Could not persist sample; retry safely'});}
});
ifaStudioRouter.delete('/dataset-storage/:kind/:id',async(req,res)=>{
 const uid=owner(req),kind=req.params.kind,id=req.params.id;
 if(!uid||!datasetKind(kind)||!uuidPattern.test(id)||req.get('X-IFA-Dataset-Scope')!==hash(uid)){res.sendStatus(403);return;}
 const key=datasetPrefix(uid)+kind+':'+id,quota=datasetPrefix(uid)+'quota:'+kind;
 try{
  await prisma.$transaction(async tx=>{
   await tx.appSetting.upsert({where:{key:quota},create:{key:quota,updatedBy:uid,value:{count:0,bytes:0}},update:{updatedBy:uid}});
   const q=await tx.appSetting.findUniqueOrThrow({where:{key:quota}}),totals=q.value as any;
   const old=(await tx.appSetting.findUnique({where:{key}}))?.value as any;
   if(old?.deleted)return;
   if(!old?.sample){await tx.appSetting.create({data:{key,updatedBy:uid,value:{deleted:true}}});return;}
   await tx.appSetting.update({where:{key},data:{value:{deleted:true}}});
   await tx.appSetting.update({where:{key:quota},data:{value:{count:Math.max(0,Number(totals.count)-1),bytes:Math.max(0,Number(totals.bytes)-(old.bytes??0))}}});
  },{timeout:20000});
  res.sendStatus(204);
 }catch{res.status(503).json({error:'Could not delete sample; retry safely'});}
});
