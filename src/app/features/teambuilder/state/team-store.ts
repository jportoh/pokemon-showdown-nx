import { Service, inject, signal } from '@angular/core';
import { readJson, writeJson } from '@core/persistence/device-storage';
import { toStatPoints } from '@features/teambuilder/data/game-rules';
import { TrackingStore } from '@features/tracking/state/tracking-store';
import { MAX_TEAM_SIZE, PokemonSet, Team } from '@features/teambuilder/models/team';
import { DEFAULT_TEAM_FORMAT, TEAM_FORMATS, currentFormat } from '@shared/data/formats';

/** Versioned so a future change of shape can migrate instead of misreading old data. */
const STORAGE_KEY = 'psb.teams.v1';
/** A Pokémon's changes are saved once they stop for this long. */
const SAVE_DELAY_MS = 400;

/**
 * The user's teams, kept on the device (on the console, in a file on the SD card). They're stored in
 * the reverse of the grid's order (see inGridOrder), so a new team, added at the end, shows first.
 */
@Service()
export class TeamStore {
  private readonly tracking = inject(TrackingStore);
  private readonly teamsSignal = signal<Team[]>(loadTeams());
  private readonly saveFailedSignal = signal(false);
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  readonly teams = this.teamsSignal.asReadonly();
  /** True when the last change couldn't be saved (storage unavailable or full). */
  readonly saveFailed = this.saveFailedSignal.asReadonly();

  team(id: string | null): Team | undefined {
    return id === null ? undefined : this.teamsSignal().find((team) => team.id === id);
  }

  /** Adds a team and returns its id. */
  create(name: string, format: string, sets: PokemonSet[]): string {
    const team: Team = { id: createId(), name, format, sets };
    this.update((teams) => [...teams, team]);
    return team.id;
  }

  /**
   * Sets the Pokémon in slot `index`. An index at the end of the team adds it; slots stay contiguous
   * (a team never has gaps). It's saved a moment later, so the d-pad held on Stats doesn't write the
   * SD card at every point.
   */
  setPokemon(id: string, index: number, pokemon: PokemonSet): void {
    this.update((teams) =>
      teams.map((team) => {
        if (team.id !== id || index > team.sets.length || index >= MAX_TEAM_SIZE) return team;
        const sets = [...team.sets];
        sets[index] = pokemon;
        return { ...team, sets };
      }),
      true,
    );
  }

  /** All of a team's Pokémon at once (going back to a version). */
  setSets(id: string, sets: PokemonSet[]): void {
    this.update((teams) => teams.map((team) => (team.id === id ? { ...team, sets } : team)));
  }

  /** Saves now what's waiting to be saved (on leaving the teambuilder). */
  flush(): void {
    if (this.saveTimer !== null) this.save();
  }

  removePokemon(id: string, index: number): void {
    this.update((teams) =>
      teams.map((team) => (team.id === id ? { ...team, sets: team.sets.filter((_, i) => i !== index) } : team)),
    );
  }

  /** A default name for a new team ("Untitled 3") that doesn't clash with existing ones. */
  nextUntitledName(): string {
    const names = new Set(this.teamsSignal().map((team) => team.name));
    let number = 1;
    while (names.has(`Untitled ${number}`)) number++;
    return `Untitled ${number}`;
  }

  rename(id: string, name: string): void {
    this.update((teams) => teams.map((team) => (team.id === id ? { ...team, name } : team)));
  }

  /** A team moved to another format stops being a favourite when that format already has one. */
  setFormat(id: string, format: string): void {
    this.update((teams) => {
      const taken = teams.some((team) => team.id !== id && team.format === format && team.favourite);
      return teams.map((team) => (team.id === id ? { ...team, format, favourite: team.favourite && !taken } : team));
    });
  }

  /** Makes the team its format's favourite (the one before stops being it), or no longer a favourite. */
  toggleFavourite(id: string): void {
    const chosen = this.team(id);
    if (!chosen) return;
    const favourite = !chosen.favourite;
    this.update((teams) =>
      teams.map((team) => {
        if (team.id === id) return { ...team, favourite };
        return favourite && team.format === chosen.format && team.favourite ? { ...team, favourite: false } : team;
      }),
    );
  }

  /** Puts the teams in this order (the grid's, first to last); teams it leaves out go after them. */
  reorder(gridOrder: readonly string[]): void {
    this.update((teams) => {
      const byId = new Map(teams.map((team) => [team.id, team]));
      const ordered = gridOrder.flatMap((id) => byId.get(id) ?? []);
      const rest = teams.filter((team) => !gridOrder.includes(team.id));
      // Stored back to front (see the class).
      return [...rest, ...ordered.reverse()];
    });
  }

  /** Deletes a team, and its history if it's tracked. */
  remove(id: string): void {
    this.tracking.forget(id);
    this.update((teams) => teams.filter((team) => team.id !== id));
  }

  private update(change: (teams: Team[]) => Team[], later = false): void {
    this.teamsSignal.set(change(this.teamsSignal()));
    if (!later) {
      this.save();
      return;
    }
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), SAVE_DELAY_MS);
  }

  private save(): void {
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.saveFailedSignal.set(!writeJson(STORAGE_KEY, this.teamsSignal()));
  }
}

function loadTeams(): Team[] {
  const stored = readJson<unknown>(STORAGE_KEY, []);
  if (!Array.isArray(stored)) return [];
  // Keeps only entries with the expected shape, in case storage holds something unexpected, and
  // brings teams saved before the teambuilder became Champions-only within its rules.
  return stored
    .filter(
      (team): team is Team =>
        typeof team === 'object' && team !== null && typeof team.id === 'string' && typeof team.name === 'string' && Array.isArray(team.sets),
    )
    .map((team) => {
      // Teams of a past regulation move on to the one that replaced it.
      const current = currentFormat(team.format);
      return {
        ...team,
        format: TEAM_FORMATS.some((format) => format.id === current) ? current : DEFAULT_TEAM_FORMAT,
        sets: team.sets.map(toChampionsSet),
      };
    });
}

/** Drops what Champions doesn't have (levels, IVs, Tera Types) and converts EVs to stat points. */
function toChampionsSet(set: PokemonSet): PokemonSet {
  const { name, species, item, ability, gender, shiny, happiness, nature, moves } = set;
  return { name, species, item, ability, gender, shiny, happiness, evs: toStatPoints(set.evs ?? {}), nature, moves };
}

// crypto.randomUUID isn't guaranteed on the console; uniqueness within one device is enough.
function createId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
