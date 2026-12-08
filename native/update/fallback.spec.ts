import type { UpdateState } from './boot-state';
import { dropPrevious, fallbackOf, gaveUp, keepOnInstall } from './fallback';

const NRO = { version: '0.8.0', assetsId: 'nro' };

function update(version: string, more: Partial<UpdateState> = {}): UpdateState {
  return { version, file: `app-${version}.mjs`, assetsId: 'nro', bootAttempts: 0, ...more };
}

describe('falling back to the previous version (#121)', () => {
  describe('keepOnInstall', () => {
    it('keeps the update it replaces when that one started well', () => {
      const kept = keepOnInstall(update('0.8.1', { pack: 'assets-aa.pack' }), { file: 'app-0.8.2.mjs', pack: 'assets-bb.pack' });
      expect(kept.previous).toEqual({ version: '0.8.1', file: 'app-0.8.1.mjs', assetsId: 'nro', pack: 'assets-aa.pack', bootAttempts: 0 });
      expect(kept.remove).toEqual([]);
    });

    it('keeps the older fallback over one that failed or never got to start', () => {
      const older = { version: '0.8.1', file: 'app-0.8.1.mjs', assetsId: 'nro', bootAttempts: 0 };
      for (const current of [update('0.8.2', { failed: 'crash', previous: older }), update('0.8.2', { bootAttempts: 1, previous: older })]) {
        const kept = keepOnInstall(current, { file: 'app-0.8.3.mjs' });
        expect(kept.previous?.version).toBe('0.8.1');
        expect(kept.remove).toEqual(['app-0.8.2.mjs']);
      }
    });

    it('removes the fallback it no longer needs, but never a pack the new version shares', () => {
      const current = update('0.8.2', { pack: 'assets-aa.pack', previous: { version: '0.8.1', file: 'app-0.8.1.mjs', assetsId: 'nro', pack: 'assets-aa.pack', bootAttempts: 0 } });
      const kept = keepOnInstall(current, { file: 'app-0.8.3.mjs', pack: 'assets-aa.pack' });
      expect(kept.previous?.version).toBe('0.8.2');
      expect(kept.remove).toEqual(['app-0.8.1.mjs']);
    });

    it('keeps nothing when the same version is downloaded again', () => {
      const kept = keepOnInstall(update('0.8.2', { failed: 'crash' }), { file: 'app-0.8.2.mjs' });
      expect(kept).toEqual({ remove: [] });
    });

    it('keeps nothing on a first update', () => {
      expect(keepOnInstall(null, { file: 'app-0.8.1.mjs' })).toEqual({ remove: [] });
    });
  });

  describe('dropPrevious', () => {
    it('lets the kept version go once the new one is confirmed', () => {
      const state = update('0.8.2', { pack: 'assets-aa.pack', previous: { version: '0.8.1', file: 'app-0.8.1.mjs', assetsId: 'nro', pack: 'assets-aa.pack', bootAttempts: 0 } });
      const dropped = dropPrevious(state);
      expect(dropped.state.previous).toBeUndefined();
      expect(dropped.remove).toEqual(['app-0.8.1.mjs']);
    });
  });

  describe('fallbackOf', () => {
    const previous = { version: '0.8.1', file: 'app-0.8.1.mjs', assetsId: 'nro', bootAttempts: 0 };
    const present = () => true;

    it('runs the previous version an update that gave up keeps', () => {
      const state = update('0.8.2', { failed: 'crash', previous });
      expect(gaveUp(state)).toBe(true);
      expect(fallbackOf(state, NRO, present)).toEqual(previous);
    });

    it('not when it is for another .nro, not newer than its own code, out of starts or missing its pack', () => {
      expect(fallbackOf(update('0.8.2', { previous: { ...previous, assetsId: 'other' } }), NRO, present)).toBeNull();
      expect(fallbackOf(update('0.8.2', { previous: { ...previous, version: '0.8.0' } }), NRO, present)).toBeNull();
      expect(fallbackOf(update('0.8.2', { previous: { ...previous, bootAttempts: 2 } }), NRO, present)).toBeNull();
      expect(fallbackOf(update('0.8.2', { previous: { ...previous, pack: 'assets-aa.pack' } }), NRO, () => false)).toBeNull();
    });

    it('an update still within its starts has not given up', () => {
      expect(gaveUp(update('0.8.2', { bootAttempts: 1, previous }))).toBe(false);
      expect(gaveUp(update('0.8.2', { bootAttempts: 2, previous }))).toBe(true);
    });
  });
});
