import { isFirstRun } from './first-run';

/** A storage holding these keys (anything not null). */
const storage =
  (...keys: string[]) =>
  <T>(key: string, fallback: T): T =>
    (keys.includes(key) ? ({} as T) : fallback);

describe('isFirstRun', () => {
  it('is the first start when nothing was ever kept', () => {
    expect(isFirstRun(storage())).toBe(true);
  });

  it('is not once the welcome was seen', () => {
    expect(isFirstRun(storage('psb.welcome.v1'))).toBe(false);
  });

  it('is not for a player of an earlier version (settings, teams, a name or a guest)', () => {
    for (const key of ['psb.settings.v1', 'psb.teams.v1', 'psb.login-name.v1', 'psb.recent-guest-avatars.v1']) {
      expect(isFirstRun(storage(key))).toBe(false);
    }
  });
});
