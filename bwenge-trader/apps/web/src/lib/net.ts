import { useSyncExternalStore } from 'react';

const on = (f: () => void) => { window.addEventListener('online', f); window.addEventListener('offline', f); return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f); }; };
export const useOnline = () => useSyncExternalStore(on, () => navigator.onLine, () => true);

/** The app opens from the device, so it is the first answer from the server that shows the sign-in has ended, or that the site is closed for now. */
export function signedOut(r: Response) { if (r.status === 401 && typeof window !== 'undefined' && window.location.pathname === '/') window.location.replace('/login'); if (r.status === 503 && r.headers.get('x-site') === 'closed' && window.location.pathname === '/') window.location.replace('/closed'); }
export const NO_NET = 'No connection. Prices are not moving.';
