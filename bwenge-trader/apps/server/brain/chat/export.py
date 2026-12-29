"""From what was learned to the small file the server lays over its model:  python export.py <model> <keep folder> <llama.cpp folder> <out.gguf>"""
import glob, hashlib, json, os, shutil, subprocess, sys, tempfile
from huggingface_hub import snapshot_download
model, keep, engine, out = sys.argv[1:5]; here = model if os.path.isdir(model) else snapshot_download(model, allow_patterns=['*.json', '*.txt', '*.jinja'], ignore_patterns=['*.index.json'])
with tempfile.TemporaryDirectory() as t:
    for f in glob.glob(f'{here}/*.json') + glob.glob(f'{here}/*.txt') + glob.glob(f'{here}/*.jinja'):
        if not f.endswith('.index.json'): shutil.copy(f, t)  # that one names the weights, which are not here and not needed
    c = json.load(open(f'{t}/config.json')); inner = c.get('text_config', c); inner['mtp_num_hidden_layers'] = inner.get('mtp_num_hidden_layers') or 1; json.dump(c, open(f'{t}/config.json', 'w'))
    subprocess.run([sys.executable, f'{engine}/convert_lora_to_gguf.py', f'{keep}/best', '--base', t, '--outfile', out, '--outtype', 'f16'], check=True, env={**os.environ, 'PYTHONPATH': f'{engine}/gguf-py'})
report = json.load(open(f'{keep}/report.json')); report['sha256'] = hashlib.sha256(open(out, 'rb').read()).hexdigest(); json.dump(report, open(out.replace('.gguf', '.json'), 'w')); print(f'{out}: {os.path.getsize(out) / 1e6:.0f} MB')
