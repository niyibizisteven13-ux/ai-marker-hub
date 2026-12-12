import { runLive } from './livecheck.js';

const key = process.env.ANTHROPIC_API_KEY?.trim();
if (!key) { console.error('Set ANTHROPIC_API_KEY first (for example: set -a; . ./.env; set +a).'); process.exit(2); }
console.log(`Live model check (${process.env.AI_MODEL || 'claude-sonnet-5-5'}). About eight short runs.\n`);
const res = await runLive({ apiKey: key, model: process.env.AI_MODEL, baseUrl: process.env.ANTHROPIC_BASE_URL, log: (m) => console.log(m) });
const failed = res.filter((r) => !r.pass), tokens = res.reduce((a, r) => a + r.tokens, 0);
console.log(`\n${res.length - failed.length} of ${res.length} passed · ${tokens.toLocaleString()} tokens · ${(res.reduce((a, r) => a + r.ms, 0) / 1000).toFixed(0)} s`);
if (failed.length) console.log('A failure can be the model\'s wording on one run; run it again before changing anything. Two failures in a row are real.');
process.exit(failed.length ? 1 : 0);
