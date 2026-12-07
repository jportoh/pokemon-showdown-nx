import { cosmeticBase, speciesInfo } from './species';

describe('cosmeticBase', () => {
  it('gives the base species of a cosmetic forme', () => {
    expect(cosmeticBase('Vivillon-Marine')).toBe('Vivillon');
    expect(cosmeticBase('Alcremie-Ruby-Swirl')).toBe('Alcremie');
  });

  it('is null for a species or a forme that plays differently', () => {
    expect(cosmeticBase('Pikachu')).toBeNull();
    expect(cosmeticBase('Rotom-Wash')).toBeNull();
    expect(cosmeticBase('Nothing-Real')).toBeNull();
  });
});

describe('speciesInfo', () => {
  it('reads a species by name or ID', () => {
    const info = speciesInfo('Garchomp');
    expect(info?.name).toBe('Garchomp');
    expect(info?.types).toEqual(['Dragon', 'Ground']);
    expect(speciesInfo('garchomp')).toEqual(info);
  });

  it('gives a cosmetic forme its base species', () => {
    expect(speciesInfo('Vivillon-Marine')?.name).toBe('Vivillon');
  });

  it('uses the generation played: no Fairy type before Gen 6', () => {
    expect(speciesInfo('Clefable')?.types).toEqual(['Fairy']);
    expect(speciesInfo('Clefable', 3)?.types).toEqual(['Normal']);
  });

  it('is undefined for an unknown species', () => {
    expect(speciesInfo('Missingno-Fake')).toBeUndefined();
  });
});
