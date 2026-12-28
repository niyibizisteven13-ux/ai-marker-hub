import { readFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { IfaNet } from './ifaNet.js';
import { answer, type Ask } from './ifaBrain.js';

// The IFA brain thinks in its own thread, so the site never waits for it.
const net = new IfaNet(readFileSync((workerData as { file: string }).file));
parentPort!.on('message', (m: { id: number; ask: Ask }) => { try { parentPort!.postMessage({ id: m.id, ok: true, result: answer(net, m.ask) }); } catch (e) { parentPort!.postMessage({ id: m.id, ok: false, error: (e as Error).message }); } });
