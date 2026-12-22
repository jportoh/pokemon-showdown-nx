import { Service, signal } from '@angular/core';
import { readJson, readRecord, removeJson, writeJson, writeRecord } from '@core/persistence/device-storage';
import type { PokemonSet, Team } from '@features/teambuilder/models/team';
import { findVersion } from '@features/tracking/data/team-version';
import { nearestVersion } from '@features/tracking/data/version-changes';
import type { BattleRecord, TeamVersion, TrackedTeam, TrackingSummary } from '@features/tracking/models/tracking';

/** The tracked teams' IDs. Each team's versions and battle list, and each battle, have a file of their own. */
const INDEX_KEY = 'psb.tracking.v1';
const teamKey = (teamId: string): string => `psb.tracking.team.${teamId}.v1`;
/** A second copy, written after the first: a power cut spoils one of them at most. */
const backupKey = (teamId: string): string => `${teamKey(teamId)}.bak`;
const battleKey = (room: string): string => `psb.tracking.${room}.v1`;

/**
 * The teams whose performance is followed, on the device: their versions (made by playing, not by
 * editing) and their battles. Tracking a team is for good: only deleting the team ends it, and its
 * history goes with it.
 */
@Service()
export class TrackingStore {
  private readonly teams = signal<ReadonlyMap<string, TrackedTeam>>(load());
  /** By the team's contents: it's asked for every frame, and neither they nor the history change in place. */
  private readonly summaries = new WeakMap<readonly PokemonSet[], { of: TrackedTeam; summary: TrackingSummary }>();

  isTracked(teamId: string): boolean {
    return this.teams().has(teamId);
  }

  /** The team's versions and battles; undefined when it isn't tracked. */
  history(teamId: string): TrackedTeam | undefined {
    return this.teams().get(teamId);
  }

  /** A tracked team at a glance; null when it isn't tracked. */
  summary(team: Pick<Team, 'id' | 'sets'>): TrackingSummary | null {
    const tracked = this.teams().get(team.id);
    if (!tracked) return null;
    const known = this.summaries.get(team.sets);
    if (known?.of === tracked) return known.summary;
    const { battles, versions } = tracked;
    const current = findVersion(versions, team.sets);
    const summary: TrackingSummary = {
      version: current?.number ?? nearestVersion(versions, team.sets)?.number ?? 1,
      versions: versions.length,
      battles: battles.filter((battle) => battle.started).length,
      edited: versions.length > 0 && !current,
    };
    this.summaries.set(team.sets, { of: tracked, summary });
    return summary;
  }

  /** Starts tracking a team: its battles count from now on. Returns false when it couldn't be saved. */
  track(teamId: string): boolean {
    if (this.isTracked(teamId)) return true;
    const team: TrackedTeam = { teamId, since: Date.now(), versions: [], battles: [] };
    if (!save(team) || !writeJson(INDEX_KEY, [...this.teams().keys(), teamId])) return false;
    this.set(team);
    return true;
  }

  /**
   * Adds a finished battle, played with `sets`, to its team's history: to the version with those
   * contents, or to a new one. Nothing happens if the team isn't tracked, the battle is already there,
   * or it can't be saved.
   */
  record(sets: PokemonSet[], battle: Omit<BattleRecord, 'version'>): void {
    const team = this.teams().get(battle.teamId);
    if (!team || team.battles.some(({ room }) => room === battle.room)) return;
    const known = findVersion(team.versions, sets);
    const version: TeamVersion = known ?? { number: team.versions.length + 1, at: battle.at, sets };
    const { room, format, at, kind, outcome, ending, started } = battle;
    // The battle first: the list never names one that isn't there.
    if (!writeRecord(battleKey(room), { ...battle, version: version.number } satisfies BattleRecord)) return;
    const next: TrackedTeam = {
      ...team,
      versions: known ? team.versions : [...team.versions, version],
      battles: [...team.battles, { room, version: version.number, format, at, kind, outcome, ending, started }],
    };
    save(next);
    this.set(next);
  }

  /** A battle's whole record, read from its file; null when it isn't there. */
  battle(room: string): BattleRecord | null {
    return readRecord<BattleRecord | null>(battleKey(room), null);
  }

  /** The team was deleted: its versions and battles go too. */
  forget(teamId: string): void {
    const team = this.teams().get(teamId);
    if (!team) return;
    const teams = new Map(this.teams());
    teams.delete(teamId);
    this.teams.set(teams);
    writeJson(INDEX_KEY, [...teams.keys()]);
    for (const { room } of team.battles) removeJson(battleKey(room));
    removeJson(teamKey(teamId));
    removeJson(backupKey(teamId));
  }

  private set(team: TrackedTeam): void {
    this.teams.set(new Map(this.teams()).set(team.teamId, team));
  }
}

function save(team: TrackedTeam): boolean {
  const saved = writeJson(teamKey(team.teamId), team);
  writeJson(backupKey(team.teamId), team);
  return saved;
}

function load(): Map<string, TrackedTeam> {
  const ids = readJson<unknown>(INDEX_KEY, []);
  const teams = new Map<string, TrackedTeam>();
  if (!Array.isArray(ids)) return teams;
  for (const id of ids) {
    if (typeof id !== 'string') continue;
    const team = [teamKey(id), backupKey(id)].map((key) => readJson<unknown>(key, null)).find(isTrackedTeam);
    // Both copies gone: still tracked (it can't be turned off), from scratch.
    teams.set(id, team ?? { teamId: id, since: Date.now(), versions: [], battles: [] });
  }
  return teams;
}

function isTrackedTeam(value: unknown): value is TrackedTeam {
  return typeof value === 'object' && value !== null && 'versions' in value && Array.isArray(value.versions) && 'battles' in value && Array.isArray(value.battles);
}
