import { Service, inject } from '@angular/core';
import type { PokemonSet, Team } from '@features/teambuilder/models/team';
import { BattleDigest, digestBattle } from '@features/tracking/data/battle-digest';
import { TeamStats, teamStats } from '@features/tracking/data/team-stats';
import { TrackingStore } from './tracking-store';

/** How long a frame may go on reading battles: each is a file and a log to go through. */
const FRAME_MS = 5;

/** A tracked team's statistics, or how far reading its battles has come (0 to 1). */
export type Performance = { stats: TeamStats; loaded: 1 } | { stats: null; loaded: number };

/**
 * The tracked teams' statistics. Battles are read a few per frame, so a long history never holds the
 * page, and only once: what's kept of each is small, and a finished battle never changes.
 */
@Service()
export class TeamPerformance {
  private readonly tracking = inject(TrackingStore);
  /** By room; null when its record can't be read. */
  private readonly digests = new Map<string, BattleDigest | null>();
  private last: { battles: unknown; sets: readonly PokemonSet[]; only: number | undefined; stats: TeamStats } | null = null;

  /** Called every frame it's shown. `only` counts one version's battles, with its contents. */
  of(team: Team, only?: number): Performance {
    const history = this.tracking.history(team.id);
    const battles = history?.battles.filter((battle) => battle.started) ?? [];
    const versions = history?.versions ?? [];
    const until = performance.now() + FRAME_MS;
    for (const [i, battle] of battles.entries()) {
      if (this.digests.has(battle.room)) continue;
      if (performance.now() >= until) return { stats: null, loaded: i / battles.length };
      const record = this.tracking.battle(battle.room);
      const sets = versions.find((version) => version.number === battle.version)?.sets ?? [];
      this.digests.set(battle.room, record && digestBattle(record, sets));
    }
    const sets = versions.find((version) => version.number === only)?.sets ?? team.sets;
    const last = this.last;
    if (last?.battles === history?.battles && last?.sets === sets && last?.only === only && last) return { stats: last.stats, loaded: 1 };
    const counted = battles.flatMap((entry) => {
      const digest = this.digests.get(entry.room);
      return digest ? [{ entry, digest }] : [];
    });
    const stats = teamStats(sets, versions, counted, only);
    this.last = { battles: history?.battles, sets, only, stats };
    return { stats, loaded: 1 };
  }
}
