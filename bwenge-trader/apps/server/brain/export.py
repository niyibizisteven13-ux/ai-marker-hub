"""Writes a trained brain for the server: python export.py best.pt report.json ifa-brain.bin"""
import json, struct, sys
import numpy as np, torch
state = torch.load(sys.argv[1], map_location='cpu', weights_only=True); info = json.load(open(sys.argv[2])); at, parts, n = {}, [], 0
for k, v in state.items(): q = v.float().numpy().astype('<f2').ravel(); at[k] = [n, q.size]; parts.append(q); n += q.size
head = json.dumps({'info': {**info, 'parameters': n}, 'at': at}, separators=(',', ':')).encode(); head += b' ' * (-len(head) % 8)
with open(sys.argv[3], 'wb') as f: f.write(struct.pack('<II', 0x31414649, len(head))); f.write(head); [f.write(p.tobytes()) for p in parts]
print(n, 'numbers')
