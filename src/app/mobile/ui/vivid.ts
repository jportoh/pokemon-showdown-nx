import { Rgba, withAlpha } from '@core/gl/gl-renderer';
import { STAGE } from '@core/gl/stage-size';
import { categoryIcon } from '@core/gl/ui/category-icons';
import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { VIVID, typeColour } from './phone-theme';

/**
 * The phone's look (canvas mockup 2, "Juego móvil"): the gradient header, raised buttons that sit on
 * their own shadow, white cards on a soft shadow, pill chips and type pills.
 */

/** How far a raised button stands on its shadow. */
const RAISE = 5;

/**
 * A top-level screen's header: a purple-to-blue band with rounded lower corners, a Poké Ball, the
 * title in white and, at the right, a frosted pill (with a green dot when `live`: the people online).
 * Returns its bottom.
 */
export function gradientHeader(ctx: UiContext, title: string, pill?: string, live = true): number {
  const { renderer } = ctx;
  const top = STAGE.insetTop + 14;
  const bottom = gradientBand(ctx, top + 64);
  const cy = top + 30;
  pokeBall(ctx, 30, cy, 13, VIVID.ballRed, ctx.palette.ink);
  label(ctx, title, 54, cy, { size: 28, bold: true }, VIVID.white, { maxWidth: 170 });
  if (pill) {
    const style = { size: 13, bold: true };
    const width = Math.min(170, ctx.text.measure(pill, style)) + (live ? 36 : 24);
    const box = { x: STAGE.w - 16 - width, y: cy - 15, w: width, h: 30 };
    renderer.rect(box.x, box.y, box.w, box.h, { fill: VIVID.glass, radius: 15 });
    if (live) renderer.circle(box.x + 14, cy, 4, VIVID.online);
    label(ctx, pill, box.x + (live ? 24 : 12), cy, style, VIVID.white, { maxWidth: 170 });
  }
  return bottom;
}

/** The header's band, from the screen's top to `bottom`, with rounded lower corners. Returns `bottom`. */
export function gradientBand(ctx: UiContext, bottom: number): number {
  // Its top corners sit above the screen: only the lower ones show rounded.
  ctx.renderer.rect(0, -28, STAGE.w, bottom + 28, { fill: VIVID.headerFrom, fillEnd: VIVID.headerTo, radius: 26 });
  return bottom;
}

/** A Poké Ball: `top` over white, the band and the button in the ring's colour. */
export function pokeBall(ctx: UiContext, cx: number, cy: number, r: number, top: Rgba, ring: Rgba): void {
  const { renderer } = ctx;
  renderer.circle(cx, cy, r, ring);
  renderer.circle(cx, cy, r - 2.5, VIVID.white);
  renderer.clip({ x: cx - r, y: cy - r, w: r * 2, h: r });
  renderer.circle(cx, cy, r - 2.5, top);
  renderer.clip(null);
  renderer.rect(cx - r, cy - 1.25, r * 2, 2.5, { fill: ring });
  renderer.circle(cx, cy, r * 0.36, ring);
  renderer.circle(cx, cy, r * 0.36 - 2.5, VIVID.white);
}

/** A white card on a soft purple shadow. */
export function card(ctx: UiContext, box: Box, radius = 22): void {
  const { renderer } = ctx;
  renderer.rect(box.x, box.y + 6, box.w, box.h, { fill: VIVID.cardShadow, radius, softness: 18 });
  renderer.rect(box.x, box.y, box.w, box.h, { fill: ctx.palette.panel, radius });
}

export interface RaisedStyle {
  fill: Rgba;
  /** The fill at the right edge, for a gradient. */
  fillEnd?: Rgba;
  shadow: Rgba;
  ink: Rgba;
  size: number;
  radius?: number;
  /** An outline round the face: a white button on a white panel would show only its shadow. */
  edge?: Rgba;
}

/**
 * A button standing on its shadow, as the mockup draws them; pressing it sinks it. A disabled one
 * lies flat, grey, and does nothing.
 */
export function raised(ctx: UiContext, id: string, box: Box, text: string, style: RaisedStyle, enabled: boolean, accept: () => void, hit: Box = box): void {
  const p = ctx.palette;
  const { renderer } = ctx;
  const radius = style.radius ?? 16;
  const focused = ctx.focus.control({ id, ...hit, accept: () => enabled && accept() });
  const face = { ...box, h: box.h - RAISE };
  if (enabled) renderer.rect(box.x, box.y + RAISE, box.w, face.h, { fill: style.shadow, radius });
  pressed(ctx, id, face, () => {
    const y = enabled ? face.y : face.y + RAISE;
    renderer.rect(face.x, y, face.w, face.h, {
      fill: enabled ? style.fill : p.button,
      fillEnd: enabled ? style.fillEnd : undefined,
      stroke: focused ? p.focus : enabled ? style.edge : undefined,
      border: focused ? 3 : enabled && style.edge ? 1.5 : 0,
      radius,
    });
    label(ctx, text, face.x + face.w / 2, y + face.h / 2, { size: style.size, bold: true }, enabled ? style.ink : withAlpha(p.muted, 0.8), {
      align: 'center',
      maxWidth: face.w - 20,
    });
  });
}

/** The main call to action: orange to pink. */
export function ctaStyle(size = 22): RaisedStyle {
  return { fill: VIVID.ctaFrom, fillEnd: VIVID.ctaTo, shadow: VIVID.ctaShadow, ink: VIVID.white, size, radius: 20 };
}

/** A secondary button: white on a lilac shadow. */
export function plainStyle(ctx: UiContext, size = 15): RaisedStyle {
  return { fill: ctx.palette.panel, shadow: VIVID.buttonShadow, ink: ctx.palette.ink, size, radius: 16, edge: VIVID.buttonShadow };
}

/** A pill chip: purple when chosen, white otherwise, both raised. `box.h` includes its shadow; `hit` is the part a tap counts on. */
export function chip(ctx: UiContext, id: string, box: Box, text: string, on: boolean, enabled: boolean, accept: () => void, hit: Box = box): void {
  const p = ctx.palette;
  const style: RaisedStyle = on
    ? { fill: p.accent, shadow: VIVID.accentShadow, ink: VIVID.white, size: 14, radius: (box.h - RAISE) / 2 }
    : { fill: p.panel, shadow: VIVID.buttonShadow, ink: p.ink, size: 14, radius: (box.h - RAISE) / 2, edge: VIVID.buttonShadow };
  raised(ctx, id, box, text, style, enabled || on, accept, hit);
}

/** A type's pill (white capitals on its colour), its text `size` px. Returns its width. */
export function typePill(ctx: UiContext, type: string, x: number, cy: number, size = 9): number {
  const style = { size, bold: true };
  const text = type.toUpperCase();
  const width = typePillWidth(ctx, type, size);
  const h = Math.round(size * 1.6);
  ctx.renderer.rect(x, cy - h / 2, width, h, { fill: typeColour(type), radius: h / 2 });
  label(ctx, text, x + width / 2, cy, style, VIVID.white, { align: 'center' }); // fits: the pill is as wide as its type
  return width;
}

/** How wide a type pill is. */
export function typePillWidth(ctx: UiContext, type: string, size = 9): number {
  return ctx.text.measure(type.toUpperCase(), { size, bold: true }) + Math.round(size * 1.4);
}

/** How big a move category's icon is drawn beside a size-11 type pill (the 60x26 icon, scaled). */
const CATEGORY_W = 41;
const CATEGORY_H = 18;

/** A move's type pill and its category's icon (Physical, Special, Status) after it, centred on `cy`. Returns their width. */
export function moveKind(ctx: UiContext, type: string, category: string, x: number, cy: number): number {
  const pillW = typePill(ctx, type, x, cy, 11);
  const icon = categoryIcon(ctx.renderer, category);
  if (icon) ctx.renderer.rect(x + pillW + 6, cy - CATEGORY_H / 2, CATEGORY_W, CATEGORY_H, { fill: VIVID.white, texture: icon });
  return pillW + 6 + CATEGORY_W;
}

/** A small section heading in spaced capitals. */
export function sectionLabel(ctx: UiContext, text: string, x: number, cy: number, maxWidth: number): void {
  label(ctx, text.toUpperCase(), x, cy, { size: 12, bold: true }, ctx.palette.muted, { maxWidth });
}

/** The extra height a raised control needs under its face. */
export const RAISED_DEPTH = RAISE;
