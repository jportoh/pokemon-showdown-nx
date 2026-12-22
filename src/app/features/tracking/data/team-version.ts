import { STAT_IDS } from '@features/teambuilder/data/game-rules';
import type { PokemonSet } from '@features/teambuilder/models/team';
import type { TeamVersion } from '@features/tracking/models/tracking';
import { toId } from '@shared/utils/to-id';

/** Teams are never changed in place (TeamStore), so a team's key is worked out once. */
const keys = new WeakMap<readonly PokemonSet[], string>();

/**
 * What makes a version: each Pokémon's species, item, ability, moves, nature and stat points. Two
 * teams with the same key are the same version: nicknames, shinies and the order of the Pokémon or of
 * their moves change nothing in how a team plays.
 */
export function versionKey(sets: readonly PokemonSet[]): string {
  let key = keys.get(sets);
  if (key === undefined) {
    key = sets.map(setKey).sort().join(']');
    keys.set(sets, key);
  }
  return key;
}

function setKey(set: PokemonSet): string {
  return [
    toId(set.species),
    toId(set.item),
    toId(set.ability),
    set.moves.map(toId).filter(Boolean).sort().join(','),
    toId(set.nature),
    STAT_IDS.map((stat) => set.evs[stat] ?? 0).join(','),
  ].join('|');
}

/** The version with exactly these contents, if the team has been played with them. */
export function findVersion(versions: readonly TeamVersion[], sets: readonly PokemonSet[]): TeamVersion | undefined {
  const key = versionKey(sets);
  return versions.find((version) => versionKey(version.sets) === key);
}
