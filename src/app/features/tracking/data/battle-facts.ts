import type { SideId } from '@features/battle/models/battle';
import { parseSeriesTitle } from '@features/battle/state/battle-series';
import type { BattleEnding, BattleFacts, BattleKind } from '@features/tracking/models/tracking';
import { summarizeBattle } from '@shared/utils/battle-summary';
import { toId } from '@shared/utils/to-id';

/** What the room adds that isn't the battle: chat (nobody's words are kept), who comes and goes, timers, server HTML, our requests. */
const NOT_THE_BATTLE = new Set([
  '', 'c', 'c:', 'chat', 'j', 'J', 'join', 'l', 'L', 'leave', 'n', 'N', 'name', 'b', 'B', 'battle',
  'init', 'deinit', 'title', 'request', 'inactive', 'inactiveoff', 'html', 'uhtml', 'uhtmlchange', 'raw',
  'error', 'bigerror', 'warning', 'debug', 'popup', 'pm', 'notify', 'tempnotify', 'tempnotifyoff', 'noinit',
]);

/** Whether a line is part of the battle's log as it's kept: the battle itself, and which game of a set it is. */
export function isBattleLine(line: string): boolean {
  if (line.startsWith('|uhtml|bestof|')) return true;
  // Text without a type ("X rejected open team sheets.") is the room talking.
  if (!line.startsWith('|')) return false;
  const end = line.indexOf('|', 1);
  return !NOT_THE_BATTLE.has(end < 0 ? line.slice(1) : line.slice(1, end));
}

/** Reads a finished battle's lines for `side`, whose player is `name`; null when it hasn't ended. */
export function battleFacts(lines: readonly string[], side: SideId, name: string): BattleFacts | null {
  const { end, turn, ratings } = summarizeBattle(lines);
  if (!end) return null;
  let kind: BattleKind = 'challenge';
  let ending: BattleEnding = 'normal';
  let set: BattleFacts['set'] = null;
  for (const line of lines) {
    // `|rated|Tournament battle` (with a message) isn't the ladder's.
    if (line.startsWith('|rated|')) kind = line === '|rated|' ? 'ladder' : 'tournament';
    else if (line.startsWith('|uhtml|bestof|')) {
      const info = parseSeriesTitle(line);
      if (info) set = { room: info.roomId, game: info.game };
    } else if (line.startsWith('|-message|')) {
      if (line.endsWith(' forfeited.')) ending = 'forfeit';
      else if (line.endsWith(' lost due to inactivity.')) ending = 'timeout';
    }
  }
  const [ours, theirs] = side === 'p1' ? ratings : [ratings[1], ratings[0]];
  return {
    kind,
    ending,
    set,
    outcome: end === 'tie' ? 'tie' : toId(end.winner) === toId(name) ? 'win' : 'loss',
    started: turn > 0,
    ratings: { ours, theirs },
  };
}
