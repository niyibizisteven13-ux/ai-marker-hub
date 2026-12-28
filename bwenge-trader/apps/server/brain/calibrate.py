"""Makes the brain say buy and sell chances as sure as it has earned: python calibrate.py lessons_dir best.pt|ifa-brain.bin out.pt

Long training leaves it too sure of itself. The candles that chose it (never the final test) say how far to pull its chances back towards the usual rate.
Only the last layer of buy and sell is scaled. The shapes stay exactly as they are.
"""
import json, struct, sys
from pathlib import Path
import numpy as np, torch
from train import BARS, COST, FIRST, Brain, Market, look, when

def load(path):
    """The weights of a .pt, or of a file written for the server."""
    if not str(path).endswith('.bin'): return torch.load(path, map_location='cpu', weights_only=True)
    b = Path(path).read_bytes(); kind, n = struct.unpack('<II', b[:8]); assert kind == 0x31414649, 'not a brain file'; at, w, s = json.loads(b[8:8 + n])['at'], np.frombuffer(b[8 + n:], '<f2'), Brain().state_dict(); assert set(at) == set(s)
    return {k: torch.from_numpy(w[at[k][0]:at[k][0] + at[k][1]].astype(np.float32)).reshape(v.shape) for k, v in s.items()}

def fit(z, y):
    """The slope and offset that bring the chances closest to what happened. Never sharper than it was, never turned round."""
    a, b = 1.0, 0.0
    for _ in range(50):
        p = 1 / (1 + np.exp(-(a * z + b))); g = np.array([((p - y) * z).mean(), (p - y).mean()]); w = p * (1 - p); H = np.array([[(w * z * z).mean(), (w * z).mean()], [(w * z).mean(), w.mean()]]); a, b = np.array([a, b]) - np.linalg.solve(H + 1e-9 * np.eye(2), g)
    if not 0 <= a <= 1: a = min(1.0, max(0.0, a)); b = np.log(y.mean() / (1 - y.mean())) - a * z.mean()
    return float(a), float(b)

if __name__ == '__main__':
    markets = [Market(f) for f in sorted(Path(sys.argv[1]).glob('*.x'))]; state = load(sys.argv[2]); model = Brain(); model.load_state_dict(state); model.to('cuda' if torch.cuda.is_available() else 'cpu')
    _, _, t, r, _, _ = look(model, markets, when('2025-07-01'), when('2026-03-01') - BARS * 900_000, most=120, amp=True)
    for d, side in enumerate(('buy', 'sell')):
        ok = ~np.isnan(r[:, d]); z, y = t[ok, d].astype(np.float64), (r[ok, d] > COST).astype(np.float64); a, b = fit(z, y); state['trade.weight'][d] *= a; state['trade.bias'][d] = state['trade.bias'][d] * a + b
        far = lambda q: float((1 / (1 + np.exp(-q)) - y.mean() >= 0.05).mean()); print(f'{side}: scaled by {a:.3f}; says 5 points better than usual on {far(z):.1%} of candles, now {far(a * z + b):.1%}')
    torch.save(state, sys.argv[3])
