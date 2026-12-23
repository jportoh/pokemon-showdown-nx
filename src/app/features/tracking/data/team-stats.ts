import type { PokemonSet } from '@features/teambuilder/models/team';
import type { BattleEntry, TeamVersion } from '@features/tracking/models/tracking';
import type { BattleDigest } from './battle-digest';

/** Results; a rate is only as good as how many there are (see hasRate and fewBattles). */
export interface Tally {
  wins: number;
  losses: number;
  ties: number;
}

export interface MoveStats {
  move: string;
  /** Battles its Pokémon came out in, with this move. */
  chances: number;
  /** The ones where it was used, and how many times in all. */
  battles: number;
  uses: number;
}

export interface PokemonStats {
  species: string;
  /** Battles of the versions that have it. */
  battles: number;
  brought: number;
  led: number;
  entered: number;
  /** The results when it was brought. */
  record: Tally;
  /** In its set's order. */
  moves: MoveStats[];
}

/** The results against something the opponent had. */
export interface Matchup {
  name: string;
  record: Tally;
}

export interface TeamStats {
  /** The battles counted, of any kind. */
  battles: number;
  /** The ladder's (and tournaments'), and the challenges'. Every other record here is the first kind. */
  record: Tally;
  challenges: Tally;
  /** The latest results on the ladder, the oldest first. */
  recent: BattleEntry['outcome'][];
  /** The team's Pokémon, in its order. */
  pokemon: PokemonStats[];
  /** Against each Pokémon in the opponents' teams, and each condition they put up; the most met first. */
  rivals: Matchup[];
  conditions: Matchup[];
}

export interface CountedBattle {
  entry: Pick<BattleEntry, 'version' | 'kind' | 'outcome' | 'started'>;
  digest: BattleDigest;
}

/** How many of the latest results are shown. */
const RECENT = 10;
/** From this many battles on there's a rate; under it, just the score. */
export const RATE_BATTLES = 3;
/** Under this many battles, a rate says little (6 wins in 10 can be a team that wins 3 in 10, or 8): it comes with a warning. */
export const FEW_BATTLES = 10;

export const total = ({ wins, losses, ties }: Tally): number => wins + losses + ties;

export const hasRate = (record: Tally): boolean => total(record) >= RATE_BATTLES;

export const fewBattles = (record: Tally): boolean => total(record) < FEW_BATTLES;

/** The share of the battles won, 0 to 1; null with none played. */
export function winRate(record: Tally): number | null {
  const played = total(record);
  return played === 0 ? null : record.wins / played;
}

/**
 * A team's statistics as `sets` (its contents now, or a version's) are: each Pokémon and each move
 * counts every battle it was in, whatever else has changed since, so what stays keeps its numbers and
 * what's new starts from none. A battle's challenge counts for how the team is used, never for its
 * results. `only` leaves in the battles of one version.
 */
export function teamStats(sets: readonly PokemonSet[], versions: readonly TeamVersion[], battles: readonly CountedBattle[], only?: number): TeamStats {
  const counted = battles.filter(({ entry }) => entry.started && (only === undefined || entry.version === only));
  const ranked = counted.filter(({ entry }) => entry.kind !== 'challenge');
  const setsOf = new Map(versions.map((version) => [version.number, version.sets]));
  return {
    battles: counted.length,
    record: tally(ranked),
    challenges: tally(counted.filter(({ entry }) => entry.kind === 'challenge')),
    recent: ranked.slice(-RECENT).map(({ entry }) => entry.outcome),
    pokemon: sets.map((set) => pokemonStats(set, counted, setsOf)),
    rivals: matchups(ranked, (digest) => digest.rivals),
    conditions: matchups(ranked, (digest) => digest.rivalConditions),
  };
}

function pokemonStats(set: PokemonSet, counted: readonly CountedBattle[], setsOf: ReadonlyMap<number, PokemonSet[]>): PokemonStats {
  const { species } = set;
  const moves = set.moves.filter(Boolean).map((move): MoveStats => ({ move, chances: 0, battles: 0, uses: 0 }));
  const stats: PokemonStats = { species, battles: 0, brought: 0, led: 0, entered: 0, record: tally([]), moves };
  const won: CountedBattle[] = [];
  for (const battle of counted) {
    const then = setsOf.get(battle.entry.version)?.find((other) => other.species === species);
    if (!then) continue;
    const { digest } = battle;
    stats.battles++;
    if (digest.brought.includes(species)) {
      stats.brought++;
      if (battle.entry.kind !== 'challenge') won.push(battle);
    }
    if (digest.led.includes(species)) stats.led++;
    const used = digest.entered.get(species);
    if (!used) continue;
    stats.entered++;
    for (const move of moves) {
      if (!then.moves.includes(move.move)) continue;
      const uses = used.get(move.move) ?? 0;
      move.chances++;
      move.uses += uses;
      if (uses > 0) move.battles++;
    }
  }
  stats.record = tally(won);
  return stats;
}

function matchups(battles: readonly CountedBattle[], met: (digest: BattleDigest) => readonly string[]): Matchup[] {
  const byName = new Map<string, CountedBattle[]>();
  for (const battle of battles) {
    for (const name of met(battle.digest)) byName.set(name, [...(byName.get(name) ?? []), battle]);
  }
  return [...byName]
    .map(([name, against]) => ({ name, record: tally(against) }))
    .sort((a, b) => total(b.record) - total(a.record) || a.name.localeCompare(b.name));
}

const tally = (battles: readonly CountedBattle[]): Tally => results(battles.map(({ entry }) => entry));

/** How a list of battles went. */
export function results(battles: readonly Pick<BattleEntry, 'outcome'>[]): Tally {
  const count = (result: BattleEntry['outcome']): number => battles.filter(({ outcome }) => outcome === result).length;
  return { wins: count('win'), losses: count('loss'), ties: count('tie') };
}
