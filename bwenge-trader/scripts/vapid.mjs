// Prints a new pair of VAPID keys for phone/desktop push. Put them in bwenge-trader/.env on the server. Run once:  pnpm vapid
import { createRequire } from 'node:module';
const require = createRequire(new URL('../packages/notify/package.json', import.meta.url));
const keys = require('web-push').generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}\nVAPID_PRIVATE_KEY=${keys.privateKey}\nVAPID_SUBJECT=mailto:you@example.com`);
