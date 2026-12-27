"""Turns Fidxtrade.mq5 into C++ that shim.h can run. usage: build.py <Fidxtrade.mq5> <main.cpp> <out.cpp>"""
import re, sys
src = open(sys.argv[1]).read()
strings = []
def keep(m): strings.append(m.group(0)); return f'@{len(strings) - 1}@'
src = re.sub(r"C'[\d,]+'", '1', src)
src = re.sub(r'"(?:[^"\\\n]|\\.)*"', keep, src)
src = re.sub(r'//.*', '', src)
src = re.sub(r'#property.*', '', src)
src = re.sub(r'^input ', '', src, flags=re.M)
src = re.sub(r'\bstring\b', 'S', src)
src = re.sub(r'#define PREFIX @(\d+)@', lambda m: f'#define PREFIX S({strings[int(m.group(1))]})', src)
src = re.sub(r'\b(S|Call|int|long|double|uchar|char)\s+&(\w+)\[\]', r'Arr<\1> &\2', src)
def many(m):
    names = [n.strip() for n in m.group(3).split(',')]
    return m.group(1) + ' '.join((f'Arr<{m.group(2)}> {n[:-2]};' if n.endswith('[]') else f'{m.group(2)} {n};') for n in names)
src = re.sub(r'^(\s*)(S|Call|int|long|double|uchar|char)\s+([\w\[\], ]*\[\][\w\[\], ]*);', many, src, flags=re.M)
src = re.sub(r'@(\d+)@', lambda m: f'S({strings[int(m.group(1))]})', src)
protos = [m.group(1) + ';' for m in re.finditer(r'^((?:[A-Z_]\w*|void|int|bool|double|long|color)\s+\w+\([^;{}]*\))\s*\n\{', src, flags=re.M)]
struct = re.search(r'struct Call \{.*?\};', src, re.S).group(0)
protos = [re.sub(r'(const \w+ \w+) = [\w.]+', r'\1', p) if ' = ' in p else p for p in protos if ' = ' not in p]
open(sys.argv[3], 'w').write('#include "shim.h"\n' + struct + '\n' + '\n'.join(protos) + '\n' + src.replace(struct, '') + '\n' + open(sys.argv[2]).read())
