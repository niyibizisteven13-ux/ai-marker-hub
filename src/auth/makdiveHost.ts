/** True on the Makdive site (makdive.bwenge.space, makdive.com), which is the same app under its own address. */
export const isMakdiveHost = (host: string = typeof window === 'undefined' ? '' : window.location.hostname): boolean =>
  /^(www\.)?makdive\.com$/i.test(host) || /^makdive\.(bwenge\.space|localhost)$/i.test(host);

/** Where people land after signing in on the Makdive site. */
export const MAKDIVE_HOME = '/dashboard';
