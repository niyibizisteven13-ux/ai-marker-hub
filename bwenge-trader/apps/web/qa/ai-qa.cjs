// The AI analyst in a real browser, against the built server and a stand-in for Anthropic's API. Build first: pnpm build
const { chromium } = require('playwright'); const { spawn } = require('node:child_process'); const http = require('node:http'); const path = require('node:path'); const os = require('node:os'); const fs = require('node:fs');
const root = path.resolve(__dirname, '../../..'); const results = []; const ok = (n, p, i = '') => { results.push(p); console.log(p ? 'PASS' : 'FAIL', n, i); };
const PORT = 5184, FAKE = 5191, BASE = `http://127.0.0.1:${PORT}`; const seen = [];
(async () => {
  const fake = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { seen.push({ headers: req.headers, body: JSON.parse(b) }); res.setHeader('content-type', 'text/event-stream'); const ev = (type, o) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`);
    ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'stand-in', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } }); ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
    for (const t of ['This is a pullback into demand. ', 'A better entry would be 2299.10 for a safer trade.']) ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: t } });
    ev('content_block_stop', { index: 0 }); ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 20 } }); ev('message_stop', {}); res.end(); }); }).listen(FAKE);
  const srv = spawn('node', ['apps/server/dist/server.mjs'], { cwd: root, env: { ...process.env, PORT: String(PORT), TRADER_ALLOW_OPEN: '1', ANTHROPIC_API_KEY: 'sk-ant-QA-SECRET', ANTHROPIC_BASE_URL: `http://127.0.0.1:${FAKE}`, TRADER_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'bw-ai-')) }, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 1500));
  const browser = await chromium.launch(); const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage(); await page.addInitScript(() => { localStorage.setItem('bwenge.agentmode', '0'); localStorage.setItem('bwenge.mode.v1', 'demo'); }); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await page.goto(BASE); await page.getByRole('tab', { name: 'Ask AI' }).waitFor({ timeout: 10000 }); ok('the Ask AI tab and the line under the chart appear when the server has an AI key', await page.getByLabel('Ask about this chart').isVisible());
    await page.getByRole('tab', { name: 'Ask AI' }).click(); await page.getByTestId('ask').waitFor();
    ok("the header names the AI", await page.locator(".askhead").getByText("Ask", { exact: true }).first().isVisible());
    await page.getByRole('button', { name: 'Why this setup?' }).click(); await page.locator('.msg.assistant:not(.typing)').first().waitFor({ timeout: 45000 });
    await page.waitForFunction(() => /pullback into demand/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {});
    ok('a suggestion sends a question and shows the answer', /pullback into demand/.test(await page.locator('.msg.assistant:not(.typing)').first().innerText()));
    ok('an answer that quotes a price the engine did not give carries a warning', (await page.locator('.flag').count()) === 1);
    await page.getByLabel('Ask the AI analyst').fill('What is the risk?'); await page.getByRole('button', { name: 'Send' }).click(); await page.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.typing)').length >= 2, null, { timeout: 45000 }); ok('typing a question works and the conversation continues', true);
    const last = seen.at(-1); ok('the request carried the rules, the history and the key only in a header', last.headers.authorization === 'Bearer sk-ant-QA-SECRET' && !JSON.stringify(last.body).includes('QA-SECRET') && /Never invent/.test(JSON.stringify(last.body.system)) && last.body.messages.length >= 3, `${last.body.messages.length} messages`);
    ok('the page never receives the key', !(await page.content()).includes('QA-SECRET'));
    await page.getByRole('button', { name: 'Clear', exact: true }).click(); ok('the conversation can be cleared', (await page.locator('.msg').count()) === 0);
  } finally { await browser.close(); srv.kill(); fake.close(); }
  ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
