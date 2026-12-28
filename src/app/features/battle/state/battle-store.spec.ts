import { pokemonOf, watchBattle } from '../../../../testing/watch-battle';
import bssTransformDrag from '../../../../testing/battle-logs/bss-transform-drag';
import gen3SubstituteBatonPass from '../../../../testing/battle-logs/gen3-substitute-baton-pass';
import gen9RandomTera from '../../../../testing/battle-logs/gen9-random-tera';
import illusion from '../../../../testing/battle-logs/illusion';
import vgcBo3Game from '../../../../testing/battle-logs/vgc-bo3-game';
import vgcMegaHospitality from '../../../../testing/battle-logs/vgc-mega-hospitality';

// The battle protocol, from real battles (src/testing/battle-logs, added with
// scripts/add-battle-fixture.mjs). Each log is watched to its end; then:
// - every log: what the log itself says about each Pokémon (HP, fainted, status, moves used, forme,
//   Tera type), the turn, the winner and the players, read here straight from its lines;
// - each log: what it's in the set for (an ability on its owner, Illusion, Transform…), by hand.
// A protocol bug found on the console: add its replay as a fixture and a test for it here.

const FIXTURES = {
  'vgc-mega-hospitality': vgcMegaHospitality,
  'bss-transform-drag': bssTransformDrag,
  'gen9-random-tera': gen9RandomTera,
  'gen3-substitute-baton-pass': gen3SubstituteBatonPass,
  illusion,
  'vgc-bo3-game': vgcBo3Game,
};

interface Expected {
  hp: number;
  maxHp: number;
  fainted: boolean;
  status: string;
  species: string;
  tera?: string;
  moves: string[];
}

interface ExpectedBattle {
  players: { p1: string; p2: string };
  gen: number;
  gameType: 'singles' | 'doubles';
  turn: number;
  winner: string;
  pokemon: Map<string, Expected>;
}

/** "p1a: Garchomp" → "p1: Garchomp". */
const keyOf = (ident: string) => `${ident.slice(0, 2)}: ${ident.slice(ident.indexOf(': ') + 2)}`;

/**
 * What a log says, read from its lines with no help from the store. Pokémon an Illusion was broken
 * on, and the ones they were disguised as, are left out (their own tests check them).
 */
function readLog(log: string): ExpectedBattle {
  const battle: ExpectedBattle = {
    players: { p1: '', p2: '' },
    gen: 9,
    gameType: 'doubles',
    turn: 0,
    winner: '',
    pokemon: new Map(),
  };
  const disguised = new Set<string>();
  const active = new Map<string, string>();
  const setCondition = (p: Expected, condition: string) => {
    const [hp, status = ''] = condition.split(' ');
    if (status === 'fnt' || hp === '0') {
      p.hp = 0;
      return;
    }
    const [now, max] = hp.split('/').map(Number);
    p.hp = now;
    p.maxHp = max || p.maxHp;
    p.status = status;
  };
  for (const line of log.split('\n')) {
    const parts = line.split('|').slice(1);
    const [command, first = '', second = '', third = ''] = parts;
    const from = parts
      .find((part) => part.startsWith('[from]'))
      ?.slice('[from]'.length)
      .trim();
    const pokemon =
      first.startsWith('p') && first.includes(': ') ? battle.pokemon.get(keyOf(first)) : undefined;
    switch (command) {
      case 'player':
        if ((first === 'p1' || first === 'p2') && second) battle.players[first] = second;
        break;
      case 'gen':
        battle.gen = Number(first);
        break;
      case 'gametype':
        battle.gameType = first === 'singles' ? 'singles' : 'doubles';
        break;
      case 'switch':
      case 'drag': {
        const key = keyOf(first);
        const known = battle.pokemon.get(key) ?? {
          hp: 0,
          maxHp: 100,
          fainted: false,
          status: '',
          species: '',
          moves: [],
        };
        known.species = second.split(', ')[0];
        setCondition(known, third);
        battle.pokemon.set(key, known);
        active.set(first.slice(0, 3), key);
        break;
      }
      case 'replace':
        disguised.add(keyOf(first)).add(active.get(first.slice(0, 3)) ?? '');
        break;
      case 'detailschange':
      case '-formechange':
        if (pokemon) pokemon.species = second.split(', ')[0];
        break;
      case '-terastallize':
        if (pokemon) pokemon.tera = second;
        break;
      case '-damage':
      case '-heal':
      case '-sethp':
        if (pokemon) setCondition(pokemon, second);
        break;
      case '-status':
        if (pokemon) pokemon.status = second;
        break;
      case '-curestatus':
        if (pokemon) pokemon.status = '';
        break;
      case 'faint':
        if (pokemon) Object.assign(pokemon, { hp: 0, fainted: true, status: '' });
        break;
      case 'move':
        if (
          pokemon &&
          second !== 'Struggle' &&
          (from === undefined || from === 'lockedmove') &&
          !pokemon.moves.includes(second)
        )
          pokemon.moves.push(second);
        break;
      case 'turn':
        battle.turn = Number(first);
        break;
      case 'win':
        battle.winner = first;
        break;
    }
  }
  for (const key of disguised) battle.pokemon.delete(key);
  return battle;
}

describe('BattleStore, watching real battles', () => {
  describe.each(Object.entries(FIXTURES))('%s', (_name, log) => {
    const expected = readLog(log);
    const store = watchBattle(log);

    it('ends where the log ends: players, generation, game type, turn and winner', () => {
      const sides = store.sides();
      expect({ p1: sides.p1.name, p2: sides.p2.name }).toEqual(expected.players);
      expect(store.gen()).toBe(expected.gen);
      expect(store.gameType()).toBe(expected.gameType);
      expect(store.turn()).toBe(expected.turn);
      expect(store.winner()).toBe(expected.winner);
      expect(store.result()).toBe(expected.winner === expected.players.p1 ? 'win' : 'loss');
    });

    it.each([...expected.pokemon])('%s: HP, status, forme, Tera type and moves', (ident, want) => {
      const pokemon = pokemonOf(store, ident);
      expect(pokemon).toBeDefined();
      expect({
        hp: pokemon!.hp,
        maxHp: pokemon!.maxHp,
        fainted: pokemon!.fainted,
        status: pokemon!.status,
        species: pokemon!.species,
        tera: pokemon!.tera,
        moves: pokemon!.moves,
      }).toEqual({ ...want, tera: want.tera });
    });

    it("lists no Pokémon the log didn't send out", () => {
      const seen = new Set(
        [...log.matchAll(/^\|(?:switch|drag|replace)\|(p[12])[ab]: ([^|]+)\|/gm)].map(
          (m) => `${m[1]}: ${m[2]}`,
        ),
      );
      const listed = [...store.sides().p1.pokemon, ...store.sides().p2.pokemon].map((p) => p.ident);
      expect(listed.filter((ident) => !seen.has(ident))).toEqual([]);
    });
  });

  it('VGC: Megas take their forme and show their stone; Hospitality is its owner’s, not the healed ally’s', () => {
    const store = watchBattle(vgcMegaHospitality);
    expect(pokemonOf(store, 'p1: Heatran')).toMatchObject({
      species: 'Heatran-Mega',
      item: 'Heatranite',
    });
    expect(pokemonOf(store, 'p2: Tyranitar')).toMatchObject({
      species: 'Tyranitar-Mega',
      item: 'Tyranitarite',
    });
    expect(pokemonOf(store, 'p2: Sinistcha')?.ability).toBe('Hospitality');
    expect(pokemonOf(store, 'p2: Tyranitar')?.ability).not.toBe('Hospitality');
    // Knocked off: gone, and remembered as lost.
    expect(pokemonOf(store, 'p1: Sylveon')).toMatchObject({ item: '', lostItem: 'Choice Specs' });
  });

  it('BSS: Imposter is Ditto’s, an eaten berry is lost, a Mega takes its forme', () => {
    const store = watchBattle(bssTransformDrag);
    expect(store.gameType()).toBe('singles');
    expect(pokemonOf(store, 'p1: Ditto')?.ability).toBe('Imposter');
    expect(pokemonOf(store, 'p2: Hippowdon')).toMatchObject({ item: '', lostItem: 'Sitrus Berry' });
    expect(pokemonOf(store, 'p1: Aggron')).toMatchObject({
      species: 'Aggron-Mega',
      item: 'Aggronite',
    });
  });

  it('Gen 9 Random: Tera type, abilities shown as they act, a used White Herb', () => {
    const store = watchBattle(gen9RandomTera);
    expect(pokemonOf(store, 'p2: Cloyster')).toMatchObject({
      tera: 'Ice',
      item: '',
      lostItem: 'White Herb',
    });
    expect(pokemonOf(store, 'p1: Stantler')?.ability).toBe('Intimidate');
    expect(pokemonOf(store, 'p2: Tatsugiri')?.ability).toBe('Storm Drain');
  });

  it('Gen 3: Substitute ends before Baton Pass, so the one passed to has none', () => {
    const store = watchBattle(gen3SubstituteBatonPass);
    expect(store.gen()).toBe(3);
    expect(pokemonOf(store, 'p2: Zapdos')).toMatchObject({
      ability: 'Pressure',
      moves: expect.arrayContaining(['Substitute', 'Baton Pass']),
    });
    expect(pokemonOf(store, 'p2: Latios')?.substitute).toBeFalsy();
  });

  it('Illusion: what Zoroark did in disguise is its own, not the Pokémon it looked like', () => {
    const store = watchBattle(illusion);
    // Zoroark led as "Vikavolt", used Psychic three times and fainted on turn 3.
    expect(pokemonOf(store, 'p1: Zoroark')).toMatchObject({
      species: 'Zoroark',
      fainted: true,
      hp: 0,
      moves: ['Psychic'],
    });
    // The real Vikavolt came out on its own later: only its own move, its own HP.
    expect(pokemonOf(store, 'p1: Vikavolt')).toMatchObject({
      fainted: true,
      moves: ['Volt Switch'],
    });
  });

  it('Illusion as a Pokémon already seen: it goes back to what it had done itself', () => {
    const store = watchBattle(
      [
        '|player|p1|Player1',
        '|player|p2|Player2',
        '|gametype|singles',
        '|gen|9',
        '|start',
        '|switch|p1a: Vikavolt|Vikavolt, L83, M|100/100',
        '|switch|p2a: Mew|Mew, L80|100/100',
        '|turn|1',
        '|move|p1a: Vikavolt|Thunderbolt|p2a: Mew',
        '|-damage|p2a: Mew|60/100',
        '|turn|2',
        '|switch|p1a: Pikachu|Pikachu, L90, F|100/100',
        '|turn|3',
        '|switch|p1a: Vikavolt|Vikavolt, L83, M|100/100',
        '|move|p1a: Vikavolt|Night Daze|p2a: Mew',
        '|-damage|p2a: Mew|20/100',
        '|move|p2a: Mew|Aura Sphere|p1a: Vikavolt',
        '|-damage|p1a: Vikavolt|40/100',
        '|replace|p1a: Zoroark|Zoroark, L83, F',
        '|-end|p1a: Zoroark|Illusion',
        '|turn|4',
      ].join('\n'),
    );
    expect(pokemonOf(store, 'p1: Zoroark')).toMatchObject({ hp: 40, moves: ['Night Daze'] });
    expect(pokemonOf(store, 'p1: Vikavolt')).toMatchObject({
      hp: 100,
      fainted: false,
      moves: ['Thunderbolt'],
    });
    expect(store.sides().p1.active[0]?.ident).toBe('p1: Zoroark');
  });

  it('Bo3: the format names the set; Intimidate on both Incineroars', () => {
    const store = watchBattle(vgcBo3Game);
    expect(store.format()).toContain('(Bo3)');
    expect(pokemonOf(store, 'p1: Incineroar')?.ability).toBe('Intimidate');
    expect(pokemonOf(store, 'p2: Incineroar')?.ability).toBe('Intimidate');
    expect(pokemonOf(store, 'p1: Espathra')?.ability).toBe('Speed Boost');
    expect(pokemonOf(store, 'p2: Delphox')?.species).toBe('Delphox-Mega');
  });
});

describe('Commander', () => {
  const start = [
    '|init|battle',
    '|gametype|doubles',
    '|player|p1|Player1|',
    '|player|p2|Player2|',
    '|gen|9',
    '|start',
    '|switch|p1a: Dondozo|Dondozo, L50|100/100',
    '|switch|p1b: Tatsugiri|Tatsugiri, L50|100/100',
    '|switch|p2a: Raichu|Raichu, L50|100/100',
    '|switch|p2b: Gengar|Gengar, L50|100/100',
    '|-activate|p1b: Tatsugiri|ability: Commander|[of] p1a: Dondozo',
    '|turn|1',
  ];
  const commanding = (lines: string[]) => !!pokemonOf(watchBattle([...start, ...lines].join('\n')), 'p1: Tatsugiri')?.volatiles['commanding'];

  it('keeps Tatsugiri off the field while Dondozo stands', () => {
    expect(commanding([])).toBe(true);
    expect(commanding(['|faint|p2a: Raichu', '|switch|p2a: Zapdos|Zapdos, L50|100/100'])).toBe(true);
  });

  it('brings it back once Dondozo faints', () => {
    expect(commanding(['|faint|p1a: Dondozo'])).toBe(false);
  });
});

describe('undoing the choice sent', () => {
  const request = '|request|{"teamPreview":true,"rqid":3,"side":{"name":"Player1","id":"p1","pokemon":[]}}';

  /** Our battle at team preview with the picks sent, then `frame`: whether they can still be taken back. */
  function canUndoAfter(frame: string): boolean {
    const store = watchBattle('|init|battle');
    let send: (frame: string) => void = () => undefined;
    store.start({ roomId: 'battle-test', start: (onMessage) => void (send = onMessage), choose() {}, undo() {}, forfeit() {}, stop() {} });
    send(`|init|battle\n|player|p1|Player1|\n|player|p2|Player2|\n|poke|p1|Raichu|\n|poke|p2|Gengar|\n|teampreview\n${request}`);
    store.choose('team 1');
    expect(store.canUndo()).toBe(true);
    send(frame);
    return store.canUndo();
  }

  it('stays possible while the room only talks, or the opponent drops and comes back', () => {
    expect(canUndoAfter('|player|p2|\n|l|☆Player2')).toBe(true);
    expect(canUndoAfter('|player|p2|Player2|101|')).toBe(true);
    expect(canUndoAfter('|-message|All players are inactive.')).toBe(true);
  });

  it('ends once the battle goes on', () => {
    expect(canUndoAfter('|t:|1\n|start')).toBe(false);
  });
});
