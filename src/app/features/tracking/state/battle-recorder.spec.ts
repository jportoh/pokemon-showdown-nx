import { TestBed } from '@angular/core/testing';
import type { RequestPokemon } from '@features/battle/models/battle';
import { SentTeams } from '@features/connection/sent-teams';
import { ShowdownConnection } from '@features/connection/showdown-connection';
import type { PokemonSet, Team } from '@features/teambuilder/models/team';
import { TeamStore } from '@features/teambuilder/state/team-store';
import { toId } from '@shared/utils/to-id';
import { Subject } from 'rxjs';
import { BattleRecorder } from './battle-recorder';
import { TrackingStore } from './tracking-store';

const FORMAT = 'gen9championsvgc2026regmd';
const set = (species: string, moves: string[], item = 'Sitrus Berry'): PokemonSet => ({
  name: '', species, item, ability: 'Pressure', gender: '', shiny: false, evs: {}, nature: 'Hardy', moves,
});
const SETS = [
  set('Incineroar', ['Fake Out', 'Flare Blitz']),
  set('Garchomp', ['Earthquake', 'Dragon Claw'], 'Choice Scarf'),
  set('Whimsicott', ['Tailwind', 'Encore'], 'Focus Sash'),
  set('Kingambit', ['Sucker Punch', 'Return'], 'Black Glasses'),
  set('Pelipper', ['Hurricane', 'Protect'], 'Damp Rock'),
];
const team = (id: string, sets = SETS): Team => ({ id, name: id, format: FORMAT, sets });

/** What the server sends of a Pokémon of ours. */
const asked = (from: PokemonSet): RequestPokemon => ({
  ident: `p1: ${from.species}`, details: `${from.species}, L50`, condition: '100/100', active: false,
  moves: from.moves.map((move) => (move === 'Return' ? 'return102' : toId(move))), item: toId(from.item),
});
const request = (sets: PokemonSet[], more: object) =>
  `|request|${JSON.stringify({ rqid: 1, ...more, side: { name: 'Me', id: 'p1', pokemon: sets.map(asked) } })}`;

describe('BattleRecorder', () => {
  let frames: Subject<{ roomId: string; lines: string[] }>;
  let store: TrackingStore;
  let sent: SentTeams;

  const start = () => {
    TestBed.resetTestingModule();
    frames = new Subject();
    TestBed.configureTestingModule({ providers: [{ provide: ShowdownConnection, useValue: { frames } }] });
    store = TestBed.inject(TrackingStore);
    sent = TestBed.inject(SentTeams);
    TestBed.inject(BattleRecorder);
  };
  const send = (roomId: string, ...lines: string[]) => frames.next({ roomId, lines });
  const OPENING = ['|init|battle', '|player|p1|Me|1|1500', '|player|p2|Rival|1|1450', '|rated|', '|teampreview|4'];
  const open = (room: string, sets = SETS) => {
    send(room, ...OPENING);
    send(room, request(sets, { teamPreview: true }));
  };
  const play = (room: string, sets = SETS, end = '|win|Me') => {
    open(room, sets);
    send(room, request([sets[2], sets[0], sets[3], sets[1]], { active: [{}, {}] }));
    send(room, '|start', '|turn|1', '|c|☆Rival|hello');
    send(room, end);
  };

  beforeEach(() => {
    localStorage.clear();
    start();
    store.track('a');
  });

  it('records a battle with what we brought, and without the chat', () => {
    sent.remember(FORMAT, team('a'));
    play(`battle-${FORMAT}-1`);
    expect(store.summary(team('a'))).toEqual({ version: 1, versions: 1, battles: 1, edited: false });
    const battle = store.battle(`battle-${FORMAT}-1`);
    expect(battle).toMatchObject({ teamId: 'a', version: 1, format: FORMAT, kind: 'ladder', outcome: 'win', ratings: { ours: 1500, theirs: 1450 } });
    expect(battle?.picks).toEqual(['Whimsicott', 'Incineroar', 'Kingambit', 'Garchomp']);
    expect(battle?.log).toContain('|turn|1');
    expect(battle?.log).not.toContain('hello');
  });

  it('makes a version when a change is played, and goes back to an old one', () => {
    const changed = [set('Incineroar', ['Fake Out', 'Taunt']), ...SETS.slice(1)];
    sent.remember(FORMAT, team('a'));
    play(`battle-${FORMAT}-1`);
    expect(store.summary(team('a', changed))?.edited).toBe(true);
    sent.remember(FORMAT, team('a', changed));
    play(`battle-${FORMAT}-2`, changed);
    sent.remember(FORMAT, team('a'));
    play(`battle-${FORMAT}-3`);
    expect(store.history('a')?.battles.map(({ version }) => version)).toEqual([1, 2, 1]);
    expect(store.history('a')?.versions).toHaveLength(2);
    expect(store.summary(team('a'))).toMatchObject({ version: 1, edited: false });
    expect(store.summary(team('a', changed))).toMatchObject({ version: 2, edited: false });
  });

  it('tells which team a battle is played with when another was sent since', () => {
    const others = [set('Torkoal', ['Eruption', 'Protect']), set('Hatterene', ['Trick Room', 'Psychic']), ...SETS.slice(2)];
    store.track('b');
    sent.remember(FORMAT, team('a'));
    sent.remember(FORMAT, team('b', others));
    play(`battle-${FORMAT}-1`);
    expect(store.history('a')?.battles).toHaveLength(1);
    expect(store.history('b')?.battles).toHaveLength(0);
  });

  it('starts over after a drop, and records the battle once', () => {
    const room = `battle-${FORMAT}-1`;
    sent.remember(FORMAT, team('a'));
    open(room);
    send(room, request([SETS[2], SETS[0], SETS[3], SETS[1]], { active: [{}, {}] }));
    send(room, '|start', '|turn|1');
    send(room, ...OPENING, '|start', '|turn|1', '|turn|2');
    send(room, request([SETS[0], SETS[1], SETS[2], SETS[3]], { active: [{}, {}] }));
    send(room, '|win|Rival');
    const battle = store.battle(room);
    expect(battle?.outcome).toBe('loss');
    expect(battle?.log.match(/\|turn\|1/g)).toHaveLength(1);
    expect(battle?.picks[0]).toBe('Whimsicott');
    play(room);
    expect(store.history('a')?.battles).toHaveLength(1);
  });

  it("leaves out battles we watch, untracked teams' and ones that never end", () => {
    sent.remember(FORMAT, team('a'));
    send(`battle-${FORMAT}-1`, ...OPENING, '|start', '|turn|1');
    send(`battle-${FORMAT}-1`, '|win|Me');
    open(`battle-${FORMAT}-2`);
    send(`battle-${FORMAT}-2`, '|deinit');
    sent.remember(FORMAT, team('untracked', [set('Torkoal', ['Eruption']), set('Hatterene', ['Trick Room'])]));
    play(`battle-${FORMAT}-3`, [set('Torkoal', ['Eruption']), set('Hatterene', ['Trick Room']), SETS[2], SETS[3]]);
    expect(store.history('a')?.battles).toHaveLength(0);
  });

  it("keeps a battle forfeited before turn 1, but doesn't count it", () => {
    sent.remember(FORMAT, team('a'));
    open(`battle-${FORMAT}-1`);
    send(`battle-${FORMAT}-1`, '|-message|Rival forfeited.', '|win|Me');
    expect(store.history('a')?.battles).toHaveLength(1);
    expect(store.summary(team('a'))?.battles).toBe(0);
  });

  it('is all there the next time the app starts, even with one copy spoiled', () => {
    sent.remember(FORMAT, team('a'));
    play(`battle-${FORMAT}-1`);
    localStorage.setItem('psb.tracking.team.a.v1', '{"teamId":"a","vers');
    start();
    expect(store.summary(team('a'))).toMatchObject({ version: 1, battles: 1 });
  });

  it('forgets everything when the team is deleted', () => {
    const teams = TestBed.inject(TeamStore);
    const id = teams.create('Rain', FORMAT, SETS);
    store.track(id);
    sent.remember(FORMAT, teams.team(id)!);
    play(`battle-${FORMAT}-9`);
    expect(store.battle(`battle-${FORMAT}-9`)).not.toBeNull();
    teams.remove(id);
    expect(store.isTracked(id)).toBe(false);
    expect(Object.keys(localStorage).filter((key) => key.includes(id) || key.includes('-9'))).toEqual([]);
    expect(store.isTracked('a')).toBe(true);
  });
});
