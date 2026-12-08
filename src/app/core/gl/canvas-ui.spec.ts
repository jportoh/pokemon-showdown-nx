import { defaultMinSize, shrinkToFit } from './canvas-ui';
import type { TextStyle } from './gl-textures';

/** Every character 0.5 of the size wide. */
const text = { measure: (value: string, style: TextStyle) => value.length * style.size * 0.5 };

describe('text that fits its box (#125)', () => {
  it('keeps a text that fits as it is', () => {
    const style = { size: 20 };
    expect(shrinkToFit(text, 'Pikachu', style, 200, 14)).toBe(style);
  });

  it('shrinks a long text until it fits', () => {
    // 20 characters: 200 px at 20, 160 at 16.
    expect(shrinkToFit(text, 'x'.repeat(20), { size: 20, bold: true }, 170, 12)).toEqual({ size: 16, bold: true });
  });

  it('never under its smallest size (the ellipsis cuts the rest)', () => {
    expect(shrinkToFit(text, 'x'.repeat(40), { size: 20 }, 100, 16).size).toBe(16);
  });

  it('shrinks to 80% of the size by default, never under 12', () => {
    expect(defaultMinSize(20)).toBe(16);
    expect(defaultMinSize(14)).toBe(12);
    expect(defaultMinSize(11)).toBe(11);
  });
});
