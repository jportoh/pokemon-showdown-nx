import { STAT_IDS, STAT_NAMES } from '@features/teambuilder/data/game-rules';
import type { PokemonSet } from '@features/teambuilder/models/team';
import type { TeamVersion } from '@features/tracking/models/tracking';
import { toId } from '@shared/utils/to-id';

/** Something of a Pokémon that's another now; '' is none. */
export interface Change {
  what: 'item' | 'ability' | 'move' | 'nature' | 'stats';
  from: string;
  to: string;
}

/** A Pokémon that came, left, or stayed with something changed. */
export type PokemonChange = { species: string } & ({ kind: 'added' | 'removed' } | { kind: 'changed'; changes: Change[] });

/**
 * What it takes to go from a team's contents to others, by what makes a version (versionKey): the ones
 * that leave, the ones that come, and what's changed in the ones that stay, in the new team's order.
 */
export function versionChanges(from: readonly PokemonSet[], to: readonly PokemonSet[]): PokemonChange[] {
  const before = new Map(from.map((set) => [toId(set.species), set]));
  const after = new Set(to.map((set) => toId(set.species)));
  const removed = from.filter((set) => !after.has(toId(set.species))).map(({ species }): PokemonChange => ({ species, kind: 'removed' }));
  const rest = to.flatMap((set): PokemonChange[] => {
    const { species } = set;
    const old = before.get(toId(species));
    if (!old) return [{ species, kind: 'added' }];
    const changes = setChanges(old, set);
    return changes.length > 0 ? [{ species, kind: 'changed', changes }] : [];
  });
  return [...removed, ...rest];
}

/** How many things changed: a Pokémon that came or left counts as a whole set of moves. */
const size = (changes: readonly PokemonChange[]): number => changes.reduce((sum, change) => sum + (change.kind === 'changed' ? change.changes.length : 4), 0);

/** The version an edited team is nearest to, the newest of those as near: the one it was edited from, in all likelihood. */
export function nearestVersion(versions: readonly TeamVersion[], sets: readonly PokemonSet[]): TeamVersion | undefined {
  let nearest: { version: TeamVersion; size: number } | undefined;
  for (const version of versions) {
    const away = size(versionChanges(version.sets, sets));
    if (!nearest || away <= nearest.size) nearest = { version, size: away };
  }
  return nearest?.version;
}

function setChanges(from: PokemonSet, to: PokemonSet): Change[] {
  const changes: Change[] = [];
  for (const what of ['item', 'ability', 'nature'] as const) {
    if (toId(from[what]) !== toId(to[what])) changes.push({ what, from: from[what], to: to[what] });
  }
  const only = (moves: readonly string[], others: readonly string[]): string[] => moves.filter((move) => move && !others.some((other) => toId(other) === toId(move)));
  const gone = only(from.moves, to.moves);
  const come = only(to.moves, from.moves);
  for (let i = 0; i < Math.max(gone.length, come.length); i++) changes.push({ what: 'move', from: gone[i] ?? '', to: come[i] ?? '' });
  if (STAT_IDS.some((stat) => (from.evs[stat] ?? 0) !== (to.evs[stat] ?? 0))) changes.push({ what: 'stats', from: spread(from), to: spread(to) });
  return changes;
}

/** "32 HP / 2 Def / 32 Spe". */
function spread({ evs }: PokemonSet): string {
  return STAT_IDS.filter((stat) => evs[stat]).map((stat) => `${evs[stat]} ${STAT_NAMES[stat]}`).join(' / ');
}
