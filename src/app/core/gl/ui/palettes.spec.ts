import { Appearance, PaletteRole, THEME_HEX, ThemeId, paletteHex } from './palettes';

// Every theme keeps WCAG AA contrast (4.5:1 for text): the pairs THEME_HEX's comment promises.

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const AA = 4.5;

const PAIRS: readonly [PaletteRole | 'white', PaletteRole][] = [
  ...(['ink', 'muted'] as const).flatMap((text) =>
    (['bg', 'panel', 'select', 'bar'] as const).map(
      (fill) => [text, fill] as [PaletteRole, PaletteRole],
    ),
  ),
  ['white', 'accent'],
  ...(['accentText', 'danger', 'teal'] as const).flatMap((text) =>
    (['bg', 'panel', 'bar'] as const).map((fill) => [text, fill] as [PaletteRole, PaletteRole]),
  ),
];

const CASES = (Object.keys(THEME_HEX) as Appearance[]).flatMap((appearance) =>
  (Object.keys(THEME_HEX[appearance]) as ThemeId[]).flatMap((theme) =>
    PAIRS.map(([text, fill]) => ({ appearance, theme, text, fill })),
  ),
);

describe('theme palettes', () => {
  it.each(CASES)(
    '$appearance $theme: $text on $fill is AA',
    ({ appearance, theme, text, fill }) => {
      const palette = paletteHex(appearance, theme);
      const ink = text === 'white' ? '#ffffff' : palette[text];
      expect(contrast(ink, palette[fill])).toBeGreaterThanOrEqual(AA);
    },
  );

  it('falls back to Zafiro for an unknown theme', () => {
    expect(paletteHex('dark', 'nope' as ThemeId).bg).toBe(THEME_HEX.dark.zafiro.bg);
  });

  it('resolves the dark contrast ink to the theme bar', () => {
    expect(paletteHex('dark', 'noche').contrast).toBe(THEME_HEX.dark.noche.bar);
    expect(paletteHex('light', 'noche').contrast).toBe('#ffffff');
  });
});
