import { Service, signal } from '@angular/core';
import { readJson, writeJson } from '@core/persistence/device-storage';

const STORAGE_KEY = 'psb.welcome.v1';
/**
 * What earlier versions kept (settings, teams, a remembered name, a guest's avatars): a player with any
 * of them has used the app before, though it never welcomed them.
 */
const USED_BEFORE_KEYS = ['psb.settings.v1', 'psb.teams.v1', 'psb.login-name.v1', 'psb.recent-guest-avatars.v1'];

/** Whether this is the app's first start here (for the entry screen's welcome, once). */
export function isFirstRun(read: <T>(key: string, fallback: T) => T = readJson): boolean {
  return read<unknown>(STORAGE_KEY, null) === null && USED_BEFORE_KEYS.every((key) => read<unknown>(key, null) === null);
}

/** The first start's welcome (the entry screen shows it once): controls, ways in, where the data lives. */
@Service()
export class FirstRun {
  readonly welcome = signal(isFirstRun());

  /** Seen: never again. */
  dismiss(): void {
    this.welcome.set(false);
    writeJson(STORAGE_KEY, { seen: true });
  }
}
