import type { RequestPokemon } from '@features/battle/models/battle';
import type { PokemonSet, Team } from '@features/teambuilder/models/team';
import { toId } from '@shared/utils/to-id';

type Asked = Pick<RequestPokemon, 'details' | 'moves' | 'item'>;

/** A Pokémon's moves as one text; a request adds Return's and Frustration's power to their IDs. */
function movesKey(moves: readonly string[]): string {
  return moves.map((move) => toId(move).replace(/^(return|frustration)\d+$/, '$1')).filter(Boolean).sort().join(',');
}

/** The set a request's Pokémon was sent as, by its moves (its item may be gone, and its forme another). */
export function setOf(pokemon: Asked, sets: readonly PokemonSet[]): PokemonSet | undefined {
  const species = toId(pokemon.details.split(',')[0]);
  const moves = movesKey(pokemon.moves);
  return sets.find((set) => toId(set.species) === species) ?? sets.find((set) => movesKey(set.moves) === moves);
}

/**
 * Which of the teams sent (the newest first) a battle is being played with, by the Pokémon the server
 * says are ours: a ladder search may still find a battle after another team was sent with a challenge.
 * The closest one, and the newest of the equally close; null when none is even half alike.
 */
export function teamPlayed(pokemon: readonly Asked[], sent: readonly Team[]): Team | null {
  let best: Team | null = null;
  let bestScore = pokemon.length - 1;
  for (const team of sent) {
    let score = 0;
    for (const asked of pokemon) {
      const set = setOf(asked, team.sets);
      if (!set) continue;
      if (movesKey(set.moves) === movesKey(asked.moves)) score++;
      if (toId(set.item) === toId(asked.item)) score++;
    }
    if (score > bestScore) {
      best = team;
      bestScore = score;
    }
  }
  return best;
}
