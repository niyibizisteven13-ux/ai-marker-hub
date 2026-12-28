/** What a person chose: only see their account here, or also place orders they confirm one by one. */
export type Reach = 'watch' | 'trade';

/** The add-on with this person's own key and this site's address already in it, so nothing has to be typed in MetaTrader. The bot's own switch is never touched. */
export function fillAddon(source: string, address: string, key: string, reach: Reach = 'watch'): string {
  if (!/^https?:\/\/[\w.:-]+$/.test(address) || !/^fdx_[0-9a-f]+$/.test(key)) throw new Error('Bad key.');
  const swap = (s: string, find: RegExp, to: string) => { if (!find.test(s)) throw new Error('The add-on file is not as expected.'); return s.replace(find, to); };
  let out = swap(swap(swap(source, /(input string Address\s*= )"[^"]*"/, `$1"${address}"`), /(input string Key\s*= )"[^"]*"/, `$1"${key}"`), /(#define SETUP )"[^"]*"/, `$1"${key}"`);
  if (reach === 'trade') out = swap(out, /(input bool\s+AllowTrading\s*= )false;/, '$1true;'); return out;
}

/** One file for Windows that puts the filled add-on into MetaTrader, builds it and starts it. Windows needs its own line ends. */
export function fillSetup(setup: string, addon: string, address: string, reach: Reach, broker = ''): string {
  if (!/^https?:\/\/[\w.:-]+$/.test(address)) throw new Error('Bad address.'); if (!/^[A-Za-z0-9 ]{0,30}$/.test(broker)) throw new Error('Bad broker.'); if (/^#(?:PS|MQ)#/m.test(addon) || !/^__ADDON__$/m.test(setup.replace(/\r/g, ''))) throw new Error('The setup file is not as expected.');
  return setup.replace(/\r/g, '').replace('__ADDRESS__', () => address).replace('__BROKER__', broker).replace('__TRADE__', reach === 'trade' ? 'yes' : 'no').replace('__ADDON__', () => addon.replace(/\r/g, '')).replace(/\n/g, '\r\n');
}
