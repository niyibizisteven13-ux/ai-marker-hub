import React, {useState} from 'react';
import { authFetch } from '../utils/authFetch';
import { Brain, Cpu, Mic, Image, Database, Github, Download, ExternalLink, ShieldCheck, FileText } from 'lucide-react';

const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
const field = 'w-full rounded-lg border border-slate-300 bg-white p-2.5 text-slate-900';
export default function IfaStudioPage() {
  const [recipe,setRecipe]=useState<'text'|'speech'>('text');
  const [steps,setSteps]=useState(300);
  const [articles,setArticles]=useState(1000);
  const [epochs,setEpochs]=useState(10);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const [metrics,setMetrics]=useState<unknown>(null);
  async function exportNotebook() {
    setBusy(true);setStatus('');
    try {
      const res=await authFetch('/api/ifa/notebook',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({recipe,steps,articles,epochs})});
      if(!res.ok)throw new Error('Notebook export failed. An administrator session and valid settings are required.');
      const url=URL.createObjectURL(await res.blob());
      const a=document.createElement('a');a.href=url;a.download='IFA_Kinyarwanda_Training.ipynb';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      setStatus('Notebook exported. Upload it to Colab, select GPU and run all cells. Authorize Google Drive when prompted.');
    } catch(e){setStatus(e instanceof Error?e.message:'Export failed');}finally{setBusy(false);}
  }
  async function importMetrics(file?:File){
    if(!file)return;
    try{
      if(file.size>1024*1024)throw new Error('Metrics file must be under 1 MB.');
      const data:unknown=JSON.parse(await file.text());
      if(!data||typeof data!=='object')throw new Error('Expected a JSON object or array.');
      setMetrics(data);setStatus('Report loaded locally. This is an imported report, not verified live telemetry.');
    }catch(e){setStatus(e instanceof Error?e.message:'Invalid report');}
  }
  return <main className="min-h-screen overflow-y-auto bg-slate-50 text-slate-900">
    <header className="border-b border-slate-200 bg-white"><div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
      <div className="flex items-center gap-3"><div className="rounded-xl bg-slate-900 p-3 text-white"><Brain size={24}/></div><div><h1 className="text-xl font-semibold">IFA Studio</h1><p className="text-xs text-slate-500">Bwenge · Native AI development</p></div></div>
      <a href="/" className="text-sm text-slate-600 hover:underline">Back to Bwenge</a>
    </div></header>
    <div className="mx-auto max-w-6xl space-y-6 px-5 py-8">
      <div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-teal-700"><ShieldCheck size={15}/> Administrator workspace</p><h2 className="mt-2 text-3xl font-semibold tracking-tight">Build intelligence in Kinyarwanda.</h2><p className="mt-2 text-slate-600">Configure real training runs, execute on Colab and retain results in your Google Drive.</p></div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className={card}><Github size={20}/><h3 className="mt-3 font-semibold">Source code</h3><a className="text-sm text-blue-700 underline" href="https://github.com/niyibizisteven13-ux/Bwenge.IFA" target="_blank" rel="noreferrer">Bwenge.IFA repository</a><p className="mt-2 text-xs text-slate-500">Pinned revision per notebook</p></div>
        <div className={card}><Cpu size={20}/><h3 className="mt-3 font-semibold">Google Colab</h3><p className="text-sm text-slate-600">Notebook handoff</p><p className="mt-2 text-xs text-slate-500">GPU status is checked in Colab, not live here.</p></div>
        <div className={card}><Database size={20}/><h3 className="mt-3 font-semibold">Google Drive</h3><p className="text-sm text-slate-600">User-authorized storage</p><p className="mt-2 text-xs text-slate-500">Mounted in the notebook after consent.</p></div>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <section className={card}><h3 className="text-lg font-semibold">Create training run</h3><p className="text-sm text-slate-500">Kinyarwanda · random-initialized native models</p>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <button onClick={()=>setRecipe('text')} className={'rounded-xl border p-3 text-left '+(recipe==='text'?'border-teal-600 bg-teal-50':'border-slate-200')}><FileText size={20}/><span className="mt-2 block font-medium">Language</span><span className="text-xs text-slate-500">Pretraining</span></button>
            <button onClick={()=>setRecipe('speech')} className={'rounded-xl border p-3 text-left '+(recipe==='speech'?'border-teal-600 bg-teal-50':'border-slate-200')}><Mic size={20}/><span className="mt-2 block font-medium">Voice</span><span className="text-xs text-slate-500">Recognition</span></button>
            <div className="rounded-xl border border-dashed border-slate-200 p-3 text-slate-500"><Image size={20}/><span className="mt-2 block font-medium">Vision</span><span className="text-xs">Not implemented</span></div>
          </div>
          {recipe==='text'?<div className="mt-5 grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium">Wikipedia article target<input className={field} type="number" min={100} max={5000} value={articles} onChange={e=>setArticles(Number(e.target.value))}/></label><label className="text-sm font-medium">Optimizer steps<input className={field} type="number" min={100} max={3000} value={steps} onChange={e=>setSteps(Number(e.target.value))}/></label><p className="text-sm text-slate-500 sm:col-span-2">Uses the 5m profile and a Kinyarwanda-only corpus. Larger profiles remain separate research experiments.</p></div>:<div className="mt-5 space-y-3"><label className="block text-sm font-medium">Epochs<input className={field} type="number" min={1} max={50} value={epochs} onChange={e=>setEpochs(Number(e.target.value))}/></label><p className="text-sm text-slate-600">Requires consented 16 kHz recordings and transcripts previously collected in Drive at IFA-native/studio/voice_rw. Speech synthesis is not included.</p></div>}
          <button disabled={busy} onClick={()=>void exportNotebook()} className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"><Download size={18}/>{busy?'Exporting…':'Export GPU notebook'}</button>
        </section>
        <aside className={card}><h3 className="font-semibold">Compute workflow</h3><ol className="mt-4 list-decimal space-y-3 pl-5 text-sm text-slate-600"><li>Export a notebook.</li><li>Open Colab and upload it.</li><li>Select GPU and run all cells.</li><li>Authorize Drive access.</li><li>Download the evaluation report and import it below.</li></ol><a href="https://colab.research.google.com/" target="_blank" rel="noreferrer" className="mt-5 flex items-center justify-center gap-2 rounded-xl border border-slate-300 p-3 text-sm font-medium">Open Colab <ExternalLink size={15}/></a><p className="mt-3 text-xs text-slate-500">Free Colab requires active notebook use. No remote GPU worker is connected.</p></aside>
      </div>
      {status&&<p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm">{status}</p>}
      <section className={card}><h3 className="font-semibold">Evaluation reports</h3><p className="mt-1 text-sm text-slate-500">Import metrics.json from your completed run. Private, browser-only preview.</p><input className="mt-4 block max-w-full text-sm" type="file" accept=".json,application/json" onChange={e=>void importMetrics(e.target.files?.[0])}/>{metrics!==null&&<pre className="mt-4 max-h-96 overflow-auto rounded-xl bg-slate-950 p-4 text-xs text-slate-100">{JSON.stringify(metrics,null,2)}</pre>}</section>
    </div>
  </main>;
}
