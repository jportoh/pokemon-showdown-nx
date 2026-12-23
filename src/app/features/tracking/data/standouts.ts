import { FEW_BATTLES, Matchup, MoveStats, PokemonStats, RATE_BATTLES, TeamStats, Tally, fewBattles, total, winRate } from './team-stats';

/** Something of a team's statistics worth looking at: a fact, never what to do about it. */
export type Standout =
  | { kind: 'move'; pokemon: PokemonStats; move: MoveStats }
  | { kind: 'benched'; pokemon: PokemonStats }
  | { kind: 'worst' | 'best'; matchup: Matchup; isCondition: boolean };

/**
 * The least battles behind each fact: fewer would point at chance. While the team has few battles in all,
 * RATE_BATTLES are enough: the page warns that it's early.
 */
const MIN_CHANCES = 8;
const MIN_BATTLES = 10;
const MIN_MET = 5;
/** A move used in fewer of its battles than this, a Pokémon brought to fewer, is hardly used. */
const HARDLY_USED = 0.2;
const HARDLY_BROUGHT = 0.25;
/** How far from the team's own win rate a matchup has to be. */
const MATCHUP_GAP = 0.15;

/** The facts that stand out, at most one of each kind: the worst matchup, the least used move and Pokémon, the best matchup. */
export function standouts(stats: TeamStats): Standout[] {
  const found: Standout[] = [];
  const usual = winRate(stats.record);
  const early = stats.battles < FEW_BATTLES;
  const minMet = fewBattles(stats.record) ? RATE_BATTLES : MIN_MET;
  const met = [
    ...stats.conditions.map((matchup) => ({ matchup, isCondition: true })),
    ...stats.rivals.map((matchup) => ({ matchup, isCondition: false })),
  ].filter(({ matchup }) => total(matchup.record) >= minMet);
  const gap = (record: Tally): number => (winRate(record) ?? 0) - (usual ?? 0);
  // Of two as far, the one met more often (they come in that order, conditions first).
  const worst = met.reduce<(typeof met)[number] | null>((a, b) => (a && gap(a.matchup.record) <= gap(b.matchup.record) ? a : b), null);
  const best = met.reduce<(typeof met)[number] | null>((a, b) => (a && gap(a.matchup.record) >= gap(b.matchup.record) ? a : b), null);

  if (worst && gap(worst.matchup.record) <= -MATCHUP_GAP) found.push({ kind: 'worst', ...worst });

  const share = ({ battles, chances }: MoveStats): number => battles / chances;
  const [move] = stats.pokemon
    .flatMap((pokemon) => pokemon.moves.map((each) => ({ pokemon, move: each })))
    .filter(({ move: each }) => each.chances >= (early ? RATE_BATTLES : MIN_CHANCES) && share(each) <= HARDLY_USED)
    .sort((a, b) => share(a.move) - share(b.move) || b.move.chances - a.move.chances);
  if (move) found.push({ kind: 'move', ...move });

  const [benched] = stats.pokemon
    .filter((pokemon) => pokemon.battles >= (early ? RATE_BATTLES : MIN_BATTLES) && pokemon.brought / pokemon.battles <= HARDLY_BROUGHT)
    .sort((a, b) => a.brought / a.battles - b.brought / b.battles);
  if (benched) found.push({ kind: 'benched', pokemon: benched });

  if (best && gap(best.matchup.record) >= MATCHUP_GAP) found.push({ kind: 'best', ...best });
  return found;
}
