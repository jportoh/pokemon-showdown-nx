// The .nro's entry (RomFS main.js): makes sure the app is the latest version, then runs it. The app
// itself is app.mjs in the RomFS; an online update puts a newer bundle on the SD card (see
// native/update/boot-state.ts).
//
//  1. The update gate (gate.ts) checks the latest release and installs it if it's newer than the
//     code this console has, on its own screen. Without a way to make sure (no connection…), the
//     player can play offline.
//  2. The loader runs the newest code it has: the update on the SD card when
//     - the updater installed it for this .nro (same fingerprint): every asset its code expects is in
//       this RomFS or in its asset pack, which the loader then serves (asset-pack.ts),
//     - it is newer than the .nro's own code (a newer .nro makes older updates obsolete), and
//     - it hasn't failed to start MAX_BOOT_ATTEMPTS times in a row;
//     if it can't start, the previous version that started well here, kept for that
//     (native/update/fallback.ts); otherwise, or if their files can't be loaded, the RomFS copy.
//
// It imports nothing of the app: a broken update must never stop the .nro's own code from starting.

import { bootLog, compareVersions, MAX_BOOT_ATTEMPTS, nxFiles, readState, UPDATE_DIR, writeState, type BootInfo, type KeptUpdate, type UpdateState } from '../update/boot-state';
import { dropPrevious, fallbackOf, gaveUp } from '../update/fallback';
import { cleanUpNros } from '../update/nro-files';
import { files } from '../update/update-files';
import { packPresent, servePack } from './asset-pack';
import { runGate, type GateOutcome } from './gate';

/** Injected by scripts/build-nro.mjs. */
declare const __PSB_VERSION__: string;
declare const __PSB_ASSETS_ID__: string;

const started = performance.now();

/** import() with a run-time specifier: the bundler leaves it to the engine (RomFS or SD card). */
const load = (specifier: string): Promise<unknown> => import(specifier);

/**
 * What the loader runs from the SD card: the update itself, or the previous version it keeps when the
 * update can't start (`fallbackFrom`: the update that didn't, and why).
 */
interface Target {
  role: 'update' | 'previous';
  code: UpdateState | KeptUpdate;
  fallbackFrom: BootInfo['fallbackFrom'];
}

function removeFile(file: string): void {
  try {
    nxFiles?.removeSync?.(`${UPDATE_DIR}${file}`);
  } catch {
    // Best effort.
  }
}

/** The target's start counter, changed in state.json (the update's own, or the kept previous one's). */
function setAttempts(target: Target, attempts: (current: number) => number, failed?: string): void {
  const state = readState();
  if (!state) return;
  if (target.role === 'update') {
    if (state.file === target.code.file) writeState({ ...state, bootAttempts: attempts(state.bootAttempts), ...(failed ? { failed } : {}) });
  } else if (state.previous?.file === target.code.file) {
    writeState({ ...state, previous: { ...state.previous, bootAttempts: attempts(state.previous.bootAttempts) } });
  }
}

function boot(source: BootInfo['source'], version: string, target: Target | null, gate: GateOutcome): BootInfo {
  const info: BootInfo = {
    version,
    source,
    builtInVersion: __PSB_VERSION__,
    assetsId: __PSB_ASSETS_ID__,
    offline: gate.offline,
    offlineReason: gate.offlineReason,
    fallbackFrom: target?.fallbackFrom ?? null,
    confirm: () => {
      // Started well: what a new .nro's handover left on the SD card can go (nro-files.ts).
      const api = files();
      if (api) cleanUpNros(api, __PSB_VERSION__);
      if (source !== 'update' || !target) return;
      const current = readState();
      if (!current) return;
      if (target.role === 'previous') {
        // The previous version works again: it stays the fallback, its counter back to 0.
        if (current.previous?.file === target.code.file && current.previous.bootAttempts > 0) setAttempts(target, () => 0);
        return;
      }
      if (current.file !== target.code.file) return;
      // The update works here: the version kept to fall back on isn't needed any more.
      const { state, remove } = dropPrevious({ ...current, bootAttempts: 0 });
      if (current.bootAttempts === 0 && remove.length === 0) return;
      writeState(state);
      remove.forEach(removeFile);
      bootLog(`update ${version} confirmed (started well)${current.previous ? `: ${current.previous.version} no longer kept` : ''}`);
    },
  };
  (globalThis as unknown as { psbBoot: BootInfo }).psbBoot = info;
  return info;
}

/** Why the update on the SD card can't run, or null when it can. */
function skipReason(state: UpdateState): string | null {
  if (state.failed) return `failed before (${state.failed})`;
  if (state.assetsId !== __PSB_ASSETS_ID__) return `built for other assets (${state.assetsId.slice(0, 8)}, this .nro ${__PSB_ASSETS_ID__.slice(0, 8)})`;
  if (compareVersions(state.version, __PSB_VERSION__) <= 0) return `not newer than the .nro's ${__PSB_VERSION__}`;
  if (state.bootAttempts >= MAX_BOOT_ATTEMPTS) return `${state.bootAttempts} starts without confirming`;
  if (!packPresent(state)) return `its pack ${state.pack} is missing`;
  return null;
}

/**
 * Removes an update that can never run here (an older version, other assets, a lost pack), with the
 * version it kept. One that failed to start keeps its record (marked failed): its kept previous
 * version runs instead, and the gate offers to download it again.
 */
function discard(state: UpdateState, reason: string): void {
  bootLog(`update ${state.version} not used: ${reason}`);
  if (state.failed) return;
  if (state.bootAttempts >= MAX_BOOT_ATTEMPTS) {
    writeState({ ...state, failed: 'it never started well' });
    return;
  }
  [state.file, state.pack, state.previous?.file, state.previous?.pack].forEach((file) => file && removeFile(file));
  removeFile('state.json');
}

/** The previous version to run instead of an update that can't start, or null. */
function fallbackFor(state: UpdateState): Target | null {
  if (!gaveUp(state)) return null;
  const previous = fallbackOf(state, { version: __PSB_VERSION__, assetsId: __PSB_ASSETS_ID__ }, (pack) => packPresent({ pack }));
  if (!previous) return null;
  bootLog(`update ${state.version} can't start: running ${previous.version}, the previous version that started well`);
  return { role: 'previous', code: previous, fallbackFrom: { version: state.version, reason: state.failed ?? 'it never started well' } };
}

/** What to run from the SD card, or null for the .nro's own code (cleaning up an update that can't run). */
function runnable(): Target | null {
  const state = readState();
  if (!state) return null;
  const reason = skipReason(state);
  if (!reason) return { role: 'update', code: state, fallbackFrom: null };
  discard(state, reason);
  const after = readState();
  return after ? fallbackFor(after) : null;
}

async function runRomfs(gate: GateOutcome, fallbackFrom: BootInfo['fallbackFrom'] = null): Promise<void> {
  const info = boot('romfs', __PSB_VERSION__, null, gate);
  info.fallbackFrom = fallbackFrom;
  await load('./app.mjs');
  bootLog(`.nro code ${__PSB_VERSION__} loaded in ${(performance.now() - started).toFixed(0)} ms`);
}

/**
 * Runs a target from the SD card: its pack served, then its bundle. A failure before any of its code
 * ran falls back (the update to its previous version, the previous version to the .nro's code); one
 * after it started running closes the app.
 */
async function runTarget(target: Target, gate: GateOutcome): Promise<void> {
  const { code } = target;
  setAttempts(target, (n) => n + 1);
  try {
    const served = await servePack(code);
    if (served) bootLog(`serving ${served} assets from ${code.pack}`);
  } catch (error) {
    // The pack can't be read: its code would miss assets.
    const message = error instanceof Error ? error.message : String(error);
    bootLog(`${code.version}'s pack can't be read (${message})`);
    if (target.role === 'update') {
      // The next gate downloads it again; meanwhile its previous version, if it keeps one.
      const state = readState();
      if (state) discard({ ...state, bootAttempts: 0 }, `unreadable pack (${message})`);
    } else setAttempts(target, () => MAX_BOOT_ATTEMPTS);
    await runRomfs(gate, target.fallbackFrom);
    return;
  }
  const info = boot('update', code.version, target, gate);
  bootLog(`running ${target.role === 'update' ? 'update' : 'previous version'} ${code.version} (start ${code.bootAttempts + 1} of ${MAX_BOOT_ATTEMPTS}) over the .nro's ${__PSB_VERSION__}`);
  try {
    await load(`${UPDATE_DIR}${code.file}`);
    bootLog(`${code.version} loaded in ${(performance.now() - started).toFixed(0)} ms`);
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    bootLog(`${code.version} failed to load: ${message}`);
    if (target.role === 'update') setAttempts(target, (n) => n, message.slice(0, 200));
    else setAttempts(target, () => MAX_BOOT_ATTEMPTS);
    if (info.evaluating) {
      // Part of it already ran (the platform shims, maybe Angular): running a second copy on top is
      // unsafe. The next start runs the version kept to fall back on, or the .nro's code.
      // Switch.exit() only closes the app after this turn of the event loop (test u2: the .nro code
      // had started loading by then), so nothing may run after it.
      bootLog('it had started running: closing');
      (globalThis as unknown as { Switch: { exit(): void } }).Switch.exit();
      return;
    }
    // Nothing of it ran: the previous version now, or the .nro's code.
    const state = target.role === 'update' ? readState() : null;
    const fallback = state ? fallbackFor(state) : null;
    if (fallback) await runTarget(fallback, gate);
    else await runRomfs(gate, target.fallbackFrom ?? { version: code.version, reason: message.slice(0, 200) });
  }
}

async function main(): Promise<void> {
  const before = runnable();
  const gate = await runGate(
    { version: before?.code.version ?? __PSB_VERSION__, assetsId: __PSB_ASSETS_ID__, state: readState() },
    __PSB_VERSION__,
  );
  bootLog(`gate done in ${(performance.now() - started).toFixed(0)} ms${gate.offline ? ` (offline: ${gate.offlineReason})` : ''}`);
  // Closing (a newer .nro is on the SD card): nothing runs.
  if (gate.exit) return;

  // The gate may have installed a newer version.
  const target = runnable();
  if (target) await runTarget(target, gate);
  else await runRomfs(gate, failedUpdate());
}

/** An update that failed to start with no previous version to fall back on: the .nro's code runs instead. */
function failedUpdate(): BootInfo['fallbackFrom'] {
  const state = readState();
  return state && gaveUp(state) && compareVersions(state.version, __PSB_VERSION__) > 0 ? { version: state.version, reason: state.failed ?? 'it never started well' } : null;
}

void main();
