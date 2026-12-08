// Shared by the loader (native/loader) and the app (native/app/boot-confirm.ts): where an online
// update of the app's code lives on the SD card, and the record of which one to run.
//
//   sdmc:/switch/pokemon-showdown-nx/update/
//     app-<version>.mjs     the app's code bundle for that version (import() can't take a ?query, so
//                           the version goes in the name)
//     assets-<hash>.pack    the assets its pack brought, read in place (native/loader/asset-pack.ts)
//     state.json            UpdateState: the bundle to run, its pack and how its starts went
//
// The update gate (native/loader/gate.ts, with native/update/updater.ts) writes and checks the files,
// then state.json, before the app starts; the loader then runs the newest code.

/** The app's folder on the SD card (its data, logs and updates). */
export const SD_DIR = 'sdmc:/switch/pokemon-showdown-nx/';
export const UPDATE_DIR = `${SD_DIR}update/`;
export const STATE_PATH = `${UPDATE_DIR}state.json`;
export const LOG_PATH = `${SD_DIR}native.log`;

/**
 * Starts an update gets without confirming one: a start that didn't reach the app's first screen and
 * a few healthy seconds (it crashed, froze or the engine died) counts as failed. At this many the
 * loader stops trying it and runs the .nro's own code again.
 */
export const MAX_BOOT_ATTEMPTS = 2;

export interface UpdateState {
  /** The bundle's app version (semver, as in package.json). */
  version: string;
  /** Its file name inside UPDATE_DIR. */
  file: string;
  /**
   * The fingerprint (engine and assets) of the .nro the updater checked it against: every asset its
   * code expects is in that .nro's RomFS or in `pack`. Another .nro (a newer one copied over)
   * doesn't run it.
   */
  assetsId: string;
  /** The asset pack in UPDATE_DIR ('assets-<hash>.pack') with the assets that differ from the RomFS. */
  pack?: string;
  /** Starts tried since the last confirmed one. */
  bootAttempts: number;
  /** Set when the loader gave up on it: never tried again (a newer version replaces it). */
  failed?: string;
  /** The gate has told the player it didn't start (once: the version that works then just runs). */
  failedNoticed?: boolean;
  /**
   * The version it replaced, when that one had started well here: its files stay until this one is
   * confirmed, and it runs instead if this one can't start (native/update/fallback.ts).
   */
  previous?: KeptUpdate;
}

/** A previous update kept to fall back on: its code, its pack and its own starts as the fallback. */
export interface KeptUpdate {
  version: string;
  file: string;
  assetsId: string;
  pack?: string;
  bootAttempts: number;
}

/** What the loader tells the app about the code that runs (globalThis.psbBoot). */
export interface BootInfo {
  /** The running code's version. */
  version: string;
  /** Where it came from: the .nro itself, or an update on the SD card. */
  source: 'romfs' | 'update';
  /** The .nro's own version and assets fingerprint. */
  builtInVersion: string;
  assetsId: string;
  /**
   * The update gate couldn't confirm this is the latest version (no connection, GitHub not
   * answering, a new .nro needed): the app runs without connecting to Showdown.
   */
  offline: boolean;
  /** Why it's offline, for the app to say (null when online). */
  offlineReason: string | null;
  /**
   * The newest version didn't start on this console and this, the previous one that did, runs
   * instead: that version and why (null otherwise).
   */
  fallbackFrom: { version: string; reason: string } | null;
  /** Set by the app bundle's first module: from then on a failed import can't fall back. */
  evaluating?: boolean;
  /** The app calls it once it has started well: the update's start counter goes back to 0. */
  confirm(): void;
}

interface NxFiles {
  readFileSync(path: string): ArrayBuffer | null;
  writeFileSync(path: string, data: string | ArrayBuffer): void;
  appendFileSync(path: string, data: string): void;
  mkdirSync(path: string): void;
  removeSync?(path: string): void;
  statSync?(path: string): { size: number } | null;
}

/** A RomFS-relative asset path a pack may carry: plain segments, no way out of its folder. */
export function isAssetPath(value: unknown): value is string {
  return typeof value === 'string' && /^[\w.@+-]+(\/[\w.@+-]+)*$/.test(value) && !value.split('/').some((part) => part === '.' || part === '..');
}

/** An asset's path as the app asks for it ('sprites/x.png', './sprites/x.png', 'romfs:/sprites/x.png'), or null for a URL. */
export function assetKey(input: unknown): string | null {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : null;
  if (raw === null) return null;
  const path = raw.split(/[?#]/)[0].replace(/^romfs:\//, '').replace(/^\.?\//, '');
  return /^[a-z][a-z0-9+.-]*:/i.test(path) ? null : decodeURIComponent(path);
}

/** An asset pack's file name, as update.json names it. */
export const PACK_FILE = /^assets-[0-9a-f]+\.pack$/;

export const nxFiles = (globalThis as unknown as { Switch?: NxFiles }).Switch;

export function readState(): UpdateState | null {
  try {
    const raw = nxFiles?.readFileSync(STATE_PATH);
    if (!raw) return null;
    const state = JSON.parse(new TextDecoder().decode(raw)) as Partial<UpdateState>;
    if (typeof state.version !== 'string' || typeof state.file !== 'string' || typeof state.assetsId !== 'string') return null;
    if (!/^app-[\w.+-]+\.mjs$/.test(state.file)) return null;
    if (state.pack !== undefined && !PACK_FILE.test(state.pack)) return null;
    const { previous, ...rest } = state;
    const kept = validKept(previous);
    return { ...rest, bootAttempts: Number(state.bootAttempts) || 0, ...(kept ? { previous: kept } : {}) } as UpdateState;
  } catch {
    return null;
  }
}

/** A kept previous update from state.json, or undefined when it isn't one (then there's none). */
function validKept(value: unknown): KeptUpdate | undefined {
  const kept = value as Partial<KeptUpdate> | undefined;
  if (typeof kept?.version !== 'string' || typeof kept.file !== 'string' || typeof kept.assetsId !== 'string') return undefined;
  if (!/^app-[\w.+-]+\.mjs$/.test(kept.file)) return undefined;
  if (kept.pack !== undefined && !PACK_FILE.test(kept.pack)) return undefined;
  return { version: kept.version, file: kept.file, assetsId: kept.assetsId, bootAttempts: Number(kept.bootAttempts) || 0, ...(kept.pack ? { pack: kept.pack } : {}) };
}

export function writeState(state: UpdateState): void {
  try {
    nxFiles?.writeFileSync(STATE_PATH, JSON.stringify(state));
  } catch {
    // Best effort: a missing write only means one more or one less try.
  }
}

/**
 * Compares two semver versions: negative when a is older than b. A pre-release (-x) is older than its
 * release, and its parts compare as semver says: numbers as numbers (beta.2 < beta.10), and before words.
 */
export function compareVersions(a: string, b: string): number {
  const [coreA, preA = ''] = a.split('+')[0].split(/-(.*)/s);
  const [coreB, preB = ''] = b.split('+')[0].split(/-(.*)/s);
  const partsA = coreA.split('.').map(Number);
  const partsB = coreB.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (partsA[i] || 0) - (partsB[i] || 0);
    if (diff !== 0) return diff;
  }
  if (preA === preB) return 0;
  if (!preA) return 1;
  if (!preB) return -1;
  const idsA = preA.split('.');
  const idsB = preB.split('.');
  for (let i = 0; i < Math.max(idsA.length, idsB.length); i++) {
    const [x, y] = [idsA[i], idsB[i]];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const [numX, numY] = [/^\d+$/.test(x), /^\d+$/.test(y)];
    if (numX && numY) return Number(x) - Number(y);
    if (numX !== numY) return numX ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

export function bootLog(line: string): void {
  try {
    nxFiles?.appendFileSync(LOG_PATH, `[ loader] ${line}\n`);
  } catch {
    // Best effort.
  }
}
