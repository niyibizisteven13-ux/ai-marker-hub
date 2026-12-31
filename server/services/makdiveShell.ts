/**
 * Makdive as its own product on its own address: the page shell for makdive.bwenge.space (and makdive.com) carries Makdive's
 * name, icon, colour and manifest in the head, so a tab, a shared link and "Add to home screen" all say Makdive. The app code is
 * the same; nothing here comes from a user. Mirrors the MySEB shell.
 */
import { clearPageMetadata, escapeMarkup as esc } from './searchDiscovery.js';

export const MAKDIVE_COLOR = '#000000';

export function renderMakdiveShell(html: string, origin: string): string {
  const base = origin.replace(/\/$/, ''); const title = 'Makdive: marking, made visible'; const desc = 'Marked papers that look marked. Ticks, crosses and comments on the original pages. You check and approve.';
  const tags = [
    `<meta name="description" content="${esc(desc)}" />`, `<link rel="canonical" href="${esc(base + '/')}" />`,
    `<meta property="og:type" content="website" />`, `<meta property="og:site_name" content="Makdive" />`, `<meta property="og:title" content="${esc(title)}" />`, `<meta property="og:description" content="${esc(desc)}" />`,
    `<meta property="og:url" content="${esc(base + '/')}" />`, `<meta property="og:image" content="${esc(base + '/icons-512.png')}" />`, `<meta name="twitter:card" content="summary" />`,
    `<meta name="robots" content="noindex" />`,
    `<link rel="manifest" href="/manifest.webmanifest" />`, `<meta name="theme-color" content="${MAKDIVE_COLOR}" />`, `<meta name="apple-mobile-web-app-title" content="Makdive" />`,
    `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />`, `<link rel="apple-touch-icon" href="/icons-180.png" />`,
  ].join('\n    ');
  const out = clearPageMetadata(html)
    .replace(/<link\s+rel=["']manifest["'][^>]*>\s*/gi, '').replace(/<meta\s+name=["']theme-color["'][^>]*>\s*/gi, '')
    .replace(/<link\s+rel=["']icon["'][^>]*>\s*/gi, '').replace(/<link\s+rel=["']apple-touch-icon["'][^>]*>\s*/gi, '')
    .replace(/<meta\s+name=["']apple-mobile-web-app-title["'][^>]*>\s*/gi, '').replace(/<meta\s+name=["']robots["'][^>]*>\s*/gi, '');
  return out.replace('</head>', () => `    <title>${esc(title)}</title>\n    ${tags}\n  </head>`);
}

export const makdiveManifest = () => ({
  name: 'Makdive', short_name: 'Makdive', description: 'Marking, made visible.', start_url: '/dashboard', scope: '/', display: 'standalone',
  background_color: '#000000', theme_color: MAKDIVE_COLOR,
  icons: [{ src: '/icons-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: '/icons-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' }],
});
