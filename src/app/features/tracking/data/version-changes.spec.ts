import type { PokemonSet } from '@features/teambuilder/models/team';
import { nearestVersion, versionChanges } from './version-changes';

const set = (species: string, change: Partial<PokemonSet> = {}): PokemonSet => ({
  name: '', species, item: 'Sitrus Berry', ability: 'Intimidate', gender: '', shiny: false, evs: { hp: 32 }, nature: 'Bold', moves: ['Protect', 'Fake Out'], ...change,
});

describe('nearestVersion', () => {
  const versions = [[set('Incineroar'), set('Garchomp')], [set('Incineroar'), set('Torkoal')]].map((sets, i) => ({ number: i + 1, at: 0, sets }));

  it('finds the version a team was edited from, the newest when it could be either', () => {
    expect(nearestVersion(versions, [set('Incineroar', { item: 'Leftovers' }), set('Garchomp')])?.number).toBe(1);
    expect(nearestVersion(versions, [set('Incineroar'), set('Milotic')])?.number).toBe(2);
    expect(nearestVersion([], [])).toBeUndefined();
  });
});

describe('versionChanges', () => {
  it('says what came, what left and what changed in the ones that stay', () => {
    const from = [set('Incineroar'), set('Garchomp')];
    const to = [set('Torkoal'), set('Incineroar', { item: 'Safety Goggles', moves: ['Fake Out', 'Taunt'], evs: { hp: 30, spe: 2 } })];
    expect(versionChanges(from, to)).toEqual([
      { species: 'Garchomp', kind: 'removed' },
      { species: 'Torkoal', kind: 'added' },
      {
        species: 'Incineroar',
        kind: 'changed',
        changes: [
          { what: 'item', from: 'Sitrus Berry', to: 'Safety Goggles' },
          { what: 'move', from: 'Protect', to: 'Taunt' },
          { what: 'stats', from: '32 HP', to: '30 HP / 2 Spe' },
        ],
      },
    ]);
  });

  it('leaves out what makes no version: nicknames, shinies and orders', () => {
    const from = [set('Incineroar'), set('Garchomp')];
    expect(versionChanges(from, [set('Garchomp', { shiny: true }), set('Incineroar', { name: 'Cat', moves: ['Fake Out', 'Protect', ''] })])).toEqual([]);
  });

  it('shows a move with none in its place', () => {
    expect(versionChanges([set('Incineroar')], [set('Incineroar', { moves: ['Protect'] })])).toEqual([
      { species: 'Incineroar', kind: 'changed', changes: [{ what: 'move', from: 'Fake Out', to: '' }] },
    ]);
  });
});
