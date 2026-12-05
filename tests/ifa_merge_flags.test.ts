import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

// merge-flags.py rewrites the production ExecStart: it must change only the tuning flags and keep everything else.
const script = path.resolve(import.meta.dirname, '../scripts/ifa/runtime/merge-flags.py');
const skip = spawnSync('python3', ['--version']).status !== 0 && 'python3 is not available';
const merge = (current: string, next: string) => spawnSync('python3', [script, current, next], { encoding: 'utf8' });
const CURRENT = '/opt/ifa/llama/bin/llama-server -m /opt/ifa/models/active.gguf --host 127.0.0.1 --port 18080 --alias ifa-afrique-4b -c 4096 -t 3 -tb 3 -np 1 -ngl 0 --reasoning-budget 0';

test('replaces only the tuning flags and keeps model, port, alias and other flags', { skip }, () => {
  const out = merge(CURRENT, '-t 4 -tb 4 -fa on').stdout.trim();
  assert.equal(out, '/opt/ifa/llama/bin/llama-server -m /opt/ifa/models/active.gguf --host 127.0.0.1 --port 18080 --alias ifa-afrique-4b -c 4096 -np 1 -ngl 0 --reasoning-budget 0 -t 4 -tb 4 -fa on');
  assert.equal((out.match(/ -t /g) ?? []).length, 1, 'no duplicate threads flag');
});

test('long and short spellings of one flag are the same flag', { skip }, () => {
  const out = merge('/x/llama-server -m m.gguf --threads 3 --threads-batch 3 --parallel 1', '-t 2 -tb 2 -np 2').stdout.trim();
  assert.equal(out, '/x/llama-server -m m.gguf -t 2 -tb 2 -np 2');
});

test('flash attention with or without a value is replaced cleanly', { skip }, () => {
  assert.equal(merge('/x/s -m m -fa auto -t 3', '-fa on').stdout.trim(), '/x/s -m m -t 3 -fa on');
  assert.equal(merge('/x/s -m m -fa -t 3', '-fa on').stdout.trim(), '/x/s -m m -t 3 -fa on');
});

test('refuses to touch flags that are not tuning flags', { skip }, () => {
  for (const bad of ['--port 9999', '-m /other.gguf', '--host 0.0.0.0', '--alias evil', '--api-key x']) {
    const r = merge(CURRENT, bad); assert.notEqual(r.status, 0, bad); assert.match(r.stderr, /not a tuning flag/);
  }
});

test('slot count and slot similarity can be tuned together (several cached conversations)', { skip }, () => {
  const out = merge(CURRENT, '-np 3 -c 12288 --slot-prompt-similarity 0.5').stdout.trim();
  assert.equal(out, '/opt/ifa/llama/bin/llama-server -m /opt/ifa/models/active.gguf --host 127.0.0.1 --port 18080 --alias ifa-afrique-4b -t 3 -tb 3 -ngl 0 --reasoning-budget 0 -np 3 -c 12288 --slot-prompt-similarity 0.5');
  const respelled = merge(out, '-sps 0.6').stdout.trim();
  assert.ok(respelled.endsWith('-sps 0.6') && !respelled.includes('--slot-prompt-similarity'), 'the short and long spellings are the same flag');
});
