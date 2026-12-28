// Writes the setup file as the site makes it, for a check on Windows. usage: node make.mjs <out.cmd> <address> [trade] [broker]
import { readFileSync, writeFileSync } from 'node:fs'; import { fillAddon, fillSetup } from '../../apps/web/src/lib/addon.ts';
const [out, address, reach = 'watch', broker = ''] = process.argv.slice(2), file = (n) => readFileSync(new URL(`../../apps/web/public/${n}`, import.meta.url), 'utf8').replace(/\r/g, '');
writeFileSync(out, fillSetup(file('Fidxtrade-Setup.cmd'), fillAddon(file('Fidxtrade.mq5'), address, `fdx_${'0'.repeat(48)}`, reach), address, reach, broker));
