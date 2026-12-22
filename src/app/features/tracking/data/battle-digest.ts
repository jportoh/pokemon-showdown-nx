import type { SideId } from '@features/battle/models/battle';
import { namedCondition, weatherCondition } from '@features/battle/state/field-conditions';
import type { PokemonSet } from '@features/teambuilder/models/team';
import type { BattleRecord } from '@features/tracking/models/tracking';
import { toId } from '@shared/utils/to-id';

/** What the statistics need of a battle, read once from its record. Our Pokémon go by their set's species. */
export interface BattleDigest {
  /** The Pokémon brought, the leads first. */
  brought: string[];
  led: string[];
  /** The ones that came out, each with how many times it used each of its set's moves. */
  entered: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** The opponent's team as team preview shows it: base species, no formes hidden there. */
  rivals: string[];
  /** What the opponent put up: Trick Room, Tailwind, a weather or a terrain, by name. */
  rivalConditions: string[];
}

/** Conditions of a whole field that make a matchup, besides the weathers and the terrains. */
const FIELD = new Set(['Trick Room', 'Tailwind']);

/** A Pokémon's time on the field: who it is (Illusion can be wrong until it breaks), and the moves used. */
interface Stint {
  species: string | null;
  moves: string[];
}

/** Reads a battle played with `sets` (its version's). */
export function digestBattle(record: Pick<BattleRecord, 'side' | 'picks' | 'log'>, sets: readonly PokemonSet[]): BattleDigest {
  const { side } = record;
  const rivalSide: SideId = side === 'p1' ? 'p2' : 'p1';
  const entered = new Map<string, Map<string, number>>();
  const led: string[] = [];
  const rivals = new Set<string>();
  const rivalConditions = new Set<string>();
  /** Our active slots ("p1a"). */
  const stints = new Map<string, Stint>();
  let started = false;
  /** Whose move the last one was: what a weather or a terrain with no `[of]` comes from. */
  let mover = '';

  const leave = (slot: string): void => {
    const stint = stints.get(slot);
    stints.delete(slot);
    if (!stint?.species) return;
    let uses = entered.get(stint.species);
    if (!uses) entered.set(stint.species, (uses = new Map()));
    const known = sets.find((set) => set.species === stint.species)?.moves ?? [];
    for (const used of stint.moves) {
      const move = known.find((name) => toId(name) === toId(used));
      if (move) uses.set(move, (uses.get(move) ?? 0) + 1);
    }
  };

  for (const line of record.log.split('\n')) {
    const [, type, first = '', second = '', ...rest] = line.split('|');
    const slot = first.slice(0, 3);
    const ours = first.startsWith(side);
    switch (type) {
      case 'poke':
        if (first === rivalSide) rivals.add(speciesOf(second).replace(/-\*$/, ''));
        break;
      case 'switch':
      case 'drag': {
        if (!ours) break;
        leave(slot);
        const species = setSpecies(first, second, sets);
        stints.set(slot, { species, moves: [] });
        if (!started && species) led.push(species);
        break;
      }
      case 'replace': {
        // Illusion broke: it was this one all along.
        const stint = ours ? stints.get(slot) : undefined;
        if (stint) stint.species = setSpecies(first, second, sets);
        break;
      }
      case 'turn':
        started = true;
        break;
      case 'move':
        mover = first.slice(0, 2);
        // Not chosen: a turn of a move that lasts several, or one another move or ability called.
        if (ours && !rest.some((part) => part.startsWith('[from]'))) stints.get(slot)?.moves.push(second);
        break;
      case '-weather':
      case '-fieldstart':
      case '-sidestart': {
        const parts = [second, ...rest];
        if (parts.includes('[upkeep]') || first === 'none') break;
        const source = parts.find((part) => part.startsWith('[of] '))?.slice(5, 7) ?? mover;
        const id = (type === '-sidestart' ? second : first).replace(/^move: /, '');
        const by = type === '-sidestart' ? first.slice(0, 2) : source;
        if (by !== rivalSide) break;
        if (type === '-weather') rivalConditions.add(weatherCondition(id, 0).name);
        else if (FIELD.has(id) || id.endsWith(' Terrain')) rivalConditions.add(namedCondition(id, 0).name);
        break;
      }
    }
  }
  for (const slot of [...stints.keys()]) leave(slot);
  const brought = record.picks.length > 0 ? record.picks : [...entered.keys()];
  return { brought, led, entered, rivals: [...rivals], rivalConditions: [...rivalConditions] };
}

function speciesOf(details: string): string {
  return details.split(',')[0];
}

/** The set a Pokémon of ours is: by its species, its nickname, or its species without the forme it's in. */
function setSpecies(ident: string, details: string, sets: readonly PokemonSet[]): string | null {
  const species = speciesOf(details);
  const name = ident.slice(ident.indexOf(':') + 1).trim();
  const base = (text: string): string => toId(text.split('-')[0]);
  const set =
    sets.find((candidate) => toId(candidate.species) === toId(species)) ??
    sets.find((candidate) => candidate.name !== '' && candidate.name === name) ??
    sets.find((candidate) => base(candidate.species) === base(species));
  return set?.species ?? null;
}
