import { compareVersions, MAX_BOOT_ATTEMPTS, type KeptUpdate, type UpdateState } from './boot-state';

// Falling back to the previous version (#121, docs/updates.md "Starting safely"): an update's files
// stay on the SD card until the version that replaces it has started well once, so a new version that
// doesn't start here (a crash, a freeze, a load error) gives way to the last one that did, not to the
// .nro's own (older) code. Pure functions over state.json: the loader and the updater do the files.

/** Started well on this console: confirmed (the counter went back to 0) and never marked failed. */
export function isConfirmed(state: UpdateState): boolean {
  return !state.failed && state.bootAttempts === 0;
}

/** An update's files inside UPDATE_DIR. */
function filesOf(update: { file: string; pack?: string } | undefined): string[] {
  return update ? [update.file, ...(update.pack ? [update.pack] : [])] : [];
}

/**
 * Installing `next` over `current`: the version to keep as the fallback, and the files that can go.
 * The current update is kept when it started well; otherwise (it failed, or never got to start) the
 * one it was keeping stays the fallback.
 */
export function keepOnInstall(current: UpdateState | null, next: { file: string; pack?: string }): { previous?: KeptUpdate; remove: string[] } {
  if (!current) return { remove: [] };
  const candidate: KeptUpdate | undefined = isConfirmed(current)
    ? { version: current.version, file: current.file, assetsId: current.assetsId, bootAttempts: 0, ...(current.pack ? { pack: current.pack } : {}) }
    : current.previous;
  // Nothing to fall back to when it's the same code as the new one.
  const previous = candidate && candidate.file !== next.file ? candidate : undefined;
  const keep = new Set([...filesOf(next), ...filesOf(previous)]);
  const remove = [...new Set([...filesOf(current), ...filesOf(current.previous)])].filter((file) => !keep.has(file));
  return { ...(previous ? { previous } : {}), remove };
}

/** The current update started well: its fallback isn't needed any more (its files can go). */
export function dropPrevious(state: UpdateState): { state: UpdateState; remove: string[] } {
  if (!state.previous) return { state, remove: [] };
  const { previous, ...rest } = state;
  const keep = new Set(filesOf(rest));
  return { state: rest, remove: filesOf(previous).filter((file) => !keep.has(file)) };
}

/**
 * The previous version to run instead of an update that can't start, or null (the .nro's own code
 * then): it was installed for this .nro, is newer than its own code, its pack is there, and it hasn't
 * failed to start MAX_BOOT_ATTEMPTS times itself.
 */
export function fallbackOf(state: UpdateState, nro: { version: string; assetsId: string }, packPresent: (pack: string | undefined) => boolean): KeptUpdate | null {
  const previous = state.previous;
  if (!previous) return null;
  if (previous.assetsId !== nro.assetsId) return null;
  if (compareVersions(previous.version, nro.version) <= 0) return null;
  if (previous.bootAttempts >= MAX_BOOT_ATTEMPTS) return null;
  return packPresent(previous.pack) ? previous : null;
}

/** Whether the update itself can no longer start (failed, or out of attempts): its fallback runs. */
export function gaveUp(state: UpdateState): boolean {
  return !!state.failed || state.bootAttempts >= MAX_BOOT_ATTEMPTS;
}
