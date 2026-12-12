import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RichText } from './richtext.js';

const html = (t: string) => renderToStaticMarkup(<RichText text={t} />);
describe('AI reply formatting', () => {
  it('makes bold text, bullets and price chips, and ignores years and small numbers', () => {
    const h = html('**Entry 3720.06**, stop 3702.43.\n- risk 1% in 2026\n- target 3746.50');
    expect(h).toContain('<strong>'); expect(h).toContain('<ul>'); expect(h).toContain('<code class="px">3720.06</code>'); expect(h).toContain('<code class="px">3746.50</code>'); expect(h).not.toContain('>2026</code>'); expect(h).not.toContain('>1</code>');
  });
  it('never inserts HTML from the reply', () => { const h = html('<img src=x onerror=alert(1)> **<b>hi</b>**'); expect(h).not.toContain('<img'); expect(h).not.toContain('<b>hi'); expect(h).toContain('&lt;img'); });
});
