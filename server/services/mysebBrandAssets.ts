import path from 'node:path';
import type { Express } from 'express';

// These public branding files belong to the Bwenge frontend, not the exam
// backend. Register the exact URLs before mounting the /myseb reverse proxy.
export const MYSEB_BRAND_FILES = ['icon.svg', 'icon-maskable.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'] as const;

export function mountMySebBrandAssets(app: Express, publicRoot: string): void {
  for (const name of MYSEB_BRAND_FILES) {
    app.get('/myseb/' + name, (_req, res, next) => {
      res.set('X-Content-Type-Options', 'nosniff');
      res.sendFile(path.resolve(publicRoot, 'myseb', name), { maxAge: 3600000 }, (err) => {
        if (!err) return;
        if (res.headersSent) return next(err);
        // Missing images must never become a 200 HTML SPA fallback.
        res.set('Cache-Control', 'no-store').status(404).end();
      });
    });
  }
}
