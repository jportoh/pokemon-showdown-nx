// The update channel this console is on, in the SD file the update gate reads at each start
// (native/update/update-config.ts, CHANNEL_PATH): `beta` takes the betas too, a URL is a test
// channel, no file the stable releases. Settings turns the beta channel on and off (hidden: four taps
// on the app version).

/** The parts of the console's `Switch` global used here. */
interface SwitchFileApi {
  readFileSync(path: string): ArrayBuffer | string | null;
  writeFileSync(path: string, data: string): void;
  removeSync?(path: string): void;
}

export type UpdateChannelKind = 'stable' | 'beta' | 'test';

const CHANNEL_PATH = 'sdmc:/switch/pokemon-showdown-nx/update-channel.txt';

/** The channel as the file names it; null off the console (the web version has no updates). */
export function readUpdateChannel(): UpdateChannelKind | null {
  const files = switchFiles();
  if (!files) return null;
  return channelOfText(readText(files));
}

/** The channel a file's text names (native/update/update-config.ts, channelOf, reads it the same way). */
export function channelOfText(text: string): UpdateChannelKind {
  const value = text.trim();
  if (value.toLowerCase() === 'beta') return 'beta';
  return /^https?:\/\/\S+$/.test(value) ? 'test' : 'stable';
}

/**
 * The beta channel on or off, from the next start; false when it couldn't be written. A test channel's
 * URL is never overwritten.
 */
export function setBetaUpdates(on: boolean): boolean {
  const files = switchFiles();
  if (!files || channelOfText(readText(files)) === 'test') return false;
  try {
    if (on) files.writeFileSync(CHANNEL_PATH, 'beta\n');
    else if (files.removeSync) files.removeSync(CHANNEL_PATH);
    else files.writeFileSync(CHANNEL_PATH, '');
    return channelOfText(readText(files)) === (on ? 'beta' : 'stable');
  } catch {
    return false;
  }
}

function readText(files: SwitchFileApi): string {
  try {
    const raw = files.readFileSync(CHANNEL_PATH);
    return typeof raw === 'string' ? raw : raw ? new TextDecoder().decode(raw) : '';
  } catch {
    return '';
  }
}

function switchFiles(): SwitchFileApi | null {
  const api = (globalThis as { Switch?: Partial<SwitchFileApi> }).Switch;
  return typeof api?.readFileSync === 'function' && typeof api.writeFileSync === 'function'
    ? (api as SwitchFileApi)
    : null;
}
