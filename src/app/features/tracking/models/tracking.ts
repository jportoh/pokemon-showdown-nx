import type { SideId } from '@features/battle/models/battle';
import type { PokemonSet } from '@features/teambuilder/models/team';

/** A ladder game, a game against someone we challenged (or who challenged us), or a tournament's. */
export type BattleKind = 'ladder' | 'challenge' | 'tournament';
export type BattleOutcome = 'win' | 'loss' | 'tie';
export type BattleEnding = 'normal' | 'forfeit' | 'timeout';

/** The exact contents a tracked team was played with. Never changes once made. */
export interface TeamVersion {
  /** 1 for the first. */
  number: number;
  /** When it was first recorded (ms since the epoch). */
  at: number;
  sets: PokemonSet[];
}

/** A battle in its team's list: what the counts need, without opening its record. */
export interface BattleEntry {
  /** The battle's room ("battle-gen9…-123"), which identifies it. */
  room: string;
  version: number;
  /** Showdown format ID. */
  format: string;
  /** When it ended (ms since the epoch). */
  at: number;
  kind: BattleKind;
  outcome: BattleOutcome;
  ending: BattleEnding;
  /** Whether it reached turn 1: a battle forfeited before it says nothing of the team, so it doesn't count. */
  started: boolean;
}

/** What a battle's log tells of it, for our side. */
export interface BattleFacts extends Pick<BattleEntry, 'kind' | 'outcome' | 'ending' | 'started'> {
  /** The players' ratings as it started; null when it has none. */
  ratings: { ours: number | null; theirs: number | null };
  /** Its place in a best-of-3 set, by the set's room. */
  set: { room: string; game: number } | null;
}

/** A battle, whole: kept in a file of its own, so every statistic can be worked out again from it. */
export interface BattleRecord extends BattleEntry, BattleFacts {
  teamId: string;
  side: SideId;
  /**
   * The species we brought, the leads first: the log never shows the ones that didn't enter. Empty if
   * the battle ended before we were told.
   */
  picks: string[];
  /** The battle's protocol lines, without chat, joins, timers or our requests. */
  log: string;
}

/** A team being tracked: its versions, oldest first, and its battles in the order they ended. */
export interface TrackedTeam {
  teamId: string;
  /** When tracking started (ms since the epoch). */
  since: number;
  versions: TeamVersion[];
  battles: BattleEntry[];
}

/** A tracked team at a glance. */
export interface TrackingSummary {
  /** The version the team is now, or the one it was edited from (1 before the first battle). */
  version: number;
  /** How many versions have been played. */
  versions: number;
  /** The battles that count (see BattleEntry.started). */
  battles: number;
  /** The team has changes no version has: playing it makes a new one. */
  edited: boolean;
}
