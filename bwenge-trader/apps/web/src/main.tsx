import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { flush, prune, recall } from './lib/device.js';
import { loadStars } from './lib/markets.js';
import { loadSymbol } from './lib/symbol.js';
import '@fontsource-variable/geist';
import '@bwenge/ui/src/ui.css';
import './styles.css';
import './shell.css';

const Admin = lazy(() => import('./components/Admin.js').then((m) => ({ default: m.Admin }))), desk = /^\/admin\/?$/.test(window.location.pathname);
/** The saved chart is read before the first frame, so that frame already has it; storage that is slow or broken never holds the app back. */
const ready = Promise.race([recall(loadSymbol()), new Promise((ok) => setTimeout(ok, 150))]);
void ready.catch(() => {}).then(() => createRoot(document.getElementById('root')!).render(<StrictMode>{desk ? <Suspense><Admin /></Suspense> : <App />}</StrictMode>));
window.addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  // A window that stays open for days also looks for a newer version. It is used the next time the app opens, never in the middle of something.
  let looked = Date.now(); document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - looked > 1_800_000) { looked = Date.now(); navigator.serviceWorker.controller?.postMessage('look'); } });
}
// When the first chart is up: the person's other markets are read into memory, so switching to one has nothing to wait for.
setTimeout(() => { void prune(); for (const id of loadStars().slice(0, 12)) void recall(id); }, 3000);
