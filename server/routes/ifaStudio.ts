import { Router } from 'express';
import { randomUUID } from 'node:crypto';

export const IFA_COMMIT = '5c6b6bd25ddee28938a5b2a8c2b280d3c194ba85';
const repo = 'https://github.com/niyibizisteven13-ux/Bwenge.IFA.git';
type Recipe = 'text' | 'speech';
const cell = (source: string) => ({ cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: source.split('\n').map(s => s + '\n') });

export function makeIfaNotebook(body: unknown, runId: string = randomUUID()) {
  const b = body as { recipe?: Recipe; steps?: number; articles?: number; epochs?: number } | null;
  if (!b || !['text','speech'].includes(b.recipe ?? '')) throw new Error('Choose text or speech recognition');
  const recipe = b.recipe;
  const steps = b.steps ?? 300;
  const articles = b.articles ?? 1000;
  const epochs = b.epochs ?? 10;
  if (![steps, articles, epochs].every(Number.isInteger) || steps < 100 || steps > 3000 || articles < 100 || articles > 5000 || epochs < 1 || epochs > 50) throw new Error('Training settings are outside the supported range');
  if (!/^[a-f0-9-]{36}$/.test(runId)) throw new Error('Invalid run ID');
  const root = '/content/drive/MyDrive/IFA-native';
  const out = root + '/bwenge-runs/' + runId;
  const setup = [
    'from google.colab import drive',
    'from pathlib import Path',
    'import subprocess, sys, torch',
    'drive.mount("/content/drive")',
    'assert torch.cuda.is_available(), "Select Runtime > Change runtime type > GPU"',
    'print("GPU:", torch.cuda.get_device_name(0))',
    'ROOT = Path(' + JSON.stringify(root) + ')',
    'OUT = Path(' + JSON.stringify(out) + ')',
    'OUT.mkdir(parents=True, exist_ok=True)',
    'REPO = Path("/content/ifa-pinned-' + IFA_COMMIT.slice(0,12) + '")',
    'def run(*args): subprocess.run([str(x) for x in args], check=True)',
    'if not REPO.exists():',
    '    run("git", "clone", ' + JSON.stringify(repo) + ', REPO)',
    'run("git", "-C", REPO, "checkout", "--detach", ' + JSON.stringify(IFA_COMMIT) + ')',
    'run(sys.executable, "-m", "pip", "install", "-q", "datasets>=3,<5", "transformers>=4.46,<5", "tokenizers", "accelerate", "soundfile")',
  ].join('\n');
  const training = recipe === 'text' ? [
    'CORPUS = OUT / "corpus"',
    'if not (CORPUS / "latest_snapshot.txt").exists():',
    '    run(sys.executable, "-u", REPO/"scripts/kinyarwanda_corpus.py", "--root", CORPUS, "--wiki", ' + articles + ')',
    'snapshot = (CORPUS/"latest_snapshot.txt").read_text().strip()',
    'run(sys.executable, "-u", REPO/"scripts/native_scale_pretrain.py", "--languages", "rw", "--profile", "5m", "--data", snapshot, "--out", OUT/"model", "--steps", ' + steps + ', "--batch", 4, "--accum", 8)',
  ].join('\n') : [
    'VOICE = ROOT/"studio"/"voice_rw"',
    'assert (VOICE/"manifest.jsonl").exists(), "Add consented recordings using IFA Voice Studio first"',
    'run(sys.executable, "-u", REPO/"scripts/kinyarwanda_asr_train.py", "--root", VOICE, "--out", OUT/"model", "--epochs", ' + epochs + ')',
  ].join('\n');
  return { nbformat: 4, nbformat_minor: 0, metadata: { kernelspec: { name:'python3', display_name:'Python 3', language:'python' }, accelerator:'GPU', colab:{ provenance:[] } }, cells:[
    {cell_type:'markdown', metadata:{}, source:['# Bwenge IFA Studio — Kinyarwanda training\n','Run this notebook in Colab with a GPU. Authorize Drive when prompted. Training and evaluation are real; this notebook does not expose a remote-control service.\n','Run ID: '+runId+'\n','Code commit: '+IFA_COMMIT+'\n']},
    cell(setup), cell(training), cell('from google.colab import files\nmetrics = OUT/"model"/"metrics.json"\nassert metrics.is_file(), "Training has not produced metrics yet"\nprint(metrics.read_text())\nfiles.download(str(metrics))\nprint("Artifacts are saved in", OUT)')
  ]};
}
export const ifaStudioRouter = Router();
ifaStudioRouter.post('/notebook', (req,res) => {
  try {
    const notebook = makeIfaNotebook(req.body);
    res.set('Cache-Control','no-store');
    res.attachment('IFA_Kinyarwanda_Training.ipynb').type('application/json').send(JSON.stringify(notebook,null,2));
  } catch (e) {
    res.status(400).json({error: e instanceof Error ? e.message : 'Invalid training settings'});
  }
});
