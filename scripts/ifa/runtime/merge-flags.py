#!/usr/bin/env python3
"""Print a llama-server command line with the tuning flags in NEW replacing the ones in CURRENT.
Everything else in CURRENT (model path, host, port, alias, reasoning budget, ...) is kept exactly.
usage: merge-flags.py "<current command line>" "<new tuning flags>"
"""
import shlex, sys

TAKES_VALUE = {"-t", "--threads", "-tb", "--threads-batch", "-b", "--batch-size", "-ub", "--ubatch-size", "-ctk", "--cache-type-k",
               "-ctv", "--cache-type-v", "-np", "--parallel", "-c", "--ctx-size", "-md", "--model-draft", "--draft-max", "--draft-min", "-sps", "--slot-prompt-similarity"}
BARE = {"--mlock", "--no-mmap", "-cb", "--cont-batching"}
FLASH = {"-fa", "--flash-attn"}   # newer builds take on|off|auto, older builds take nothing
TUNABLE = TAKES_VALUE | BARE | FLASH
ALIASES = [("-t", "--threads"), ("-tb", "--threads-batch"), ("-b", "--batch-size"), ("-ub", "--ubatch-size"), ("-ctk", "--cache-type-k"),
           ("-ctv", "--cache-type-v"), ("-np", "--parallel"), ("-c", "--ctx-size"), ("-md", "--model-draft"), ("-cb", "--cont-batching"), ("-fa", "--flash-attn"), ("-sps", "--slot-prompt-similarity")]

def same_flag(flag):
    out = {flag}
    for short, long in ALIASES:
        if flag in (short, long): out |= {short, long}
    return out

def merge(current, new):
    for flag in new:
        if flag.startswith("-") and flag not in TUNABLE:
            raise SystemExit(f"refusing: {flag} is not a tuning flag this script manages")
    replaced = set()
    for flag in new:
        if flag.startswith("-"): replaced |= same_flag(flag)
    out, i = [current[0]], 1
    while i < len(current):
        a = current[i]
        if a in replaced:
            i += 1
            if a in TAKES_VALUE: i += 1
            elif a in FLASH and i < len(current) and current[i] in ("on", "off", "auto"): i += 1
            continue
        out.append(a); i += 1
    return out + list(new)

if __name__ == "__main__":
    if len(sys.argv) != 3: raise SystemExit(__doc__)
    print(" ".join(shlex.quote(x) for x in merge(shlex.split(sys.argv[1]), shlex.split(sys.argv[2]))))
