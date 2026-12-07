import { channelOfText, readUpdateChannel, setBetaUpdates } from './update-channel';

const PATH = 'sdmc:/switch/pokemon-showdown-nx/update-channel.txt';

describe('update channel file', () => {
  let files: Map<string, string>;

  beforeEach(() => {
    files = new Map();
    (globalThis as { Switch?: unknown }).Switch = {
      readFileSync: (path: string) => {
        if (!files.has(path)) throw new Error('ENOENT');
        return new TextEncoder().encode(files.get(path)).buffer;
      },
      writeFileSync: (path: string, data: string) => files.set(path, data),
      removeSync: (path: string) => files.delete(path),
    };
  });

  afterEach(() => delete (globalThis as { Switch?: unknown }).Switch);

  it('reads the file as the update gate does', () => {
    expect(channelOfText('')).toBe('stable');
    expect(channelOfText('beta\n')).toBe('beta');
    expect(channelOfText('https://example.com/update.json')).toBe('test');
  });

  it('is stable with no file, and null off the console', () => {
    expect(readUpdateChannel()).toBe('stable');
    delete (globalThis as { Switch?: unknown }).Switch;
    expect(readUpdateChannel()).toBeNull();
  });

  it('turns the beta channel on and off', () => {
    expect(setBetaUpdates(true)).toBe(true);
    expect(files.get(PATH)).toBe('beta\n');
    expect(readUpdateChannel()).toBe('beta');
    expect(setBetaUpdates(false)).toBe(true);
    expect(files.has(PATH)).toBe(false);
    expect(readUpdateChannel()).toBe('stable');
  });

  it('never overwrites a test channel', () => {
    files.set(PATH, 'http://192.168.1.20:8080/update.json');
    expect(setBetaUpdates(true)).toBe(false);
    expect(files.get(PATH)).toBe('http://192.168.1.20:8080/update.json');
  });
});
