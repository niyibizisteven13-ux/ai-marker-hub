import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TwelveDataProvider } from '@bwenge/data';
import { createApp } from './app.js';

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 5180), host = process.env.HOST ?? '127.0.0.1';
const key = process.env.TWELVEDATA_API_KEY?.trim() || undefined;
const provider = key ? new TwelveDataProvider(key) : undefined;
const login = process.env.TRADER_PASSWORD ? { user: process.env.TRADER_USER || 'trader', password: process.env.TRADER_PASSWORD } : undefined;

const app = createApp({ webRoot: process.env.WEB_ROOT ? resolve(process.env.WEB_ROOT) : resolve(here, '../../web/dist'), history: provider ? (timeframe, limit) => provider.history({ symbol: 'XAUUSD', timeframe, limit }) : undefined, login });
createServer((req, res) => void app(req, res)).listen(port, host, () => console.log(`Bwenge Trader on http://${host}:${port}  live data: ${provider ? 'on' : 'off (demo only)'}  login: ${login ? 'required' : 'none'}`));
