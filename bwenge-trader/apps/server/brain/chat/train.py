"""Teaches Lite's own model to answer like a professional. It learns a small file (LoRA) that is laid over the model the server already has.
python train.py <model> <lessons.jsonl[.gz]> <keep folder> [--hours 3] [--epochs 2]      Run it again after a stop: it goes on from the last save.
A lesson is one line: {"system": "...", "turns": [["user", "..."], ["assistant", "..."]], "learn": "last" or "all", "held": true for the test}."""
import argparse, gzip, json, math, os, random, time
import torch
from peft import LoraConfig, get_peft_model, get_peft_model_state_dict, set_peft_model_state_dict
from transformers import AutoModelForCausalLM, AutoTokenizer

p = argparse.ArgumentParser(); p.add_argument('model'); p.add_argument('lessons'); p.add_argument('keep')
p.add_argument('--hours', type=float, default=3.0); p.add_argument('--epochs', type=float, default=2.0); p.add_argument('--rank', type=int, default=8); p.add_argument('--lr', type=float, default=2e-4)
p.add_argument('--tokens', type=int, default=6000, help='tokens in one batch'); p.add_argument('--gather', type=int, default=4, help='batches in one step'); p.add_argument('--every', type=int, default=50); p.add_argument('--kind', choices=['fp32', 'bf16', 'fp16'], help='left out, the machine decides'); p.add_argument('--start', default='', help='an earlier keep folder to build on'); p.add_argument('--longest', type=int, default=4096)
o = p.parse_args(); os.makedirs(o.keep, exist_ok=True); random.seed(7); torch.manual_seed(7); gpu = torch.cuda.is_available(); where = 'cuda' if gpu else 'cpu'
# A T4 has no real bf16: there half precision needs its losses scaled.
kind = torch.float32 if not gpu else torch.bfloat16 if torch.cuda.is_bf16_supported(including_emulation=False) else torch.float16
if o.kind: kind = {'fp32': torch.float32, 'bf16': torch.bfloat16, 'fp16': torch.float16}[o.kind]
tok = AutoTokenizer.from_pretrained(o.model)

# Exactly what the llama.cpp server feeds the model with thinking off. Only what the assistant writes is learned.
THINK, STOP = '<think>\n\n</think>\n\n', '<|im_end|>'
ids = lambda s: tok(s, add_special_tokens=False)['input_ids']
def read(row):
    x = ids(f'<|im_start|>system\n{row["system"]}{STOP}\n'); y = [-100] * len(x); last = len(row['turns']) - 1
    for i, (who, text) in enumerate(row['turns']):
        if who == 'user': a = ids(f'<|im_start|>user\n{text}{STOP}\n'); x += a; y += [-100] * len(a); continue
        learn = i == last or row.get('learn') == 'all'; a = ids(f'<|im_start|>assistant\n{THINK if learn else ""}'); b = ids(text + STOP); c = ids('\n'); x += a + b + c; y += [-100] * len(a) + (b if learn else [-100] * len(b)) + [-100] * len(c)
    return x, y
rows = [json.loads(s) for s in (gzip.open if o.lessons.endswith('.gz') else open)(o.lessons, 'rt', encoding='utf-8')]
test = [read(r) for r in rows if r.get('held')]; train = [read(r) for r in rows if not r.get('held')]; long = [t for t in train if len(t[0]) > o.longest]; train = [t for t in train if len(t[0]) <= o.longest]
print(f'{len(train)} lessons, {len(test)} kept for the test, {len(long)} too long and left out. {sum(len(t[0]) for t in train) / 1e6:.1f} million tokens.', flush=True)

def batches(data, mix):
    """Lessons of about the same length go together, so little is filled up with nothing."""
    order = sorted(range(len(data)), key=lambda i: len(data[i][0]) + (mix.random() * 60 if mix else 0)); out, now = [], []
    for i in order:
        if now and (len(now) + 1) * len(data[i][0]) > o.tokens: out.append(now); now = []
        now.append(i)
    if now: out.append(now)
    if mix: mix.shuffle(out)
    return out
def pack(data, which):
    n = max(len(data[i][0]) for i in which); x = torch.full((len(which), n), tok.pad_token_id); y = torch.full((len(which), n), -100); m = torch.zeros((len(which), n), dtype=torch.long)
    for k, i in enumerate(which): a, b = data[i]; x[k, :len(a)] = torch.tensor(a); y[k, :len(b)] = torch.tensor(b); m[k, :len(a)] = 1
    return x.to(where), y.to(where), m.to(where)

base = AutoModelForCausalLM.from_pretrained(o.model, dtype=kind).to(where); base.config.use_cache = False
base.gradient_checkpointing_enable(gradient_checkpointing_kwargs={'use_reentrant': False}); base.enable_input_require_grads()
parts = ['q_proj', 'k_proj', 'v_proj', 'o_proj', 'gate_proj', 'up_proj', 'down_proj', 'in_proj_qkv', 'out_proj']
net = get_peft_model(base, LoraConfig(r=o.rank, lora_alpha=o.rank * 2, lora_dropout=0.05, target_modules=parts, bias='none', task_type='CAUSAL_LM'))
mine = [w for w in net.parameters() if w.requires_grad]
for w in mine: w.data = w.data.float()
print(f'{sum(w.numel() for w in mine) / 1e6:.1f} million numbers to learn, {kind}.', flush=True)
def loss_of(data, which):
    """The sum of the losses over what is learned, and how many tokens that is. Only those places go through the last, very wide layer."""
    x, y, m = pack(data, which)
    with torch.autocast(where, dtype=kind, enabled=kind != torch.float32):
        h = net.base_model.model.model(input_ids=x, attention_mask=m, use_cache=False).last_hidden_state[:, :-1]; keep = y[:, 1:] != -100; out = net.base_model.model.lm_head(h[keep])
    return torch.nn.functional.cross_entropy(out.float(), y[:, 1:][keep], reduction='sum'), int(keep.sum())
@torch.no_grad()
def judge():
    net.eval(); a = b = 0
    for w in batches(test, None): s, n = loss_of(test, w); a += s.item(); b += n
    net.train(); return a / max(1, b)

opt = torch.optim.AdamW(mine, lr=o.lr, weight_decay=0.01, betas=(0.9, 0.99)); scale = torch.amp.GradScaler('cuda', enabled=gpu and kind == torch.float16)
plan = []; mix = random.Random(11)
while len(plan) < o.epochs * len(batches(train, None)): plan += batches(train, mix)
plan = plan[:max(o.gather, math.ceil(o.epochs * len(batches(train, None))))]; total = max(1, len(plan) // o.gather)
step, spent, best, before, saved = 0, 0.0, float('inf'), None, f'{o.keep}/last.pt'
def save():
    torch.save({'net': get_peft_model_state_dict(net), 'opt': opt.state_dict(), 'scale': scale.state_dict(), 'step': step, 'spent': spent, 'best': best, 'before': before, 'total': total}, saved + '.part'); os.replace(saved + '.part', saved)
if os.path.exists(saved):
    k = torch.load(saved, map_location='cpu', weights_only=True); set_peft_model_state_dict(net, k['net']); opt.load_state_dict(k['opt']); scale.load_state_dict(k['scale']); step, spent, best, before, total = k['step'], k['spent'], k['best'], k['before'], k['total']; print(f'Going on from step {step} of {total}.', flush=True)
elif o.start and os.path.exists(f'{o.start}/best/adapter_model.safetensors'):
    from safetensors.torch import load_file
    set_peft_model_state_dict(net, load_file(f'{o.start}/best/adapter_model.safetensors')); print('Building on what was learned before.', flush=True)
began = time.time()
def wider():
    """Half precision overflowed. bf16 has room for larger numbers. Slower on a T4, but it learns."""
    global kind, scale
    if kind != torch.float16: raise SystemExit('The numbers overflow on this machine too. Choose another GPU.')
    print('Half precision overflows here. Going on in bf16, which is slower.', flush=True); kind = torch.bfloat16; base.to(kind); scale = torch.amp.GradScaler('cuda', enabled=False)
    for w in mine: w.data = w.data.float()
if before is None:
    before = judge()
    if not math.isfinite(before): wider(); before = judge()
    print(f'Before this training, the error on the test lessons is {before:.3f}.', flush=True)
    judging = time.time() - began
else: judging = 0.0
bad = 0
net.train(); began = time.time() - spent; start, lately = step, []; first = None
while step < total:
    # The first steps show how fast this machine is. The rest is cut to fit the hours, so the learning always ends calmly.
    if step == start + 5: first = time.time()
    if step == start + 25 and first:
        each = (time.time() - first) / 20 + judging / (2 * o.every); fit = step + int(max(1, (o.hours * 3600 - (time.time() - began)) / each))
        if fit < total: total = fit
        print(f'About {each:.1f} s a step: {(total - step) * each / 60:.0f} minutes to go.', flush=True)
    warm = max(1, min(40, total // 10)); pace = o.lr * (min(1, (step + 1) / warm) if step < warm else 0.05 + 0.95 * 0.5 * (1 + math.cos(math.pi * (step - warm) / max(1, total - warm))))
    for g in opt.param_groups: g['lr'] = pace
    group = [plan[(step * o.gather + j) % len(plan)] for j in range(o.gather)]; words = sum(sum(t != -100 for t in train[i][1]) for w in group for i in w); a = 0.0
    for w in group: s, _ = loss_of(train, w); scale.scale(s / words).backward(); a += s.item() / words
    if not math.isfinite(a):
        opt.zero_grad(set_to_none=True); bad += 1; step += 1
        if bad >= 5: wider(); bad = 0
        continue
    bad = 0
    scale.unscale_(opt); torch.nn.utils.clip_grad_norm_(mine, 1.0); scale.step(opt); scale.update(); opt.zero_grad(set_to_none=True); step += 1; lately = (lately + [a])[-20:]
    if step % 10 == 0: print(f'step {step} of {total}   error {sum(lately) / len(lately):.3f}   {(time.time() - began) / 60:.0f} min', flush=True)
    if step % (2 * o.every) == 0 or step == total:
        now = judge(); better = now < best; print(f'   test error {now:.3f}{"  (best so far)" if better else ""}', flush=True)
        if better: best = now; net.save_pretrained(f'{o.keep}/best')
    if step % o.every == 0 or step == total: spent = time.time() - began; save()
assert os.path.isdir(f'{o.keep}/best'), 'Nothing was learned.'
json.dump({'model': o.model, 'steps': step, 'minutes': round(spent / 60), 'before': round(before, 4), 'after': round(best, 4), 'lessons': len(train), 'test': len(test)}, open(f'{o.keep}/report.json', 'w'))
print(f'Done. The error on lessons it never saw went from {before:.3f} to {best:.3f}.')
