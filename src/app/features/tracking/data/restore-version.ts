import type { PokemonSet } from '@features/teambuilder/models/team';
import { toId } from '@shared/utils/to-id';
import { versionKey } from './team-version';

/**
 * A team's contents taken back to a version's. What isn't part of a version stays as it is now in the
 * Pokémon the two share: the nickname, the shiny, the gender, and its place in the team. The ones that
 * come back take the places of the ones that go.
 */
export function restoreVersion(now: readonly PokemonSet[], version: readonly PokemonSet[]): PokemonSet[] {
  const coming = [...version];
  const kept = now.map((current) => {
    const index = coming.findIndex((set) => toId(set.species) === toId(current.species));
    if (index < 0) return null;
    const [old] = coming.splice(index, 1);
    // The same in all that counts: not even its moves change places.
    if (versionKey([old]) === versionKey([current])) return current;
    const { name, shiny, gender, happiness } = current;
    return { ...old, name, shiny, gender, happiness };
  });
  const placed = kept.map((set) => set ?? coming.shift() ?? null).filter((set) => set !== null);
  return [...placed, ...coming];
}
