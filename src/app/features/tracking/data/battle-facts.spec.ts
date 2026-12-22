import bo3 from '../../../../testing/battle-logs/vgc-bo3-game';
import vgc from '../../../../testing/battle-logs/vgc-mega-hospitality';
import { battleFacts, isBattleLine } from './battle-facts';

const lines = (log: string) => log.split('\n');

describe('battleFacts', () => {
  it('reads a ladder game of a set that ended in a forfeit, from each side', () => {
    const log = [
      '|uhtml|bestof|<h2><strong>Game 2</strong> of <a href="/game-bestof3-gen9championsvgc2026regmdbo3-77">a best-of-3</a></h2>',
      ...lines(bo3),
    ];
    const won = battleFacts(log, 'p1', 'Player1');
    expect(won).toMatchObject({ kind: 'ladder', outcome: 'win', ending: 'forfeit', started: true });
    expect(won?.set).toEqual({ room: 'game-bestof3-gen9championsvgc2026regmdbo3-77', game: 2 });
    expect(battleFacts(log, 'p2', 'Player2')?.outcome).toBe('loss');
  });

  it('reads a game played to its end', () => {
    expect(battleFacts(lines(vgc), 'p2', 'player 2')).toMatchObject({ outcome: 'win', ending: 'normal', set: null });
  });

  it('takes an unrated battle for a challenge, and gives our rating first', () => {
    const log = ['|player|p1|Rival|1|1400', '|player|p2|Me|1|1500', '|start', '|turn|1', '|-message|Rival lost due to inactivity.', '|win|Me'];
    expect(battleFacts(log, 'p2', 'Me')).toEqual({
      kind: 'challenge', outcome: 'win', ending: 'timeout', started: true, set: null, ratings: { ours: 1500, theirs: 1400 },
    });
    expect(battleFacts(['|rated|Tournament battle', '|tie'], 'p1', 'Me')).toMatchObject({ kind: 'tournament', outcome: 'tie' });
  });

  it('says a battle forfeited at team preview never started, and nothing of one still going', () => {
    expect(battleFacts(['|teampreview|4', '|-message|Rival forfeited.', '|win|Me'], 'p1', 'Me')?.started).toBe(false);
    expect(battleFacts(['|start', '|turn|1'], 'p1', 'Me')).toBeNull();
  });
});

describe('isBattleLine', () => {
  it('keeps the battle and leaves out the room around it', () => {
    for (const line of [...lines(bo3), '|', '|t:|1766400000']) expect(isBattleLine(line)).toBe(line !== '|');
    for (const line of ['|c|☆Rival|gg', '|j|☆Someone', '|inactive|Time left: 45 sec', '|raw|<b>x</b>', 'Rival rejected open team sheets.', '|request|{}'])
      expect(isBattleLine(line)).toBe(false);
  });
});
