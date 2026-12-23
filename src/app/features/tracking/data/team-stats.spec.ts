import type { PokemonSet } from '@features/teambuilder/models/team';
import type { BattleEntry, TeamVersion } from '@features/tracking/models/tracking';
import { standouts } from './standouts';
import { CountedBattle, fewBattles, hasRate, teamStats, winRate } from './team-stats';

const set = (species: string, ...moves: string[]): PokemonSet => ({ name: '', species, item: '', ability: '', gender: '', shiny: false, evs: {}, nature: '', moves });
const V1 = [set('Whimsicott', 'Tailwind', 'Protect'), set('Garchomp', 'Earthquake'), set('Pelipper', 'Hurricane')];
const V2 = [set('Whimsicott', 'Tailwind', 'Taunt'), set('Garchomp', 'Earthquake'), set('Kingambit', 'Sucker Punch')];
const VERSIONS: TeamVersion[] = [{ number: 1, at: 0, sets: V1 }, { number: 2, at: 0, sets: V2 }];

const battle = (version: number, outcome: BattleEntry['outcome'], used: Record<string, string[]>, more: { kind?: BattleEntry['kind']; started?: boolean; brought?: string[]; rivals?: string[]; conditions?: string[] } = {}): CountedBattle => ({
  entry: { version, outcome, kind: more.kind ?? 'ladder', started: more.started ?? true },
  digest: {
    brought: more.brought ?? Object.keys(used), led: Object.keys(used).slice(0, 1), rivals: more.rivals ?? [], rivalConditions: more.conditions ?? [],
    entered: new Map(Object.entries(used).map(([species, moves]) => [species, new Map(moves.map((move) => [move, moves.filter((m) => m === move).length]))])),
  },
});
const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));

describe('teamStats', () => {
  const battles = [
    battle(1, 'win', { Whimsicott: ['Tailwind', 'Protect', 'Protect'], Garchomp: ['Earthquake'] }, { brought: ['Whimsicott', 'Garchomp', 'Pelipper'] }),
    battle(1, 'loss', { Whimsicott: ['Tailwind'] }),
    battle(2, 'win', { Whimsicott: ['Taunt'], Kingambit: ['Sucker Punch'] }),
    battle(2, 'loss', { Whimsicott: ['Tailwind'] }, { kind: 'challenge' }),
    battle(2, 'win', {}, { started: false }),
  ];
  const stats = teamStats(V2, VERSIONS, battles);
  const of = (species: string) => stats.pokemon.find((pokemon) => pokemon.species === species)!;

  it("keeps challenges out of the results, and battles that didn't start out of everything", () => {
    expect(stats.battles).toBe(4);
    expect(stats.record).toEqual({ wins: 2, losses: 1, ties: 0 });
    expect(stats.challenges).toEqual({ wins: 0, losses: 1, ties: 0 });
    expect(stats.recent).toEqual(['win', 'loss', 'win']);
  });

  it('goes on counting what stays, and starts from none what is new', () => {
    expect(of('Whimsicott')).toMatchObject({ battles: 4, brought: 4, led: 4, record: { wins: 2, losses: 1 } });
    expect(of('Whimsicott').moves).toEqual([
      { move: 'Tailwind', chances: 4, battles: 3, uses: 3 },
      { move: 'Taunt', chances: 2, battles: 1, uses: 1 },
    ]);
    expect(of('Kingambit')).toMatchObject({ battles: 2, brought: 1 });
  });

  it('counts a Pokémon brought that never came out, but no chance for its moves', () => {
    const pelipper = teamStats(V1, VERSIONS, battles).pokemon[2];
    expect(pelipper).toMatchObject({ brought: 1, entered: 0, moves: [{ chances: 0 }] });
  });

  it('can look at one version alone', () => {
    const first = teamStats(V1, VERSIONS, battles, 1);
    expect(first.battles).toBe(2);
    expect(first.pokemon[0].moves[1]).toEqual({ move: 'Protect', chances: 2, battles: 1, uses: 2 });
  });

  it('has no rate with no battles, and says when there are few', () => {
    expect(winRate({ wins: 0, losses: 0, ties: 0 })).toBeNull();
    expect(winRate({ wins: 1, losses: 1, ties: 2 })).toBe(0.25);
    expect(hasRate({ wins: 1, losses: 1, ties: 0 })).toBe(false);
    expect(hasRate({ wins: 2, losses: 1, ties: 0 })).toBe(true);
    expect(fewBattles({ wins: 5, losses: 4, ties: 0 })).toBe(true);
    expect(fewBattles({ wins: 6, losses: 4, ties: 0 })).toBe(false);
  });
});

describe('standouts', () => {
  it('finds the matchup lost most, the move and the Pokémon hardly used and the best matchup', () => {
    const battles = times(20, (i) =>
      battle(2, i < 12 ? 'win' : 'loss', { Whimsicott: i === 0 ? ['Tailwind', 'Taunt'] : ['Tailwind'], Garchomp: ['Earthquake'], ...(i < 3 ? { Kingambit: ['Sucker Punch'] } : {}) }, {
        rivals: i < 6 ? ['Torkoal'] : ['Incineroar'],
        conditions: i > 13 ? ['Trick Room'] : [],
      }),
    );
    const found = standouts(teamStats(V2, VERSIONS, battles));
    expect(found.map((fact) => fact.kind)).toEqual(['worst', 'move', 'benched', 'best']);
    expect(found[0]).toMatchObject({ isCondition: true, matchup: { name: 'Trick Room', record: { wins: 0, losses: 6 } } });
    expect(found[1]).toMatchObject({ move: { move: 'Taunt', chances: 20, battles: 1 } });
    expect(found[2]).toMatchObject({ pokemon: { species: 'Kingambit' } });
    expect(found[3]).toMatchObject({ matchup: { name: 'Torkoal' } });
  });

  it('needs only three battles while the team has few', () => {
    const early = (count: number) => standouts(teamStats(V2, VERSIONS, times(count, () => battle(2, 'win', { Whimsicott: ['Tailwind'], Garchomp: ['Earthquake'] }))));
    expect(early(2)).toEqual([]);
    expect(early(3)).toMatchObject([{ kind: 'move', move: { move: 'Taunt', chances: 3 } }, { kind: 'benched', pokemon: { species: 'Kingambit' } }]);
  });

  it('asks for more behind each fact once there are enough battles', () => {
    const battles = times(20, (i) => battle(1, i < 17 ? 'win' : 'loss', {}, { brought: ['Whimsicott', 'Garchomp', 'Pelipper'], rivals: i < 17 ? [] : ['Torkoal'] }));
    expect(standouts(teamStats(V1, VERSIONS, battles))).toEqual([]);
  });

  it('says nothing of a matchup as good as the rest', () => {
    expect(standouts(teamStats(V1, VERSIONS, times(4, () => battle(1, 'loss', {}, { brought: ['Whimsicott', 'Garchomp', 'Pelipper'], rivals: ['Torkoal'] }))))).toEqual([]);
  });
});
