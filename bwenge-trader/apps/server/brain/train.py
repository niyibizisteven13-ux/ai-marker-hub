"""Trains the IFA trading brain: the IFA language model's own body (GPT style, 256 wide, 8 heads, 256 steps), reading candles in place of words.

It learns two things at once, on every candle of a window: which of the twenty chart patterns are there, and whether a buy and a sell taken at that
close would have ended in profit (stop 1.5 ATR, target 1.5 times that, 48 candles). Time decides what it may see:
    older candles teach, newer ones choose the best moment to stop, the newest are looked at once, at the end.

    python train.py lessons_dir out_dir [--steps 6000] [--from ifa_run/final]   (--from starts from trained IFA text weights)
"""
import argparse, json, math, struct, time
from datetime import datetime, timezone
from pathlib import Path
import numpy as np, torch
from torch import nn
import torch.nn.functional as F

SEEN, WINDOW, WARM, BARS, COST = 16, 256, 1000, 48, 0.04
WIDTH, HEADS, SHAPES, FIRST = 256, 8, 20, 64      # FIRST: the first step of a window that is asked anything
when = lambda s: datetime.fromisoformat(s).replace(tzinfo=timezone.utc).timestamp() * 1000

class Block(nn.Module):
    def __init__(s, drop):
        super().__init__(); s.ln_1 = nn.LayerNorm(WIDTH); s.c_attn = nn.Linear(WIDTH, 3 * WIDTH); s.a_proj = nn.Linear(WIDTH, WIDTH); s.ln_2 = nn.LayerNorm(WIDTH); s.c_fc = nn.Linear(WIDTH, 4 * WIDTH); s.m_proj = nn.Linear(4 * WIDTH, WIDTH); s.drop = drop
    def forward(s, x):
        b, n, _ = x.shape; q, k, v = (t.view(b, n, HEADS, -1).transpose(1, 2) for t in s.c_attn(s.ln_1(x)).split(WIDTH, 2))
        a = F.scaled_dot_product_attention(q, k, v, is_causal=True, dropout_p=s.drop if s.training else 0.0)
        x = x + F.dropout(s.a_proj(a.transpose(1, 2).reshape(b, n, WIDTH)), s.drop, s.training)
        return x + F.dropout(s.m_proj(F.gelu(s.c_fc(s.ln_2(x)), approximate='tanh')), s.drop, s.training)

class Brain(nn.Module):
    def __init__(s, layers=6, drop=0.1):
        super().__init__(); s.inp = nn.Linear(SEEN + 3, WIDTH); s.pos = nn.Parameter(torch.zeros(WINDOW, WIDTH)); s.h = nn.ModuleList(Block(drop) for _ in range(layers)); s.ln_f = nn.LayerNorm(WIDTH); s.trade = nn.Linear(WIDTH, 2); s.shape = nn.Linear(WIDTH, SHAPES)
        for m in s.modules():
            if isinstance(m, nn.Linear): nn.init.normal_(m.weight, std=0.02); nn.init.zeros_(m.bias)
        nn.init.normal_(s.pos, std=0.02)
        for b in s.h: nn.init.normal_(b.a_proj.weight, std=0.02 / math.sqrt(2 * layers)); nn.init.normal_(b.m_proj.weight, std=0.02 / math.sqrt(2 * layers))
    def forward(s, x):
        x = s.inp(x) + s.pos[:x.size(1)]
        for b in s.h: x = b(x)
        x = s.ln_f(x); return s.trade(x), s.shape(x)

def start_from(model, folder):
    """Copies the body of a trained IFA text model (model.safetensors, GPT-2 names) into the first layers. Words and candles share nothing but the body."""
    raw = (Path(folder) / 'model.safetensors').read_bytes(); n = struct.unpack('<Q', raw[:8])[0]; head = json.loads(raw[8:8 + n]); kinds = {'F32': np.float32, 'F16': np.float16}
    def get(k):
        e = head.get(k) or head['transformer.' + k]; a, b = e['data_offsets']; return torch.from_numpy(np.frombuffer(raw[8 + n + a:8 + n + b], kinds[e['dtype']]).astype(np.float32).reshape(e['shape']).copy())
    used = 0
    for i, b in enumerate(model.h):
        if not any(f'h.{i}.ln_1.weight' in k for k in head): break
        with torch.no_grad():
            for mine, theirs in [('ln_1', 'ln_1'), ('ln_2', 'ln_2'), ('c_attn', 'attn.c_attn'), ('a_proj', 'attn.c_proj'), ('c_fc', 'mlp.c_fc'), ('m_proj', 'mlp.c_proj')]:
                m = getattr(b, mine); w = get(f'h.{i}.{theirs}.weight'); m.weight.copy_(w if w.ndim == 1 else w.T); m.bias.copy_(get(f'h.{i}.{theirs}.bias'))
        used += 1
    return used

class Market:
    def __init__(s, path):
        s.name = path.stem; s.v = np.fromfile(path, np.float32).reshape(-1, SEEN + 6); s.t = np.fromfile(path.with_suffix('.t')); s.m = np.fromfile(path.with_suffix('.m'), np.uint32).reshape(-1, 2)
    def range(s, a, b): i, j = np.searchsorted(s.t, [a, b]); return max(i, WARM), j

# Upside down, a buy is a sell, a high is a low, and every bullish shape is its bearish twin: twice the lessons, and no lean to one side.
FLIP = np.array([-1, 1, 1, -1, 1, -1, -1, -1, -1, -1, -1, -1, 1, 1, 1, 1], np.float32); SWAP = [0, 2, 1] + list(range(3, SEEN)); TWIN = [i ^ 1 for i in range(SHAPES)]
def window(m, i, flip=False):
    v = m.v[i:i + WINDOW]; x = np.empty((WINDOW, SEEN + 3), np.float32); x[:, :SEEN] = v[:, :SEEN]; c0, a0 = v[0, SEEN], v[0, SEEN + 3]
    x[:, SEEN:] = np.clip((v[:, SEEN:SEEN + 3] - c0) / a0 * 0.1, -5, 5); r = v[:, SEEN + 4:SEEN + 6]; bits = (m.m[i:i + WINDOW, 0][:, None] >> np.arange(SHAPES, dtype=np.uint32) & 1).astype(np.float32)
    if flip: x[:, :SEEN] = x[:, SWAP] * FLIP; x[:, SEEN:] = -x[:, [SEEN, SEEN + 2, SEEN + 1]]; r = r[:, ::-1]; bits = bits[:, TWIN]
    return x, r, bits
def batch(items): x, r, b = zip(*items); return torch.from_numpy(np.stack(x)), torch.from_numpy(np.stack(r).copy()), torch.from_numpy(np.stack(b))

def auc(p, y):
    o = np.argsort(p, kind='stable'); y = y[o]; pos = y.sum(); neg = len(y) - pos
    return float((np.nonzero(y)[0].sum() + pos - pos * (pos + 1) / 2) / (pos * neg)) if pos and neg else 0.5

@torch.inference_mode()
def look(model, markets, a, b, step=WINDOW - FIRST, most=None, bs=64, amp=None):
    """Every candle of a time span once: what the brain said, what a buy and a sell came to, and the shapes."""
    model.eval(); out = []; dev = next(model.parameters()).device
    for k, m in enumerate(markets):
        i, j = m.range(a, b); starts = list(range(i - FIRST, j - WINDOW, step)); starts = starts if not most or len(starts) <= most else starts[::max(1, len(starts) // most)]
        for q in range(0, len(starts), bs):
            part = starts[q:q + bs]; x, r, s = batch([window(m, z) for z in part])
            with torch.autocast(dev.type, torch.float16 if dev.type == 'cuda' else torch.bfloat16, enabled=bool(amp)): t, h = model(x.to(dev))
            idx = np.stack([np.arange(z + FIRST, z + WINDOW) for z in part]); f = lambda u: u[:, FIRST:].float().cpu().reshape(-1, u.shape[-1]).numpy(); out.append((np.full(idx.size, k), idx.ravel(), f(t), f(r), f(h), f(s)))
    model.train(); return [np.concatenate(z) for z in zip(*out)]

def main():
    p = argparse.ArgumentParser(); p.add_argument('lessons'); p.add_argument('out'); p.add_argument('--steps', type=int, default=6000); p.add_argument('--batch', type=int, default=32); p.add_argument('--lr', type=float, default=3e-4); p.add_argument('--layers', type=int, default=6); p.add_argument('--drop', type=float, default=0.1)
    p.add_argument('--teach-until', default='2025-07-01'); p.add_argument('--choose-until', default='2026-03-01'); p.add_argument('--from', dest='source'); p.add_argument('--resume', help='a last.pt to go on from'); p.add_argument('--at', type=int, default=0, help='the step it was saved at, if it does not say'); p.add_argument('--every', type=int, default=500); p.add_argument('--seed', type=int, default=7); a = p.parse_args()
    torch.manual_seed(a.seed); rng = np.random.default_rng(a.seed); out = Path(a.out); out.mkdir(parents=True, exist_ok=True); gap = BARS * 900_000
    markets = [Market(f) for f in sorted(Path(a.lessons).glob('*.x'))]; t1, t2 = when(a.teach_until), when(a.choose_until); spans = [m.range(0, t1 - gap) for m in markets]; sizes = np.array([max(0, j - i - WINDOW) for i, j in spans], float)
    dev = 'cuda' if torch.cuda.is_available() else 'cpu'; model = Brain(a.layers, a.drop).to(dev); print('on', torch.cuda.get_device_name() if dev == 'cuda' else 'the processor', flush=True); print('parameters', sum(q.numel() for q in model.parameters()), 'candles to learn from', int(sizes.sum()), flush=True)
    if a.source: print('layers started from the IFA text model:', start_from(model, a.source), flush=True)
    amp = dev == 'cuda' or 'amx_bf16' in Path('/proc/cpuinfo').read_text() or 'avx512_bf16' in Path('/proc/cpuinfo').read_text()
    decay = [q for q in model.parameters() if q.ndim > 1]; rest = [q for q in model.parameters() if q.ndim < 2]; opt = torch.optim.AdamW([{'params': decay, 'weight_decay': 0.1}, {'params': rest, 'weight_decay': 0}], lr=a.lr, betas=(0.9, 0.95)); scale = torch.amp.GradScaler('cuda', enabled=dev == 'cuda')
    rate = lambda s: a.lr * min(1, (s + 1) / 300) * (0.05 + 0.95 * 0.5 * (1 + math.cos(math.pi * s / a.steps))); best, seen, began = -1.0, [0.0, 0.0], time.time(); log = []; first = 0
    if a.resume:
        z = torch.load(a.resume, weights_only=True, map_location=dev); full = 'model' in z; model.load_state_dict(z['model'] if full else z); first = z['step'] if full else a.at; best = z['best'] if full else best
        if full: opt.load_state_dict(z['opt']); log = z.get('log', [])
        if full and z.get('scale'): scale.load_state_dict(z['scale'])
        rng = np.random.default_rng([a.seed, first]); print('goes on from step', first, flush=True)
    for s in range(first, a.steps):
        for g in opt.param_groups: g['lr'] = rate(s) * min(1, (s - first + 1) / 50)
        ks = rng.choice(len(markets), a.batch, p=sizes / sizes.sum()); x, r, b = batch([window(markets[k], int(rng.integers(spans[k][0] - FIRST, spans[k][1] - WINDOW)), rng.random() < 0.5) for k in ks]); x, r, b = x.to(dev), r[:, FIRST:].to(dev), b[:, FIRST:].to(dev)
        with torch.autocast(dev, torch.float16 if dev == 'cuda' else torch.bfloat16, enabled=amp): t, h = model(x)
        t, h = t[:, FIRST:].float(), h[:, FIRST:].float(); ok = ~torch.isnan(r); trade = F.binary_cross_entropy_with_logits(t[ok], (r[ok] > COST).float()); shape = F.binary_cross_entropy_with_logits(h, b); loss = trade + 2 * shape
        opt.zero_grad(set_to_none=True); scale.scale(loss).backward(); scale.unscale_(opt); nn.utils.clip_grad_norm_(model.parameters(), 1); scale.step(opt); scale.update(); seen[0] += trade.item(); seen[1] += shape.item()
        if (s + 1) % 100 == 0: print(s + 1, 'trade %.4f shape %.4f  %.0f s' % (seen[0] / 100, seen[1] / 100, time.time() - began), flush=True); seen = [0.0, 0.0]
        if (s + 1) % a.every == 0 or s + 1 == a.steps:
            _, _, tr, rr, hh, bb = look(model, markets, t1, t2 - gap, most=40, amp=amp); okk = ~np.isnan(rr[:, 0]); q = [auc(tr[okk, d], rr[okk, d] > COST) for d in (0, 1)]; w = [auc(hh[:, d], bb[:, d]) for d in range(SHAPES)]; score = sum(q) / 2; log.append({'step': s + 1, 'buy': q[0], 'sell': q[1], 'shapes': float(np.mean(w))})
            print('  newer candles: buy %.4f sell %.4f shapes %.3f%s' % (*q, np.mean(w), '  best' if score > best else ''), flush=True)
            if score > best: best = score; torch.save(model.state_dict(), out / 'best.pt')
            torch.save({'model': model.state_dict(), 'opt': opt.state_dict(), 'step': s + 1, 'best': best, 'log': log, 'scale': scale.state_dict()}, out / 'last.new'); (out / 'last.new').replace(out / 'last.pt')
    (out / 'log.json').write_text(json.dumps(log))
if __name__ == '__main__': main()
