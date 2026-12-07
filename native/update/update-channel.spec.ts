import { compareVersions } from './boot-state';
import { channelOf, manifestUrls, siblingUrl } from './update-config';

describe('compareVersions', () => {
  const sorted = [
    '0.7.1',
    '0.8.0-beta.1',
    '0.8.0-beta.2',
    '0.8.0-beta.10',
    '0.8.0',
    '0.8.1-beta.1',
    '0.8.1',
    '0.10.0',
  ];

  it('orders releases and their betas as semver does', () => {
    for (let i = 1; i < sorted.length; i++) {
      expect(
        compareVersions(sorted[i - 1], sorted[i]),
        `${sorted[i - 1]} < ${sorted[i]}`,
      ).toBeLessThan(0);
      expect(
        compareVersions(sorted[i], sorted[i - 1]),
        `${sorted[i]} > ${sorted[i - 1]}`,
      ).toBeGreaterThan(0);
    }
  });

  it('takes a version as equal to itself, build metadata aside', () => {
    expect(compareVersions('0.8.0-beta.2', '0.8.0-beta.2')).toBe(0);
    expect(compareVersions('0.8.0+abc', '0.8.0')).toBe(0);
  });
});

describe('update channels', () => {
  it('reads the channel file', () => {
    expect(channelOf(null)).toEqual({ kind: 'stable' });
    expect(channelOf('')).toEqual({ kind: 'stable' });
    expect(channelOf('beta\n')).toEqual({ kind: 'beta' });
    expect(channelOf(' BETA ')).toEqual({ kind: 'beta' });
    expect(channelOf('http://192.168.1.20:8080/update.json')).toEqual({
      kind: 'test',
      url: 'http://192.168.1.20:8080/update.json',
    });
    expect(channelOf('something else')).toEqual({ kind: 'stable' });
  });

  it('checks the latest release, and on beta the newest beta too', () => {
    expect(manifestUrls({ kind: 'stable' })).toEqual([
      'https://github.com/jportoh/pokemon-showdown-nx/releases/latest/download/update.json',
    ]);
    expect(manifestUrls({ kind: 'beta' })).toEqual([
      'https://github.com/jportoh/pokemon-showdown-nx/releases/latest/download/update.json',
      'https://github.com/jportoh/pokemon-showdown-nx/releases/download/beta/update.json',
    ]);
    expect(manifestUrls({ kind: 'test', url: 'http://pc/update.json' })).toEqual([
      'http://pc/update.json',
    ]);
  });

  it("finds a release's files next to its manifest, or in the folder it names", () => {
    const beta =
      'https://github.com/jportoh/pokemon-showdown-nx/releases/download/beta/update.json';
    expect(siblingUrl(beta, 'app-0.8.0-beta.1.mjs')).toBe(
      'https://github.com/jportoh/pokemon-showdown-nx/releases/download/beta/app-0.8.0-beta.1.mjs',
    );
    expect(
      siblingUrl(
        beta,
        'app-0.8.0-beta.1.mjs',
        'https://github.com/jportoh/pokemon-showdown-nx/releases/download/v0.8.0-beta.1/',
      ),
    ).toBe(
      'https://github.com/jportoh/pokemon-showdown-nx/releases/download/v0.8.0-beta.1/app-0.8.0-beta.1.mjs',
    );
  });
});
