import type { PokemonSet } from '@features/teambuilder/models/team';
import { findVersion, versionKey } from './team-version';

const set = (change: Partial<PokemonSet> = {}): PokemonSet => ({
  name: '', species: 'Whimsicott', item: 'Mental Herb', ability: 'Prankster', gender: '', shiny: false,
  evs: { hp: 32, spe: 32 }, nature: 'Timid', moves: ['Tailwind', 'Moonblast', 'Encore', 'Protect'], ...change,
});
const other = set({ species: 'Garchomp', item: 'Choice Scarf', moves: ['Earthquake'] });

describe('versionKey', () => {
  const key = versionKey([set(), other]);

  it.each<[string, PokemonSet[]]>([
    ['a nickname', [set({ name: 'Puff' }), other]],
    ['a shiny', [set({ shiny: true }), other]],
    ['the order of the Pokémon', [other, set()]],
    ['the order of the moves', [set({ moves: ['Protect', 'Encore', 'Moonblast', 'Tailwind'] }), other]],
    ['a stat written as 0', [set({ evs: { hp: 32, atk: 0, spe: 32 } }), other]],
  ])('is the same version after %s', (_, sets) => expect(versionKey(sets)).toBe(key));

  it.each<[string, PokemonSet[]]>([
    ['a move', [set({ moves: ['Tailwind', 'Moonblast', 'Encore', 'Taunt'] }), other]],
    ['an item', [set({ item: 'Focus Sash' }), other]],
    ['an ability', [set({ ability: 'Infiltrator' }), other]],
    ['a nature', [set({ nature: 'Bold' }), other]],
    ['a stat point', [set({ evs: { hp: 31, def: 1, spe: 32 } }), other]],
    ['a Pokémon', [set({ species: 'Tornadus' }), other]],
    ['a Pokémon fewer', [set()]],
  ])('is another version after changing %s', (_, sets) => expect(versionKey(sets)).not.toBe(key));

  it('finds the version a team went back to', () => {
    const versions = [{ number: 1, at: 0, sets: [set(), other] }, { number: 2, at: 0, sets: [set({ item: 'Focus Sash' }), other] }];
    expect(findVersion(versions, [other, set({ name: 'Puff' })])?.number).toBe(1);
    expect(findVersion(versions, [other])).toBeUndefined();
  });
});
