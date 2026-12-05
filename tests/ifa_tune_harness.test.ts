import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// The llama.cpp tuning harness runs on the production server, so it must be correct before anyone relies on it there.
// This runs it against a fake llama-server (no model) and checks its decisions, not any real speed.
const python = spawnSync('python3', ['--version']);
const skip = python.status !== 0 && 'python3 is not available';
const dir = mkdtempSync(path.join(tmpdir(), 'ifa-tune-'));
const root = path.resolve(import.meta.dirname, '..');
const harness = path.join(root, 'scripts/ifa/runtime/tune-llama.py');
const fake = path.join(root, 'scripts/ifa/runtime/testdata/fake-llama-server.py');
const model = path.join(dir, 'fake.gguf'); writeFileSync(model, Buffer.alloc(1_000_000));
const run = (extra: string[]) => spawnSync('python3', [harness, '--binary', fake, '--model', model, '--port', '18097', '--reps', '1', '--out', path.join(dir, 'out.json'), ...extra], { encoding: 'utf8', timeout: 170_000 });

test('refuses to run without --maintenance, and never on the production port', { skip }, () => {
  const a = run([]); assert.notEqual(a.status, 0); assert.match(a.stderr + a.stdout, /maintenance/i);
  const b = run(['--maintenance', '--port', '18080']); assert.notEqual(b.status, 0); assert.match(b.stderr + b.stdout, /production port/);
});

test('sweeps settings, skips what the build does not support, and writes honest results', { skip, timeout: 180_000 }, () => {
  const r = run(['--maintenance', '--threads', '2,4']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(existsSync(path.join(dir, 'out.json')));
  const out = JSON.parse(readFileSync(path.join(dir, 'out.json'), 'utf8'));
  const names = out.runs.map((x: any) => x.name);
  for (const expected of ['baseline', 'threads 2', 'threads 4', 'flash attention on']) assert.ok(names.includes(expected), `${expected} was benchmarked`);
  assert.ok(out.skipped.some((s: any) => /speculative/.test(s.name) && /not tested/.test(s.reason)), 'speculative decoding is reported as not tested, not guessed');
  assert.deepEqual(Object.keys(out.bandwidth_diagnosis.gen_by_threads).sort(), ['2', '3', '4']);
  assert.ok(out.runs.every((x: any) => x.args.includes('--port') === false), 'production port flags are never passed through');
  assert.ok(out.quality_vs_baseline.length > 0 && out.runs[0].quality_outputs.length === 4, 'multilingual outputs are saved for human review');
  assert.ok(out.best.gen_speedup_vs_baseline >= 1, 'the recommended setting is never slower than the baseline');
});
