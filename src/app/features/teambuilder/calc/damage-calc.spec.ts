import { TestBed } from '@angular/core/testing';
import CALC_SETS from '@core/dex/calc-sets.json';
import { PokemonSet, StatSpread } from '@features/teambuilder/models/team';
import { freshField } from './calc-state';
import { CalcField, DamageCalc, MoveCalc } from './damage-calc';

const VGC = 'gen9championsvgc2026regmd';
const BSS = 'gen9championsbssregmd';

function set(species: string, moves: string[], more: Partial<PokemonSet> = {}): PokemonSet {
  return {
    name: '',
    species,
    item: '',
    ability: '',
    gender: '',
    shiny: false,
    evs: {},
    nature: 'Serious',
    moves,
    ...more,
  };
}

/** A common set from the Calcs tab's data, by species and title. */
function common(species: string, title: string): PokemonSet {
  const found = (
    CALC_SETS.sets as {
      species: string;
      name: string;
      nature: string;
      item: string;
      ability: string;
      evs: StatSpread;
      moves: string[];
    }[]
  ).find((s) => s.species === species && s.name === title);
  if (!found) throw new Error(`No common set ${species} / ${title}`);
  return set(found.species, found.moves, {
    item: found.item,
    ability: found.ability,
    evs: found.evs,
    nature: found.nature,
  });
}

function field(format = VGC, change: (field: CalcField) => void = () => {}): CalcField {
  const fresh = freshField(format);
  change(fresh);
  return fresh;
}

describe('DamageCalc', () => {
  let calc: DamageCalc;
  const moveOf = (
    attacker: PokemonSet,
    target: PokemonSet,
    name: string,
    on = field(),
  ): MoveCalc => {
    const move = calc.calculate(attacker, target, 'yours', on).moves.find((m) => m.move === name);
    if (!move) throw new Error(`${name} not calculated`);
    return move;
  };

  beforeEach(() => {
    calc = TestBed.inject(DamageCalc);
  });

  describe("a Sitrus Berry counts in the KO chance (bug L102: 3HKO when three hits can't KO)", () => {
    // Draco Meteor 33.2–40.1%: three hits can KO without a berry, never with a quarter of the HP back.
    const salamence = set('Salamence', ['Draco Meteor', 'Knock Off']);
    const incineroar = common('Incineroar', 'Balanced Bulk Sitrus');

    it('needs a hit more than the damage alone says, and says why', () => {
      const draco = moveOf(salamence, incineroar, 'Draco Meteor');
      const without = moveOf(salamence, { ...incineroar, item: 'Assault Vest' }, 'Draco Meteor');
      expect(draco.maxPercent * 3).toBeLessThan(125);
      expect(without).toMatchObject({ hits: 3, koText: '99.9% chance to 3HKO' });
      expect(draco).toMatchObject({
        kind: 'damage',
        hits: 4,
        chance: 1,
        koText: 'guaranteed 4HKO after Sitrus Berry recovery',
      });
    });

    it('can turn a likely KO into a coin flip', () => {
      const strong = set('Salamence', ['Draco Meteor'], { nature: 'Modest', evs: { spa: 32 } });
      expect(
        moveOf(strong, { ...incineroar, item: 'Assault Vest' }, 'Draco Meteor').chance,
      ).toBeCloseTo(0.465, 3);
      expect(moveOf(strong, incineroar, 'Draco Meteor').chance).toBeCloseTo(0.137, 3);
    });

    it("doesn't count it against Knock Off, which takes it away first", () => {
      expect(moveOf(salamence, incineroar, 'Knock Off').koText).not.toContain('Sitrus');
    });

    it("doesn't count it once the target is at half HP or less (it was eaten on the way)", () => {
      const low = moveOf(
        salamence,
        incineroar,
        'Draco Meteor',
        field(VGC, (f) => (f.rival.hp = 40)),
      );
      expect(low.koText).not.toContain('Sitrus');
    });
  });

  it('counts Leftovers (the library does it itself)', () => {
    const attacker = set('Garchomp', ['Earthquake'], { nature: 'Adamant', evs: { atk: 32 } });
    const target = set('Snorlax', [], {
      item: 'Leftovers',
      ability: 'Thick Fat',
      evs: { hp: 32, def: 32 },
      nature: 'Impish',
    });
    expect(moveOf(attacker, target, 'Earthquake', field(BSS))).toMatchObject({
      hits: 3,
      koText: '13% chance to 3HKO after Leftovers recovery',
    });
  });

  describe('Reg M-D newcomers work (bug L118: the Calcs tab drew nothing)', () => {
    it.each([
      ['Zangoose', 'Speedy Toxic Boost Offense'],
      ['Latios', 'Max Speed Offense Mega'],
      ['Heatran', 'Max SpAtk Shuca'],
    ])('%s (%s): every move is worked out', (species, title) => {
      const outcome = calc.calculate(
        common(species, title),
        common('Incineroar', 'Balanced Bulk Sitrus'),
        'yours',
        field(),
      );
      for (const move of outcome.moves) expect(['damage', 'status', 'immune']).toContain(move.kind);
      expect(outcome.attackerHp).toBeGreaterThan(0);
    });
  });

  it('battles as the Mega its stone makes, with the Mega’s ability', () => {
    expect(calc.battleSpecies(set('Latios', [], { item: 'Latiosite' }), 'attacker')).toBe(
      'Latios-Mega',
    );
    expect(calc.battleSpecies(set('Latios', [], { item: 'Choice Specs' }), 'attacker')).toBe(
      'Latios',
    );
  });

  it('attacks as Aegislash-Blade and takes hits as Aegislash-Shield', () => {
    expect(calc.battleSpecies(set('Aegislash', []), 'attacker')).toBe('Aegislash-Blade');
    expect(calc.battleSpecies(set('Aegislash', []), 'target')).toBe('Aegislash-Shield');
  });

  it('tells immune, status and unknown moves apart instead of failing', () => {
    const attacker = set('Garchomp', ['Earthquake', 'Swords Dance', 'Not A Move']);
    const outcome = calc.calculate(attacker, set('Corviknight', []), 'yours', field());
    expect(outcome.moves.map((m) => m.kind)).toEqual(['immune', 'status', 'unknown']);
  });

  it('puts the slower setter’s weather on the field with Auto (it comes out last)', () => {
    const pelipper = set('Pelipper', ['Hurricane'], { ability: 'Drizzle' });
    const torkoal = set('Torkoal', [], { ability: 'Drought' });
    const outcome = calc.calculate(pelipper, torkoal, 'yours', field());
    expect(outcome.weather?.value).toBe('Sun');
    expect(outcome.weather?.source).toContain('Drought');
    expect(
      calc.calculate(
        pelipper,
        torkoal,
        'yours',
        field(VGC, (f) => (f.weather = 'none')),
      ).weather,
    ).toBeNull();
  });

  it('notes a spread move in Doubles and the target’s Intimidate', () => {
    const garchomp = set('Garchomp', ['Earthquake'], {
      nature: 'Jolly',
      evs: { atk: 32, spe: 32 },
    });
    const doubles = moveOf(garchomp, common('Incineroar', 'Balanced Bulk Sitrus'), 'Earthquake');
    expect(doubles.spread).toBe(true);
    expect(doubles.detail().notes).toEqual(
      expect.arrayContaining([
        'Spread move: ×0.75 in Doubles',
        expect.stringMatching(/^After Intimidate/),
      ]),
    );
    expect(
      moveOf(garchomp, common('Incineroar', 'Balanced Bulk Sitrus'), 'Earthquake', field(BSS))
        .spread,
    ).toBe(false);
  });

  it('every common set calcs against a bulky target without failing', () => {
    const target = common('Incineroar', 'Balanced Bulk Sitrus');
    const failures: string[] = [];
    for (const s of CALC_SETS.sets as { species: string; name: string }[]) {
      const outcome = calc.calculate(common(s.species, s.name), target, 'yours', field());
      const unknown = outcome.moves.filter((m) => m.kind === 'unknown').map((m) => m.move);
      if (unknown.length) failures.push(`${s.species} (${s.name}): ${unknown.join(', ')}`);
    }
    expect(failures).toEqual([]);
  });

  it('every common set takes a hit without failing', () => {
    const attacker = set('Garchomp', ['Earthquake', 'Dragon Claw'], {
      nature: 'Jolly',
      evs: { atk: 32, spe: 32 },
    });
    for (const s of CALC_SETS.sets as { species: string; name: string }[]) {
      const outcome = calc.calculate(attacker, common(s.species, s.name), 'yours', field());
      expect(outcome.targetHp, `${s.species} (${s.name})`).toBeGreaterThan(0);
    }
  });
});
