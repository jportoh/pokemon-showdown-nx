const SHOWDOWN_SPRITES = 'https://play.pokemonshowdown.com/sprites/';
const PROXY = '/ps-sprites/';

/**
 * In a phone's browser (the dev server, `npm run preview:mobile`), Showdown's sprite server sends no
 * CORS header, so the page can't read its images: item icons and the sprites not bundled stay blank.
 * This sends those requests through the dev server's proxy (src/mobile-proxy.json) instead. The app
 * packaged with Capacitor fetches natively, with no CORS, so there it's left alone.
 */
export function routeSpritesThroughDevProxy(): void {
  if ('Capacitor' in window) return;
  const fetchDirect = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) =>
    typeof input === 'string' && input.startsWith(SHOWDOWN_SPRITES) ? fetchDirect(PROXY + input.slice(SHOWDOWN_SPRITES.length), init) : fetchDirect(input, init);
}
