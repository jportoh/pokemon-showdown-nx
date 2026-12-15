import { Service } from '@angular/core';
import { Rgba, rgba } from '@core/gl/gl-renderer';
import { Palette, PaletteRole } from '@core/gl/ui/gl-theme';
import { paletteHex } from '@core/gl/ui/palettes';

/**
 * The phone's colours (canvas mockup 2, "Juego móvil"): a pale lavender ground, white cards, a deep
 * purple accent and an orange-to-pink call to action. One palette, whatever the console's theme
 * setting says: the phone has its own look. Checked for WCAG AA like the console's (ink and muted on
 * bg/panel/select, white on accent and on the gradients).
 */
const PHONE_HEX: Partial<Record<PaletteRole, string>> = {
  bg: '#eef0fb',
  bar: '#ffffff',
  panel: '#ffffff',
  outline: '#cfd2ea',
  rim: '#e4e6f5',
  select: '#efeaff',
  button: '#f1f2fb',
  input: '#f1f2fb',
  ink: '#1b1640',
  muted: '#4c4770',
  accent: '#4b2fb8',
  accentHover: '#2e1a80',
  accentText: '#4b2fb8',
  danger: '#c92a2a',
  hero: '#d9d0ff',
  focus: '#d6336c',
  segmentFree: '#d9dcf2',
};

const PALETTE: Palette = (() => {
  const hexes = { ...paletteHex('light', 'zafiro'), ...PHONE_HEX } as Record<PaletteRole, string>;
  const colours = Object.fromEntries(Object.entries(hexes).map(([role, hex]) => [role, rgba(hex)])) as Record<PaletteRole, Rgba>;
  return { ...colours, appearance: 'light' as const };
})();

/** Stands in for GlTheme on the phone (mobile.config.ts), so every shared kit piece draws in its colours. */
@Service()
export class PhoneTheme {
  readonly palette = (): Palette => PALETTE;
}

/** The colours the palette's roles don't cover. */
export const VIVID = {
  headerFrom: rgba('#5a32c8'),
  headerTo: rgba('#2c6fe0'),
  ctaFrom: rgba('#e8590c'),
  ctaTo: rgba('#d6336c'),
  ctaShadow: rgba('#9c1f4a'),
  accentShadow: rgba('#2e1a80'),
  buttonShadow: rgba('#cfd2ea'),
  cardShadow: rgba('#2b1e78', 0.12),
  overlay: rgba('#080c18', 0.55),
  glass: rgba('#ffffff', 0.18),
  online: rgba('#7dff9a'),
  ballRed: rgba('#ff5a5a'),
  /** The dot of a battle being played right now. */
  liveRed: rgba('#e03131'),
  white: rgba('#ffffff'),
  softInk: rgba('#3f3a60'),
  /** Second lines on the header's gradient: white too (a paler tint fails AA on its blue end). */
  paleInk: rgba('#ffffff'),
} as const;

/** Each type's colour (white text on it passes AA) and its pale tint (for a card behind a Pokémon). */
const TYPES: Record<string, [string, string]> = {
  normal: ['#6d6d4e', '#eeeee2'],
  fire: ['#c2410c', '#ffe3d2'],
  water: ['#2563c9', '#dbe8ff'],
  electric: ['#946200', '#fff3c4'],
  grass: ['#2f7d32', '#dcf3cf'],
  ice: ['#0e7490', '#d4f3f7'],
  fighting: ['#b91c1c', '#ffd9d4'],
  poison: ['#8e3fb0', '#efdcf7'],
  ground: ['#8a5d0a', '#f5e8cc'],
  flying: ['#5b5bc9', '#e2e4ff'],
  psychic: ['#c2185b', '#ffdbe8'],
  bug: ['#58740c', '#e9f3c8'],
  rock: ['#7a671c', '#efe8cf'],
  ghost: ['#5b3f8c', '#e4dcf3'],
  dragon: ['#5b3fd6', '#e2dcff'],
  dark: ['#4a3f3a', '#e6e1de'],
  steel: ['#536473', '#e3e8ee'],
  fairy: ['#b4367a', '#ffe0f0'],
};
const TYPE_RGBA = Object.fromEntries(Object.entries(TYPES).map(([type, [strong, tint]]) => [type, [rgba(strong), rgba(tint)] as const]));

/** A type's colour; grey for an unknown one. */
export function typeColour(type: string): Rgba {
  return TYPE_RGBA[type.toLowerCase()]?.[0] ?? TYPE_RGBA['normal'][0];
}

/** A type's pale tint. */
export function typeTint(type: string): Rgba {
  return TYPE_RGBA[type.toLowerCase()]?.[1] ?? TYPE_RGBA['normal'][1];
}
