import test from 'node:test';
import assert from 'node:assert/strict';

// Uploaded files are previewed with dangerouslySetInnerHTML, so everything the file processor derives from a file
// (its name, MIME type, text) must be escaped. A hostile CSV, deck title or file name must never become markup.
(globalThis as any).URL.createObjectURL ??= () => 'blob:test';
const { processFileClientSide } = await import('../src/utils/fileProcessor.ts');

const PAYLOAD = '<img src=x onerror=alert(1)>';
const makeFile = (name: string, body: string, type = '') => new File([body], name, { type });
const assertInert = (html: string | undefined, label: string) => {
  assert.ok(html, `${label}: has a preview`);
  assert.ok(!/<img\b/i.test(html), `${label}: no live <img> tag in ${html}`);
  assert.ok(!/<script\b/i.test(html), `${label}: no live <script> tag`);
};

test('CSV and spreadsheet text is escaped in the HTML preview', async () => {
  const r = await processFileClientSide(makeFile('grades.csv', `name,mark\n${PAYLOAD},5`, 'text/csv'));
  assertInert(r.htmlContent, 'csv');
  assert.ok(r.htmlContent!.includes('&lt;img'), 'the text is still shown, escaped');
  assert.equal(r.rawText.includes(PAYLOAD), true, 'the raw text sent to the AI is unchanged');
});

test('hostile file names are escaped for images, decks and code', async () => {
  assertInert((await processFileClientSide(makeFile(`${PAYLOAD}.png`, 'x', 'image/png'))).htmlContent, 'image name');
  assertInert((await processFileClientSide(makeFile(`${PAYLOAD}.pptx`, 'x'))).htmlContent, 'deck title');
  assertInert((await processFileClientSide(makeFile('a.py', `print("${PAYLOAD}")`))).htmlContent, 'code body');
});

test('a hostile MIME type cannot inject markup through the image preview', async () => {
  const r = await processFileClientSide(makeFile('scan.png', 'x', `image/png"><script>alert(1)</script>`));
  assertInert(r.htmlContent, 'mime');
});
