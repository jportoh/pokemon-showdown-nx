import { Service } from '@angular/core';
import type { Team } from '@features/teambuilder/models/team';

/** How many sent teams are remembered per format: a search and the challenges around it. */
const KEPT = 8;

/**
 * The teams sent to the server in each format, as they were then, with a ladder search, a challenge or
 * an accepted challenge. The last one is what a rematch from the battle's end plays again; a battle's
 * team is one of the recent ones (BattleRecorder).
 */
@Service()
export class SentTeams {
  private readonly teams = new Map<string, Team[]>();

  remember(format: string, team: Team | null): void {
    if (!team) return;
    const others = this.recent(format).filter((sent) => sent !== team);
    this.teams.set(format, [team, ...others].slice(0, KEPT));
  }

  /** The team last sent in `format` (its ID), if any. */
  get(format: string): Team | null {
    return this.recent(format)[0] ?? null;
  }

  /** The teams sent in `format`, the last one first. */
  recent(format: string): readonly Team[] {
    return this.teams.get(format) ?? [];
  }
}
