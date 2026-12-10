// Whether the console has a network, for the app's `navigator.onLine` and its `online` / `offline`
// events (#116, bugs L129). nx.js has neither, so with airplane mode on the app only saw Showdown stop
// answering ("Showdown not answering") and the home kept saying "Online".
//
// The console's own answer is nifm's current IP configuration (`Switch.networkInfo()`): it throws, or
// gives 0.0.0.0, without a network. It's a quick call to a system service, asked every 1.5 s; a change
// fires the event on `window` (globalThis), as a browser does.

import { nativeLog } from './native-log';

interface NetworkInfo {
  ip: string;
}

const CHECK_MS = 1500;

const sw = (globalThis as unknown as { Switch?: { networkInfo?: () => NetworkInfo } }).Switch;

function hasNetwork(): boolean {
  try {
    const info = sw?.networkInfo?.();
    return !!info && info.ip !== '0.0.0.0';
  } catch {
    return false;
  }
}

if (typeof sw?.networkInfo === 'function' && typeof navigator !== 'undefined') {
  let online = hasNetwork();
  Object.defineProperty(navigator, 'onLine', { get: () => online, configurable: true });
  nativeLog(`[net] network ${online ? 'up' : 'down'} at start`);
  setInterval(() => {
    const now = hasNetwork();
    if (now === online) return;
    online = now;
    nativeLog(`[net] network ${online ? 'back' : 'lost'}`);
    globalThis.dispatchEvent(new Event(online ? 'online' : 'offline'));
  }, CHECK_MS);
}
