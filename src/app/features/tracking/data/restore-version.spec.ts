import type { PokemonSet } from '@features/teambuilder/models/team';
import { restoreVersion } from './restore-version';
import { versionKey } from './team-version';

const set = (species: string, change: Partial<PokemonSet> = {}): PokemonSet => ({
  name: '', species, item: 'Leftovers', ability: '', gender: '', shiny: false, evs: { hp: 32 }, nature: 'Bold', moves: ['Protect', 'Taunt'], ...change,
});

describe('restoreVersion', () => {
  const version = [set('Garchomp'), set('Sinistcha', { name: 'Old' }), set('Incineroar', { name: 'Old', item: 'Sitrus Berry' })];

  it("goes back to the version, keeping today's nicknames, shinies and places", () => {
    const now = [set('Incineroar', { name: 'Cat', shiny: true, gender: 'F' }), set('Kingambit'), set('Garchomp', { moves: ['Taunt', 'Protect'] })];
    const back = restoreVersion(now, version);
    expect(back.map(({ species }) => species)).toEqual(['Incineroar', 'Sinistcha', 'Garchomp']);
    expect(back[0]).toMatchObject({ name: 'Cat', shiny: true, gender: 'F', item: 'Sitrus Berry' });
    expect(back[1].name).toBe('Old');
    expect(back[2]).toBe(now[2]);
    expect(versionKey(back)).toBe(versionKey(version));
  });

  it('works with fewer or more Pokémon than now', () => {
    for (const now of [[], [set('Kingambit')], [set('Kingambit'), set('Torkoal'), set('Pelipper'), set('Garchomp'), set('Milotic')]]) {
      expect(versionKey(restoreVersion(now, version))).toBe(versionKey(version));
    }
  });
});
