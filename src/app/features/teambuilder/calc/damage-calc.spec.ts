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

  describe('Reg M-D items the library\'s Champions mechanics left out (bug L127)', () => {
    const charizard = set('Charizard', ['Air Slash', 'Flare Blitz'], { nature: 'Modest', evs: { spa: 32, atk: 32 } });
    const incineroar = set('Incineroar', ['Knock Off'], { evs: { hp: 2 } });

    it('Assault Vest takes a third off special hits', () => {
      const plain = moveOf(charizard, incineroar, 'Air Slash');
      const vest = moveOf(charizard, { ...incineroar, item: 'Assault Vest' }, 'Air Slash');
      expect([plain.min, plain.max]).toEqual([69, 82]);
      expect([vest.min, vest.max]).toEqual([46, 55]);
      expect(vest.detail().desc).toContain('Assault Vest Incineroar');
    });

    it('Assault Vest leaves physical hits alone', () => {
      const plain = moveOf(charizard, incineroar, 'Flare Blitz');
      const vest = moveOf(charizard, { ...incineroar, item: 'Assault Vest' }, 'Flare Blitz');
      expect([vest.min, vest.max]).toEqual([plain.min, plain.max]);
    });

    it('Choice Specs and Choice Band raise their own category by half', () => {
      const plainSpecial = moveOf(charizard, incineroar, 'Air Slash');
      const plainPhysical = moveOf(charizard, incineroar, 'Flare Blitz');
      const specs = { ...charizard, item: 'Choice Specs' };
      const band = { ...charizard, item: 'Choice Band' };
      expect(moveOf(specs, incineroar, 'Air Slash').max).toBeGreaterThan(plainSpecial.max * 1.4);
      expect(moveOf(specs, incineroar, 'Flare Blitz').max).toBe(plainPhysical.max);
      expect(moveOf(band, incineroar, 'Flare Blitz').max).toBeGreaterThan(plainPhysical.max * 1.4);
      expect(moveOf(band, incineroar, 'Air Slash').max).toBe(plainSpecial.max);
    });
  });

  describe("a Sitrus Berry counts in the KO chance (bug L102: 3HKO when three hits can't KO)", () => {
    // Draco Meteor 33.2–40.1%: three hits can KO without a berry, never with a quarter of the HP back.
    const salamence = set('Salamence', ['Draco Meteor', 'Knock Off']);
    const incineroar = common('Incineroar', 'Balanced Bulk Sitrus');

    it('needs a hit more than the damage alone says, and says why', () => {
      const draco = moveOf(salamence, incineroar, 'Draco Meteor');
      const without = moveOf(salamence, { ...incineroar, item: '' }, 'Draco Meteor');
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
        moveOf(strong, { ...incineroar, item: '' }, 'Draco Meteor').chance,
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

  describe("Reg M-D's attacking abilities count (bug L120: the library's Champions mechanics lacked them)", () => {
    const incineroar = set('Incineroar', []);

    it("Transistor powers Regieleki's Electric moves by 1.3", () => {
      const withIt = moveOf(set('Regieleki', ['Thunderbolt'], { ability: 'Transistor' }), incineroar, 'Thunderbolt');
      const without = moveOf(set('Regieleki', ['Thunderbolt'], { ability: 'Levitate' }), incineroar, 'Thunderbolt');
      expect(withIt.max / without.max).toBeCloseTo(1.3, 1);
      expect(withIt.detail().desc).toContain('Transistor');
    });

    it("Dragon's Maw powers Regidrago's Dragon moves by 1.5", () => {
      const withIt = moveOf(set('Regidrago', ['Dragon Energy'], { ability: "Dragon's Maw" }), incineroar, 'Dragon Energy');
      const without = moveOf(set('Regidrago', ['Dragon Energy'], { ability: 'Levitate' }), incineroar, 'Dragon Energy');
      expect(withIt.max / without.max).toBeCloseTo(1.5, 1);
      expect(withIt.detail().desc).toContain("Dragon's Maw");
    });
  });

  describe('variable moves can be set (L121)', () => {
    const incineroar = set('Incineroar', []);
    const on = (variants: Record<string, number>) => field(VGC, (f) => (f.variants = variants));

    it('a multi-hit move counts the hits chosen, three by default', () => {
      const breloom = set('Breloom', ['Bullet Seed'], { ability: 'Technician' });
      const three = moveOf(breloom, incineroar, 'Bullet Seed');
      const five = moveOf(breloom, incineroar, 'Bullet Seed', on({ bulletseed: 3 }));
      expect(three.variant).toEqual({ label: '3 hits', index: 1, count: 4 });
      expect(five.variant?.label).toBe('5 hits');
      expect(five.max / three.max).toBeCloseTo(5 / 3, 1);
    });

    it('Skill Link starts on five hits', () => {
      const cloyster = set('Cloyster', ['Icicle Spear'], { ability: 'Skill Link' });
      expect(moveOf(cloyster, incineroar, 'Icicle Spear').variant?.label).toBe('5 hits');
    });

    it('Stomping Tantrum doubles, Last Respects grows with the fainted', () => {
      const garchomp = set('Garchomp', ['Stomping Tantrum']);
      const once = moveOf(garchomp, incineroar, 'Stomping Tantrum');
      const twice = moveOf(garchomp, incineroar, 'Stomping Tantrum', on({ stompingtantrum: 1 }));
      expect(twice.max / once.max).toBeCloseTo(2, 1);
      expect(twice.detail().notes[0]).toContain('150 BP');
      const houndstone = set('Houndstone', ['Last Respects']);
      const none = moveOf(houndstone, incineroar, 'Last Respects');
      const three = moveOf(houndstone, incineroar, 'Last Respects', on({ lastrespects: 3 }));
      expect(three.variant?.label).toBe('×4');
      expect(three.max / none.max).toBeCloseTo(4, 0);
    });

    it('Beat Up hits once per party member, four by default', () => {
      const beat = moveOf(set('Kingambit', ['Beat Up']), incineroar, 'Beat Up');
      expect(beat.variant?.label).toBe('4 hits');
      expect(beat.max).toBeGreaterThan(0);
    });

    it('other moves have no variants', () => {
      expect(moveOf(set('Garchomp', ['Earthquake']), incineroar, 'Earthquake').variant).toBeNull();
    });
  });

  describe('formes can be chosen (L122)', () => {
    it('lists a Mega species’ base forme and its Megas', () => {
      expect(calc.formes(set('Charizard', [])).map((f) => f.label)).toEqual(['Base', 'Mega X', 'Mega Y']);
      expect(calc.formes(set('Incineroar', []))).toEqual([]);
    });

    it('battles in the forme chosen, whatever it holds', () => {
      const zard = set('Charizard', ['Heat Wave'], { item: 'Charizardite X' });
      const sun = calc.calculate(zard, set('Incineroar', []), 'yours', field(VGC, (f) => (f.yours.forme = 'Charizard-Mega-Y')));
      expect(sun.weather?.source).toContain('Drought');
      expect(calc.battleSpecies(zard, 'attacker', 'Charizard')).toBe('Charizard');
      expect(calc.battleSpecies(zard, 'attacker', 'Garchomp-Mega')).toBe('Charizard-Mega-X');
    });

    it('Aegislash and Palafin switch between their formes', () => {
      const aegislash = set('Aegislash', []);
      expect(calc.formes(aegislash).map((f) => f.label)).toEqual(['Shield', 'Blade']);
      expect(calc.battleSpecies(aegislash, 'target', 'Aegislash-Blade')).toBe('Aegislash-Blade');
      expect(calc.defaultForme(set('Palafin', []), 'attacker')?.name).toBe('Palafin-Hero');
      expect(calc.defaultForme(set('Palafin', []), null)?.name).toBe('Palafin');
    });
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
