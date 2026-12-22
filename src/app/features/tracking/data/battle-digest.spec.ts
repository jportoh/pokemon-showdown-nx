import type { PokemonSet } from '@features/teambuilder/models/team';
import bo3 from '../../../../testing/battle-logs/vgc-bo3-game';
import illusion from '../../../../testing/battle-logs/illusion';
import hospitality from '../../../../testing/battle-logs/vgc-mega-hospitality';
import { digestBattle } from './battle-digest';

const set = (species: string, moves: string[], name = ''): PokemonSet => ({
  name, species, item: '', ability: '', gender: '', shiny: false, evs: {}, nature: '', moves,
});
const uses = (digest: ReturnType<typeof digestBattle>, species: string) => Object.fromEntries(digest.entered.get(species) ?? []);

describe('digestBattle', () => {
  it('reads a real game: who led, who came out and the moves used', () => {
    const sets = [
      set('Incineroar', ['Parting Shot', 'Flare Blitz', 'Throat Chop', 'Fake Out']),
      set('Espathra', ['Protect', 'Lumina Crash', 'Calm Mind', 'Baton Pass']),
      set('Rillaboom', ['Wood Hammer', 'Grassy Glide', 'High Horsepower', 'Fake Out']),
    ];
    const digest = digestBattle({ side: 'p1', picks: ['Espathra', 'Rillaboom', 'Incineroar', 'Heatran'], log: bo3 }, sets);
    expect(digest.led).toEqual(['Espathra', 'Rillaboom']);
    expect(digest.brought).toContain('Heatran');
    // Counted by hand from the log, whatever the slot.
    for (const { species, moves } of sets) {
      for (const move of moves) {
        const lines = bo3.split('\n').filter((line) => line.startsWith('|move|p1') && line.includes(`: ${species}|${move}|`) && !line.includes('[from]'));
        expect(uses(digest, species)[move] ?? 0).toBe(lines.length);
      }
    }
    expect(digest.rivals).toEqual(['Incineroar', 'Maushold', 'Sinistcha', 'Sneasler', 'Floette-Eternal', 'Delphox']);
  });

  it("tells the opponent's conditions from ours", () => {
    expect(digestBattle({ side: 'p2', picks: [], log: hospitality }, []).rivalConditions).toContain('Trick Room');
    expect(digestBattle({ side: 'p1', picks: [], log: hospitality }, []).rivalConditions).not.toContain('Trick Room');
    const log = ['|move|p2a: Pelipper|Tailwind|p2a: Pelipper', '|-sidestart|p2: Rival|move: Tailwind', '|move|p1a: Me|Rain Dance|p1a: Me', '|-weather|RainDance', '|-weather|RainDance|[upkeep]',
      '|-weather|SunnyDay|[from] ability: Drought|[of] p2b: Torkoal'].join('\n');
    expect(digestBattle({ side: 'p1', picks: [], log }, []).rivalConditions).toEqual(['Tailwind', 'Sun']);
  });

  it("counts Illusion's moves as Zoroark's once it breaks", () => {
    const line = illusion.split('\n').find((each) => each.startsWith('|replace|'))!;
    const side = line.slice('|replace|'.length, '|replace|'.length + 2) as 'p1' | 'p2';
    const digest = digestBattle({ side, picks: [], log: illusion }, [set('Zoroark', [])]);
    expect([...digest.entered.keys()]).toEqual(['Zoroark']);
  });

  it('knows a Pokémon by its nickname or its forme, and leaves out moves nobody chose', () => {
    const sets = [set('Maushold', ['Follow Me']), set('Indeedee-F', ['Solar Beam'], 'Tea')];
    const log = ['|switch|p1a: Maushold|Maushold-Four, L50|100/100', '|switch|p1b: Tea|Indeedee-F, L50, F|100/100', '|turn|1', '|move|p1a: Maushold|Follow Me|p1a: Maushold',
      '|move|p1b: Tea|Solar Beam|p2a: X|[still]', '|turn|2', '|move|p1b: Tea|Solar Beam|p2a: X|[from] lockedmove', '|move|p1a: Maushold|Struggle|p2a: X'].join('\n');
    const digest = digestBattle({ side: 'p1', picks: [], log }, sets);
    expect(uses(digest, 'Maushold')).toEqual({ 'Follow Me': 1 });
    expect(uses(digest, 'Indeedee-F')).toEqual({ 'Solar Beam': 1 });
  });
});
