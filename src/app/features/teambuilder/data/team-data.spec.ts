import { PokemonSet } from '@features/teambuilder/models/team';
import { calcStat, toStatPoints, totalStatPoints } from './game-rules';
import { packTeam } from './packed-team';
import { parseShowdownPaste } from './showdown-paste';

const set = (more: Partial<PokemonSet>): PokemonSet => ({
  name: '',
  species: 'Incineroar',
  item: '',
  ability: '',
  gender: '',
  shiny: false,
  evs: {},
  nature: 'Serious',
  moves: [],
  ...more,
});

describe('packTeam (what /utm sends)', () => {
  it('packs names to letters and digits, EVs always explicit', () => {
    expect(
      packTeam([
        set({
          item: 'Sitrus Berry',
          ability: 'Intimidate',
          moves: ['Fake Out', 'U-turn'],
          nature: 'Careful',
        }),
      ]),
    ).toBe('Incineroar||SitrusBerry|Intimidate|FakeOut,Uturn|Careful|0,0,0,0,0,0|||||');
  });

  it('keeps a nickname (without the separators) and names the species after it', () => {
    expect(packTeam([set({ name: 'Kitty|]', shiny: true, gender: 'F', happiness: 0 })])).toBe(
      'Kitty|Incineroar||||Serious|0,0,0,0,0,0|F||S||0',
    );
  });

  it('joins sets with ]', () => {
    expect(packTeam([set({}), set({ species: 'Rillaboom' })]).split(']')).toHaveLength(2);
  });
});

describe('parseShowdownPaste', () => {
  const paste = `
Croissant (Salamence) (M) @ Salamencite
Ability: Intimidate
Level: 50
Shiny: Yes
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Double-Edge
- Dragon Dance / Protect
- Earthquake

=== [gen9] Second ===

Rillaboom @ Miracle Seed
Ability: Grassy Surge
Tera Type: Fire
- Fake Out
`;

  it('reads nickname, species, gender, item, ability, shine, points, nature and moves', () => {
    const [salamence, rillaboom] = parseShowdownPaste(paste);
    expect(salamence).toEqual({
      name: 'Croissant',
      species: 'Salamence',
      item: 'Salamencite',
      ability: 'Intimidate',
      gender: 'M',
      shiny: true,
      evs: { hp: 2, atk: 32, spe: 32 },
      nature: 'Adamant',
      // A slashed alternative keeps the first.
      moves: ['Double-Edge', 'Dragon Dance', 'Earthquake'],
    });
    expect(rillaboom).toMatchObject({
      name: '',
      species: 'Rillaboom',
      item: 'Miracle Seed',
      moves: ['Fake Out'],
    });
  });
});

describe('stat points', () => {
  it('converts EVs from other games as Champions counts them', () => {
    // 252 EVs: 1 point for the first 4, one more each 8 → 32; 4 EVs → 1.
    expect(toStatPoints({ hp: 4, atk: 252, spe: 252 })).toEqual({ hp: 1, atk: 32, spe: 32 });
  });

  it('keeps stat points as they are within the limits', () => {
    expect(toStatPoints({ hp: 32, atk: 32, def: 2 })).toEqual({ hp: 32, atk: 32, def: 2 });
  });

  it('caps EVs converted past 66 points in all, in stat order', () => {
    const points = toStatPoints({ hp: 252, atk: 252, def: 252 });
    expect(points).toEqual({ hp: 32, atk: 32, def: 2 });
    expect(totalStatPoints(points)).toBe(66);
  });

  it('works stats out at level 50 with the nature', () => {
    // Garchomp: base 108 HP, 130 Atk, 102 Spe.
    expect(calcStat('hp', 108, 2, 'Jolly')).toBe(185);
    expect(calcStat('atk', 130, 32, 'Adamant')).toBe(200);
    expect(calcStat('spa', 80, 0, 'Adamant')).toBe(90);
    expect(calcStat('spe', 102, 32, 'Serious')).toBe(154);
  });
});
