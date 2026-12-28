"""The final exam: python judge.py lessons_dir best.pt report.json. Run once, on candles that neither taught the brain nor chose it."""
import json, sys, time
from pathlib import Path
import numpy as np, torch
from train import BARS, COST, HEADS, SHAPES, WIDTH, Brain, Market, auc, look, when

NAMES = 'sym_triangle_bull sym_triangle_bear asc_triangle desc_triangle inv_head_shoulders head_shoulders cup_handle inv_cup_handle falling_wedge rising_wedge rectangle_bull rectangle_bear flag_bull flag_bear pennant_bull pennant_bear double_bottom double_top triple_bottom triple_top'.split()
START = when('2026-03-01')
sig = lambda z: 1 / (1 + np.exp(-z))
def spread(v, blocks):
    """Mean of v and its standard error, with every two-day block of one market counted as one."""
    u, k = np.unique(blocks, return_inverse=True); s, n = np.bincount(k, v), np.bincount(k); m = v.mean(); return float(m), float(np.sqrt(((s - m * n) ** 2).sum()) / len(v))

markets = [Market(f) for f in sorted(Path(sys.argv[1]).glob('*.x'))]; model = Brain(); model.load_state_dict(torch.load(sys.argv[2], map_location='cpu', weights_only=True)); model.to('cuda' if torch.cuda.is_available() else 'cpu'); began = time.time()
k, i, t, r, h, b = look(model, markets, START, 9e15, amp=True); when_ = np.array([markets[a].t[c] for a, c in zip(k, i)]); block = (when_ // (4 * BARS * 900_000)).astype(np.int64) * 100 + k; out = {'candles': int(len(k)), 'sides': {}, 'markets': {}, 'shapes': {}, 'patterns': {}}
for d, side in enumerate(('buy', 'sell')):
    ok = ~np.isnan(r[:, d]); p, y, v, z = sig(t[ok, d]), r[ok, d] > COST, r[ok, d] - COST, block[ok]; top = p >= np.quantile(p, 0.9); low = p <= np.quantile(p, 0.1); m, e = spread(v[top], z[top]); a, ae = spread(v, z)
    out['sides'][side] = {'auc': auc(p, y), 'win': float(y.mean()), 'all_r': a, 'all_r_err': ae, 'top_win': float(y[top].mean()), 'low_win': float(y[low].mean()), 'top_r': m, 'top_r_err': e, 'brier': float(((p - y) ** 2).mean()), 'base_brier': float(((y.mean() - y) ** 2).mean())}
    for q, mk in enumerate(markets): s = k[ok] == q; out['markets'].setdefault(mk.name, {})[side] = round(auc(p[s], y[s]), 4) if s.any() else None
for d, n in enumerate(NAMES):
    s = b[:, d] > 0; side = d % 2; out['shapes'][n] = round(auc(h[:, d], s), 4); g = s & ~np.isnan(r[:, side])
    if g.sum() > 50: m, e = spread(r[g, side] - COST, block[g]); out['patterns'][n] = {'times': int(g.sum()), 'win': round(float((r[g, side] > COST).mean()), 3), 'r': round(m, 3), 'err': round(e, 3)}
print(json.dumps(out, indent=1), f'{time.time() - began:.0f} s'); steps = json.loads((Path(sys.argv[2]).parent / 'log.json').read_text()) if (Path(sys.argv[2]).parent / 'log.json').exists() else []
json.dump({'layers': 6, 'width': WIDTH, 'heads': HEADS, 'shapes': SHAPES, 'knownUntil': int(START), 'trainedOn': int(time.time() * 1000), 'markets': len(markets), 'test': {s: {q: round(v, 4) for q, v in x.items()} for s, x in out['sides'].items()}, 'patterns': out['patterns']}, open(sys.argv[3], 'w'))
