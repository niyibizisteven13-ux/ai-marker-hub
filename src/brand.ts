import { isMakdiveHost } from './auth/makdiveHost';

/** The product name on this address: Makdive on its own site, Bwenge everywhere else. */
export const BRAND = isMakdiveHost() ? 'Makdive' : 'Bwenge';
