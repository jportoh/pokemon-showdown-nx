import { TestBed } from '@angular/core/testing';
import type { PokemonSet, Team } from '@features/teambuilder/models/team';
import type { BattleRecord } from '@features/tracking/models/tracking';
import { TeamPerformance } from './team-performance';
import { TrackingStore } from './tracking-store';

const set = (species: string, move: string): PokemonSet => ({ name: '', species, item: '', ability: '', gender: '', shiny: false, evs: {}, nature: '', moves: [move] });
const V1 = [set('Garchomp', 'Earthquake')];
const V2 = [set('Garchomp', 'Rock Slide')];
const team = (sets: PokemonSet[]): Team => ({ id: 'a', name: 'a', format: 'gen9ou', sets });

describe('TeamPerformance', () => {
  let store: TrackingStore;
  let performances: TeamPerformance;
  const play = (n: number, sets: PokemonSet[], outcome: BattleRecord['outcome'], started = true) =>
    store.record(sets, {
      teamId: 'a', room: `battle-gen9ou-${n}`, format: 'gen9ou', at: n, kind: 'ladder', outcome, ending: 'normal', started, side: 'p1',
      picks: ['Garchomp'], ratings: { ours: null, theirs: null }, set: null,
      log: `|poke|p2|Torkoal, L50|\n|switch|p1a: Garchomp|Garchomp, L50|100/100\n|turn|1\n|move|p1a: Garchomp|${sets[0].moves[0]}|p2a: Torkoal`,
    });

  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
    store = TestBed.inject(TrackingStore);
    performances = TestBed.inject(TeamPerformance);
    store.track('a');
  });

  it('has none played yet', () => expect(performances.of(team(V1)).stats?.battles).toBe(0));

  it('counts every version, or only one, and new battles as they come', () => {
    play(1, V1, 'win');
    play(2, V1, 'loss');
    play(3, V2, 'win');
    play(4, V2, 'win', false);
    const all = performances.of(team(V2)).stats!;
    expect(all.record).toEqual({ wins: 2, losses: 1, ties: 0 });
    expect(all.pokemon[0]).toMatchObject({ brought: 3, moves: [{ move: 'Rock Slide', chances: 1, battles: 1 }] });
    expect(all.rivals).toEqual([{ name: 'Torkoal', record: { wins: 2, losses: 1, ties: 0 } }]);
    expect(performances.of(team(V2), 1).stats).toMatchObject({ battles: 2, pokemon: [{ moves: [{ move: 'Earthquake', battles: 2 }] }] });
    play(5, V2, 'loss');
    expect(performances.of(team(V2)).stats?.battles).toBe(4);
  });

  it('keeps the same statistics from frame to frame', () => {
    play(1, V1, 'win');
    const shown = team(V1);
    expect(performances.of(shown).stats).toBe(performances.of(shown).stats);
  });

  it('reads a long history a few battles at a time', () => {
    play(1, V1, 'win');
    play(2, V1, 'win');
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 3));
    expect(performances.of(team(V1))).toEqual({ stats: null, loaded: 0.5 });
    expect(performances.of(team(V1)).stats?.battles).toBe(2);
    clock.mockRestore();
  });

  it('leaves out a battle whose file is gone', () => {
    play(1, V1, 'win');
    play(2, V1, 'win');
    localStorage.removeItem('psb.tracking.battle-gen9ou-1.v1');
    expect(performances.of(team(V1)).stats?.battles).toBe(1);
  });
});
