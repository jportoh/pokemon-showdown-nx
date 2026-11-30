import { ROLE_KEYS, pillKeys } from '@core/input/console-keys';
import { Rgba, rgba, withAlpha } from '@core/gl/gl-renderer';
import { STAGE_H, STAGE_W } from '@core/gl/gl-stage';
import { pillTarget, textSkeleton } from '@core/gl/canvas-ui';
import { PAGE_BAR_H } from '@core/gl/ui/page-bar';
import { Box, UiContext, label } from '@core/gl/ui/retro-kit';
import { menuFocus } from '@core/gl/ui/menu-kit';
import { TextStyle } from '@core/gl/gl-textures';
import { maskOf } from '@core/gl/ui/masks';
import { typePillColor } from '@shared/data/type-colors';
import { CATEGORY_ICON_H, CATEGORY_ICON_W, categoryIcon } from '@core/gl/ui/category-icons';

/** The page under the bar. */
export const TOP = PAGE_BAR_H;

/** The controls' legend at the bottom of every view of the teambuilder. */
export const LEGEND_H = 52;

/**
 * The set editor, which has the whole width: its header under the bar, the body (the Pokémon's card
 * on the left, 500 wide, or 260 while a list or the Stats need the room), and the controls' legend.
 */
export const EDIT_X = 24;
export const EDIT_RIGHT = STAGE_W - 24;
export const EDIT_BODY_Y = TOP + 66;
export const EDIT_BODY_BOTTOM = STAGE_H - LEGEND_H - 12;
/** The team's page has no tabs: its card and rows start right under the bar. */
export const TEAM_BODY_Y = TOP + 16;

/** How long the card takes to slide between the team's height and the editor's. */
const CARD_SLIDE_MS = 220;

/**
 * The top of the Pokémon's card, which is higher on the team's page than in the editor (under its
 * tabs): going from one to the other it slides from where the other had it, easing out.
 */
export class CardTop {
  private from: number | null = null;
  private since: number | null = null;

  /** The next frames start the card at `top` and slide it to where it belongs. */
  slideFrom(top: number): void {
    this.from = top;
    this.since = null;
  }

  /** It's where it belongs from now on. */
  settle(): void {
    this.from = null;
  }

  /** Where the card's top is now, on its way to `target`. */
  at(now: number, target: number): number {
    if (this.from === null) return target;
    this.since ??= now;
    const t = Math.min(1, (now - this.since) / CARD_SLIDE_MS);
    if (t >= 1) this.from = null;
    return this.from === null ? target : this.from + (target - this.from) * (1 - (1 - t) * (1 - t));
  }
}
export const HERO_W = 500;
export const HERO_COMPACT_W = 260;
/** Where what's beside the card starts, beside the full card or the compact one. */
export const BESIDE_HERO_X = EDIT_X + HERO_W + 24;
export const BESIDE_COMPACT_X = EDIT_X + HERO_COMPACT_W + 20;

export const WHITE: Rgba = [1, 1, 1, 1];
/** The nature's lowered stat's badge (its text is the palette's lowered). */
export const LOWERED_FILL: Rgba = rgba('#2f5f9e');
/** The stat bars' fill: yellow, orange once all the points are placed (a free segment is the palette's segmentFree). */
export const BAR_FILL: Rgba = rgba('#e8c547');
export const BAR_FULL: Rgba = rgba('#f0883e');

/** The Battle page's pixel triangles: 4x7 pointing left/right, 7x4 pointing up/down. */
export const LEFT = ['...x', '..xx', '.xxx', 'xxxx', '.xxx', '..xx', '...x'];
export const RIGHT = ['x...', 'xx..', 'xxx.', 'xxxx', 'xxx.', 'xx..', 'x...'];
export const UP = ['...x...', '..xxx..', '.xxxxx.', 'xxxxxxx'];
export const DOWN = ['xxxxxxx', '.xxxxx.', '..xxx..', '...x...'];

/** A pixel triangle (or any mask) at `scale`, tinted. */
export function arrow(ctx: UiContext, rows: readonly string[], x: number, y: number, scale: number, color: Rgba): void {
  ctx.renderer.image(maskOf(ctx.renderer, rows), x, y, scale, color);
}

const TYPE_COLORS = new Map<string, Rgba>();

/** A type's colour (type-colors.ts) as Rgba, or null for an unknown type. */
export function typeRgba(type: string): Rgba | null {
  let color = TYPE_COLORS.get(type);
  if (!color) {
    const hex = typePillColor(type);
    if (!hex) return null;
    color = rgba(hex);
    TYPE_COLORS.set(type, color);
  }
  return color;
}

/** Type pills in a row from `x` (72x20 and 80 apart). */
export function typePills(ctx: UiContext, types: readonly string[], x: number, y: number, width = 72, step = 80, height = 20, size = 12): void {
  types.forEach((type, i) => {
    const px = x + i * step;
    ctx.renderer.rect(px, y, width, height, { fill: typeRgba(type) ?? ctx.palette.rim, radius: height / 2 });
    label(ctx, type, px + width / 2, y + height / 2, { size }, WHITE, { align: 'center', maxWidth: width - 6 });
  });
}

/** A list's search box in the menu's style: the search key's chip, the query, and `range` at its end; A or a tap types. */
export function searchBox(ctx: UiContext, id: string, box: Box, query: string, placeholder: string, range: string, edit: () => void): void {
  const p = ctx.palette;
  const focused = ctx.focus.control({ id, ...box, accept: edit });
  ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.input, stroke: focused ? p.accentText : p.rim, border: focused ? 3 : 2, radius: 14 });
  const cy = box.y + box.h / 2;
  const left = box.x + 26 + keyPill(ctx, ROLE_KEYS.search.label, box.x + 14, cy);
  const rangeW = label(ctx, range, box.x + box.w - 16, cy, { size: 17 }, p.muted, { align: 'right' });
  label(ctx, query || placeholder, left, cy, { size: 20 }, query ? p.ink : p.muted, { maxWidth: box.x + box.w - 28 - rangeW - left, fast: !!query });
}

/** A coloured pill with white text (a type, a move's category), `height` high; returns its width. */
export function tag(ctx: UiContext, text: string, x: number, y: number, fill: Rgba, height = 30, size = 18): number {
  const width = ctx.text.measure(text, { size }) + 28;
  ctx.renderer.rect(x, y, width, height, { fill, radius: height / 2 });
  label(ctx, text, x + width / 2, y + height / 2, { size }, WHITE, { align: 'center' });
  return width;
}

/** The moves' categories, in the type colours' style: Physical red, Special blue, Status grey. */
export const CATEGORY_FILL: Readonly<Record<string, Rgba>> = {
  Physical: rgba('#9a2e12'),
  Special: rgba('#1f4e99'),
  Status: rgba('#5b5b58'),
};

/** A move's category as its icon (60x26, as tall as the type pills) centred on `cy`; a plain pill if unknown. */
export function categoryBadge(ctx: UiContext, category: string, x: number, cy: number): void {
  const icon = categoryIcon(ctx.renderer, category);
  const y = cy - CATEGORY_ICON_H / 2;
  if (icon) ctx.renderer.rect(x, y, CATEGORY_ICON_W, CATEGORY_ICON_H, { fill: WHITE, texture: icon });
  else ctx.renderer.rect(x, y, CATEGORY_ICON_W, CATEGORY_ICON_H, { fill: ctx.palette.rim, radius: 4 });
}

export interface LegendEntry {
  keys: readonly string[];
  text: string;
}

/** A card in the menu's style: a soft shadow, the panel rounded, ringed in the accent when `lit`. */
export function menuCard(ctx: UiContext, box: Box, lit = false): void {
  const p = ctx.palette;
  ctx.renderer.rect(box.x, box.y + 12, box.w, box.h, { fill: [0, 0, 0, 0.16], radius: 18, softness: 24 });
  ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.panel, stroke: lit ? p.accentText : p.rim, border: lit ? 3 : 1, radius: 18 });
}

/**
 * The legend at the bottom of the page, on the backdrop as the menu's: each control's buttons, and
 * what it does. Each entry is tappable (pillTarget): one button's pill and text, or each of two pills.
 */
export function controlsLegend(ctx: UiContext, entries: readonly LegendEntry[]): void {
  const p = ctx.palette;
  const top = STAGE_H - LEGEND_H;
  const cy = top + LEGEND_H / 2 + 1;
  let x = EDIT_X;
  entries.forEach((entry, i) => {
    const start = x;
    // One button takes its text too; two ("L R", or "◀▶" split in halves) each their own pill.
    const single = entry.keys.length === 1 && pillKeys(entry.keys[0]).length === 1;
    for (const [k, key] of entry.keys.entries()) {
      const width = keyPill(ctx, key, x, cy);
      if (!single) pillTarget(ctx, `legend-${i}-${k}`, { x: x - 3, y: cy - 14, w: width + 6, h: 28 }, key);
      x += width + 6;
    }
    x += label(ctx, entry.text, x + 2, cy, { size: 18 }, p.muted);
    if (single) pillTarget(ctx, `legend-${i}`, { x: start - 6, y: cy - 14, w: x - start + 14, h: 28 }, entry.keys[0]);
    x += 32;
  });
}

/** keyPill, tappable: a tap presses its button (pillTarget). */
export function keyPillButton(ctx: UiContext, id: string, key: string, x: number, cy: number): number {
  const width = keyPill(ctx, key, x, cy);
  pillTarget(ctx, id, { x: x - 4, y: cy - 14, w: width + 8, h: 28 }, key);
  return width;
}

/** A controller button's name in a box (A, ZL…), 28 high and centred on `cy`; returns its width. */
export function keyPill(ctx: UiContext, key: string, x: number, cy: number): number {
  const p = ctx.palette;
  const width = keyPillWidth(ctx, key);
  // R3 (the right stick pressed) is a round chip with an R.
  const stick = key === 'R3';
  ctx.renderer.rect(x, cy - 14, width, 28, { fill: p.select, stroke: p.outline, border: 1, radius: stick ? 14 : 6 });
  label(ctx, stick ? 'R' : key, x + width / 2, cy, { size: 16, bold: true }, p.ink, { align: 'center' });
  return width;
}

export interface TabSpec {
  id: string;
  text: string;
  on: boolean;
  disabled?: boolean;
  accept: () => void;
}

const TAB_W = 150;
const TAB_H = 44;

/**
 * The folder tabs under the bar, from EDIT_X: L's pill, the tabs (clicks only, the controller has
 * L/R), R's pill, over a line in the outline's colour as wide as the page; the pills only when
 * `keys`. Returns where the tabs end.
 */
export function tabStrip(ctx: UiContext, tabs: readonly TabSpec[], keys: boolean): number {
  const p = ctx.palette;
  const { renderer } = ctx;
  const y = TOP + 4;
  const line = y + TAB_H;
  const cy = y + TAB_H / 2;
  let x = EDIT_X;
  if (keys) x += keyPillButton(ctx, 'tabs-l', 'L', x, cy) + 10;
  for (const tab of tabs) {
    const box = { x, y, w: TAB_W, h: TAB_H };
    const focused = !tab.disabled && ctx.focus.control({ id: tab.id, ...box, accept: tab.accept, skip: true });
    // Round tabs as the menu's buttons: the one shown lit and ringed in the accent.
    renderer.rect(x, y + 4, TAB_W, TAB_H - 8, { fill: tab.on ? p.select : focused ? p.button : p.panel, stroke: tab.on ? p.accentText : p.rim, radius: (TAB_H - 8) / 2, border: tab.on ? 3 : 1 });
    label(ctx, tab.text, x + TAB_W / 2, cy + 1, { size: 20, bold: true }, tab.on ? p.ink : tab.disabled ? p.rim : p.muted, { align: 'center', maxWidth: TAB_W - 16 });
    x += TAB_W + 8;
  }
  if (keys) x += 2 + keyPillButton(ctx, 'tabs-r', 'R', x + 2, cy);
  return x;
}

/** How wide keyPill draws a button's name. */
export function keyPillWidth(ctx: UiContext, key: string): number {
  if (key === 'R3') return 28;
  return Math.max(34, ctx.text.measure(key, { size: 16, bold: true }) + 14);
}

/** How a card looks: the field whose list is open, or a plain one (lit while focused), or disabled. */
export function card(ctx: UiContext, box: Box, state: { active?: boolean; focused?: boolean; disabled?: boolean }, fill?: Rgba): void {
  const p = ctx.palette;
  const stroke = state.active ? p.accentText : state.disabled ? p.rim : p.outline;
  const background = fill ?? (state.active || state.focused ? p.select : state.disabled ? p.bg : p.panel);
  ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: background, stroke, radius: 8, border: 2 });
}

export function ring(ctx: UiContext, box: Box, focused: boolean): void {
  if (focused) menuFocus(ctx, box, 8);
}

/**
 * Wrapped lines, kept by text and width (descriptions are drawn every frame; wrapping measures word
 * after word): at most `maxLines`, the last one cut with an ellipsis when there's more.
 */
export class WrapCache {
  private readonly lines = new Map<string, string[]>();
  /** Texts whose wrapping waited for a frame (skeleton lines meanwhile): their lines fade in. */
  private readonly held = new Set<string>();

  get(ctx: UiContext, text: string, style: TextStyle, maxWidth: number, maxLines: number): string[] {
    const key = `${style.size}|${style.bold ? 1 : 0}|${maxWidth}|${maxLines}|${text}`;
    let lines = this.lines.get(key);
    // Wrapping measures every word: past the frame's budget for new text, it waits for the next frame.
    if (!lines && !ctx.text.withinBudget) {
      ctx.text.deferred++;
      if (this.held.size > 400) this.held.clear();
      this.held.add(key);
      return [];
    }
    if (!lines) {
      const all = ctx.text.wrap(text, style, maxWidth);
      lines = all.slice(0, maxLines);
      if (all.length > maxLines) lines[lines.length - 1] = ctx.text.fit(`${lines[lines.length - 1]} ${all.slice(maxLines).join(' ')}`, style, maxWidth);
      if (this.lines.size > 400) this.lines.clear();
      this.lines.set(key, lines);
      if (this.held.delete(key)) for (const line of lines) ctx.text.wait(line, style);
    }
    return lines;
  }

  /** The lines drawn from `top` (the first line's top), `lineHeight` apart; skeleton lines while they wait. */
  draw(ctx: UiContext, text: string, x: number, top: number, maxWidth: number, lineHeight: number, style: TextStyle, color: Rgba, maxLines: number): void {
    const lines = this.get(ctx, text, style, maxWidth, maxLines);
    if (lines.length === 0 && text) {
      skeletonLines(ctx, text, x, top, maxWidth, lineHeight, style, color, maxLines);
      return;
    }
    lines.forEach((line, i) => label(ctx, line, x, top + i * lineHeight + lineHeight / 2, style, color));
  }
}

/** Skeleton bars where `text`'s wrapped lines will be: as many as it about fills, the last one shorter. */
function skeletonLines(ctx: UiContext, text: string, x: number, top: number, maxWidth: number, lineHeight: number, style: TextStyle, color: Rgba, maxLines: number): void {
  const guess = text.length * style.size * 0.52;
  const count = Math.max(1, Math.min(maxLines, Math.ceil(guess / maxWidth)));
  for (let i = 0; i < count; i++) {
    const last = i === count - 1;
    const width = last ? Math.max(maxWidth * 0.3, Math.min(maxWidth, guess - maxWidth * i)) : maxWidth;
    textSkeleton(ctx.renderer, ctx.now, x, top + i * lineHeight + lineHeight / 2, Math.round(width), style, color);
  }
}

/** A click-only button with a controller button's pill and a label. */
export function shortcutButton(
  ctx: UiContext,
  id: string,
  box: Box,
  key: string,
  text: string,
  options: { primary?: boolean; disabled?: boolean; size?: number; accept: () => void; held?: { progress: number; color: Rgba } },
): void {
  const p = ctx.palette;
  const focused = !options.disabled && ctx.focus.control({ id, ...box, accept: options.accept, skip: true });
  const fill = options.disabled ? p.rim : options.primary ? p.accent : focused ? p.select : p.panel;
  const stroke = options.disabled ? p.rim : options.primary ? p.accentHover : focused ? p.accentText : p.rim;
  const held = options.held && options.held.progress > 0 ? options.held : null;
  // Over halfway filled, the text sits on the fill.
  const ink = options.disabled ? p.muted : options.primary || (held && held.progress > 0.5) ? WHITE : p.ink;
  // Round, as the menu's buttons.
  ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill, stroke, radius: box.h / 2, border: focused ? 3 : 1 });
  if (held) {
    const width = (box.w - 4) * Math.min(1, held.progress);
    ctx.renderer.rect(box.x + 2, box.y + 2, width, box.h - 4, { fill: held.color, radius: Math.min((box.h - 4) / 2, width / 2) });
  }
  const pillH = Math.min(24, box.h - 10);
  const pillW = Math.max(28, ctx.text.measure(key, { size: 14, bold: true }) + 12);
  ctx.renderer.rect(box.x + 9, box.y + (box.h - pillH) / 2, pillW, pillH, { fill: options.primary ? p.accentHover : p.select, radius: 6 });
  label(ctx, key, box.x + 9 + pillW / 2, box.y + box.h / 2, { size: 14, bold: true }, options.primary ? WHITE : p.ink, { align: 'center' });
  const textLeft = box.x + 7 + pillW + 4;
  label(ctx, text, textLeft + (box.x + box.w - 6 - textLeft) / 2, box.y + box.h / 2, { size: options.size ?? 16, bold: !!options.primary }, ink, {
    align: 'center',
    maxWidth: box.x + box.w - 6 - textLeft,
  });
  if (focused) menuFocus(ctx, box);
}

/** How far an entrance has come, 0 to 1 (easing out): `delay` ms after `since`, over `ms`. */
export function entrance(now: number, since: number, delay: number, ms = 340): number {
  const t = Math.max(0, Math.min(1, (now - since - delay) / ms));
  return 1 - (1 - t) * (1 - t);
}

/** Something coming in: the page's background over it, fading out as `shown` reaches 1. */
export function fadeIn(ctx: UiContext, box: Box, shown: number): void {
  if (shown < 1) ctx.renderer.rect(box.x - 4, box.y - 4, box.w + 8, box.h + 8, { fill: withAlpha(ctx.palette.bg, 1 - shown) });
}
