import { parentPort, workerData } from 'node:worker_threads';
import { gridOf, relearn, studyOf, type Bars, type MovementModel } from './movement.js';

// The weekly lesson runs in its own thread, so the site never waits for it.
const { all, old, now } = workerData as { all: Record<string, Bars>; old: MovementModel; now: number };
parentPort!.postMessage(relearn(old, studyOf(gridOf(all)), now));
