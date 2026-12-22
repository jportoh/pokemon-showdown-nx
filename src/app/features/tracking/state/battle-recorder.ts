import { Service, inject } from '@angular/core';
import type { BattleRequest } from '@features/battle/models/battle';
import { SentTeams } from '@features/connection/sent-teams';
import { ShowdownConnection } from '@features/connection/showdown-connection';
import type { Team } from '@features/teambuilder/models/team';
import { battleFacts, isBattleLine } from '@features/tracking/data/battle-facts';
import { setOf, teamPlayed } from '@features/tracking/data/request-team';
import { TrackingStore } from './tracking-store';

/** A battle under way that may be a tracked team's. */
interface Recording {
  lines: string[];
  /** Whose battle it is, from our first request on. */
  ours: { team: Team; side: BattleRequest['side'] } | null;
  picks: string[];
}

/**
 * Records the battles played with tracked teams as they end. A battle of ours is one whose room sends
 * us requests; which team it's played with comes from the ones we sent (SentTeams), as they were when
 * sent: editing a team between the games of a set changes nothing in the set. A battle whose end never
 * comes isn't recorded. After a drop, the server sends the battle again from its start, and so does
 * its recording.
 */
@Service()
export class BattleRecorder {
  private readonly sent = inject(SentTeams);
  private readonly tracking = inject(TrackingStore);
  private readonly rooms = new Map<string, Recording>();

  constructor() {
    inject(ShowdownConnection).frames.subscribe(({ roomId, lines }) => {
      if (roomId.startsWith('battle-')) this.onFrame(roomId, lines);
    });
  }

  private onFrame(room: string, lines: readonly string[]): void {
    if (lines.includes('|init|battle')) {
      const known = this.rooms.get(room);
      if (known) known.lines = [];
      else this.rooms.set(room, { lines: [], ours: null, picks: [] });
    }
    const recording = this.rooms.get(room);
    if (!recording) return;
    let over = false;
    for (const line of lines) {
      if (line.startsWith('|request|{')) {
        if (!this.onRequest(room, recording, line.slice('|request|'.length))) {
          this.rooms.delete(room);
          return;
        }
      } else if (line.startsWith('|deinit')) {
        this.rooms.delete(room);
        return;
      } else if (isBattleLine(line)) {
        recording.lines.push(line);
        over ||= line.startsWith('|win|') || line === '|tie';
      }
    }
    // Under way without having asked us anything: we're only watching it.
    if (!recording.ours && recording.lines.includes('|start')) this.rooms.delete(room);
    else if (over) this.finish(room, recording);
  }

  /** Our request: whose team it is (the first time) and what we brought. False when it isn't a tracked team's battle. */
  private onRequest(room: string, recording: Recording, json: string): boolean {
    let request: BattleRequest;
    try {
      request = JSON.parse(json) as BattleRequest;
    } catch {
      return true;
    }
    if (!request.side?.pokemon) return true;
    if (!recording.ours) {
      const team = teamPlayed(request.side.pokemon, this.sent.recent(roomFormat(room)));
      if (!team || !this.tracking.isTracked(team.id)) return false;
      recording.ours = { team, side: request.side };
    }
    // From the first turn on, our side is only the Pokémon picked, in the order picked.
    if (request.active && recording.picks.length === 0) {
      const { sets } = recording.ours.team;
      recording.picks = request.side.pokemon.map((pokemon) => setOf(pokemon, sets)?.species ?? pokemon.details.split(',')[0]);
    }
    return true;
  }

  private finish(room: string, { lines, ours, picks }: Recording): void {
    this.rooms.delete(room);
    if (!ours) return;
    const facts = battleFacts(lines, ours.side.id, ours.side.name);
    if (!facts) return;
    this.tracking.record(ours.team.sets, {
      ...facts,
      room,
      teamId: ours.team.id,
      format: roomFormat(room),
      at: Date.now(),
      side: ours.side.id,
      picks,
      log: lines.join('\n'),
    });
  }
}

/** "battle-gen9championsvgc2026regmd-123" → its format's ID. */
function roomFormat(room: string): string {
  return room.split('-')[1] ?? '';
}
