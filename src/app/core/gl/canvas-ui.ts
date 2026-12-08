import { isDevMode } from '@angular/core';
import { PressKey, pillKeys } from '@core/input/console-keys';
import { CanvasAction } from '@core/input/keyboard-navigation';
import { GlRenderer, Rgba, rgba, withAlpha } from './gl-renderer';
import { TEXT_PAD, TextStyle, TextTextures } from './gl-textures';
import type { GlyphAtlas } from './glyph-atlas';
import { PRESS_IN_MS, pressMark } from './press-mark';

export type Align = 'left' | 'center' | 'right';

/** How the kit fits a text in its width (#125): the text, where it goes, and how small it may get. */
export interface TextOptions {
  align?: Align;
  /** The room it has: a longer text gets smaller (down to `minSize`), then cut with an ellipsis. */
  maxWidth?: number;
  /** The smallest size it may shrink to before it's cut (default: 80% of its size, never under 12; its own size: never shrinks). */
  minSize?: number;
  fast?: boolean;
}

/** The smallest a text of `size` shrinks to by default before it's cut. */
export function defaultMinSize(size: number): number {
  return Math.min(size, Math.max(12, Math.round(size * 0.8)));
}

/**
 * Text on a canvas: drawn with its middle at `cy`, from `x` (or centred on it, or ending at it). Past
 * `maxWidth` it shrinks (to `minSize`) and then is cut with an ellipsis: the kit's one rule for text
 * that may not fit (#125; scripts/check-text-fit.mjs makes sure every text that can grow has one).
 * Returns how wide it came out. `fast` draws it from the glyph atlas (text that changes every frame
 * or so: no new texture per string), when it covers the text.
 */
export function drawText(
  renderer: GlRenderer,
  text: TextTextures,
  value: string,
  x: number,
  cy: number,
  style: TextStyle,
  color: Rgba,
  options: TextOptions = {},
): number {
  if (!value) return 0;
  // Smaller first, when it doesn't fit (measuring waits for a frame with budget, like fitting does).
  if (options.maxWidth !== undefined && (text.withinBudget || text.measured(value, style))) style = shrinkToFit(text, value, style, options.maxWidth, options.minSize ?? defaultMinSize(style.size));
  const align = options.align ?? 'left';
  const glyphs = text.glyphs;
  // Text that changes all the time, or new in a list being scrolled: glyph by glyph from the atlas, no
  // texture of its own (new glyphs while the frame's budget lasts).
  const scrolled = !options.fast && text.scrolling && !text.made(value, style);
  if ((options.fast || scrolled) && glyphs?.covers(value)) {
    // Shown in full already: no fade-in when its texture comes.
    if (scrolled) text.arrived(value, style);
    if (text.withinBudget || glyphs.has(value, style)) return drawGlyphs(glyphs, value, x, cy, style, color, align, options.maxWidth);
    text.deferred++;
    return held(renderer, text, value, x, cy, style, color, align, options.maxWidth);
  }
  // Fitting a new text measures it: that waits for a frame with budget left too.
  const fitLater = options.maxWidth !== undefined && !text.withinBudget && !text.measured(value, style);
  const shown = fitLater ? '' : options.maxWidth !== undefined ? text.fit(value, style, options.maxWidth) : value;
  const texture = shown ? text.get(shown, style, true) : null;
  if (fitLater) text.deferred++;
  if (!texture) {
    // The frame's budget for new text is spent: from glyphs already made meanwhile, its own texture in a frame or two.
    if (glyphs?.covers(value) && glyphs.has(value, style)) {
      // Shown in full already: no fade-in when its texture comes.
      text.arrived(value, style);
      return drawGlyphs(glyphs, value, x, cy, style, color, align, options.maxWidth);
    }
    return held(renderer, text, value, x, cy, style, color, align, options.maxWidth);
  }
  const width = texture.width - TEXT_PAD * 2;
  const left = align === 'left' ? x : align === 'center' ? x - width / 2 : x - width;
  // A text a skeleton stood in for fades in over it.
  const shownAlpha = text.reveal(value, style);
  // The skeleton is gone by half the fade, so it never strikes through the text.
  if (shownAlpha < 0.5) textSkeleton(renderer, text.now, left, cy, width, style, color, 1 - shownAlpha * 2);
  renderer.image(texture, left - TEXT_PAD, cy - texture.height / 2, 1, shownAlpha < 1 ? withAlpha(color, shownAlpha) : color);
  return width;
}

/**
 * `style` made smaller (2 px a step, not under `minSize`) until `value` fits `maxWidth`. In a dev build,
 * a text that still doesn't fit, so it's cut, is logged once: a box too small for what it shows.
 */
export function shrinkToFit(text: Pick<TextTextures, 'measure'>, value: string, style: TextStyle, maxWidth: number, minSize: number): TextStyle {
  if (text.measure(value, style) <= maxWidth) return style;
  let size = style.size;
  while (size > minSize && text.measure(value, { ...style, size }) > maxWidth) size = Math.max(minSize, size - 2);
  const fitted = size === style.size ? style : { ...style, size };
  if (isDevMode() && text.measure(value, fitted) > maxWidth) reportCut(value, fitted.size, text.measure(value, fitted), maxWidth);
  return fitted;
}

const reported = new Set<string>();

/** Dev builds: a text cut with an ellipsis, once each, so a too-small box shows up in the console. */
function reportCut(value: string, size: number, width: number, maxWidth: number): void {
  const key = `${value}|${maxWidth}`;
  if (reported.has(key) || reported.size > 500) return;
  reported.add(key);
  console.warn(`[text-fit] cut at ${size}px: "${value}" needs ${Math.round(width)}px, has ${Math.round(maxWidth)}px`);
}

/** A text held back for the frame's budget: its skeleton meanwhile, and it fades in when it comes. */
function held(renderer: GlRenderer, text: TextTextures, value: string, x: number, cy: number, style: TextStyle, color: Rgba, align: Align, maxWidth?: number): number {
  text.wait(value, style);
  const width = skeletonWidth(text, value, style, maxWidth);
  textSkeleton(renderer, text.now, align === 'left' ? x : align === 'center' ? x - width / 2 : x - width, cy, width, style, color);
  return 0;
}

/** About how wide `value` comes out: its width when measured already, else guessed from its length (no measuring: the budget is spent). */
export function skeletonWidth(text: TextTextures, value: string, style: TextStyle, maxWidth = Infinity): number {
  const guess = text.measured(value, style) ? text.measure(value, style) : value.length * style.size * 0.52;
  return Math.round(Math.max(style.size * 0.8, Math.min(maxWidth, guess)));
}

/**
 * A loading placeholder where a text will be: a soft, gently pulsing bar of the text's colour, from
 * `left`, as tall as its lowercase letters. Stands in for texts and lines still being made (drawText,
 * wrapped lines) and fades out under them as they fade in.
 */
export function textSkeleton(renderer: GlRenderer, now: number, left: number, cy: number, width: number, style: TextStyle, color: Rgba, opacity = 1): void {
  const height = Math.max(4, Math.round(style.size * 0.62));
  const pulse = 0.17 + 0.07 * Math.sin(now / 260);
  renderer.rect(left, cy - height / 2, width, height, { fill: withAlpha(color, pulse * opacity), radius: height / 2 });
}

function drawGlyphs(glyphs: GlyphAtlas, value: string, x: number, cy: number, style: TextStyle, color: Rgba, align: Align, maxWidth?: number): number {
  const shown = maxWidth !== undefined ? glyphs.fit(value, style, maxWidth) : value;
  const width = glyphs.measure(shown, style);
  const left = align === 'left' ? x : align === 'center' ? x - width / 2 : x - width;
  return glyphs.draw(shown, left, cy, style, color);
}

/** A control a canvas screen draws: where it is and what A does on it. */
export interface UiControl {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  accept?: () => void;
  /** Pressed with a click only: the d-pad never lands on it. */
  skip?: boolean;
  /**
   * A click presses it without taking the focus (a legend's pill: "B" or "◀▶" then work on what has
   * the focus, as on the controller); the mouse over it doesn't take it either.
   */
  keepFocus?: boolean;
  /**
   * The d-pad while it has the focus, before moving away: true when it used it (an option picker's
   * left/right change its value; a list's row past the shown ones pages the list).
   */
  move?: (direction: 'up' | 'down' | 'left' | 'right') => boolean;
}

/** The yellow focus ring of the whole app (3px #facc15 inside the control). */
export const FOCUS_RING: Rgba = rgba('#facc15');

/**
 * Focus for a screen drawn on a canvas, which has no DOM to focus: every frame, the screen declares
 * its controls as it draws them (`control`), and the controller moves between the last frame's ones
 * by where they are (`move`). A presses the focused one. A
 * control that goes away hands focus to the nearest one left, where it was.
 */
export class CanvasFocus {
  focused: string | null = null;
  /** A click (or a tap) is pressing a control right now: some do less for a first click than A does (it focuses them first). */
  clicking = false;
  private building: UiControl[] = [];
  private controls: UiControl[] = [];
  private lastBox: UiControl | null = null;
  /** A press waiting to act until its control is down (pressFirst). */
  private pending: { control: UiControl; at: number; clicking: boolean } | null = null;

  /**
   * `pressFirst`: a press (A or a tap) acts once its control is down (PRESS_IN_MS), not at once, so
   * it's seen pressed even when what it does replaces it (the Teambuilder, where nearly every press
   * opens the next page). Meanwhile nothing else can be pressed or moved to.
   */
  constructor(private readonly options: { pressFirst?: boolean } = {}) {}

  /** Before drawing a frame. */
  begin(): void {
    this.building = [];
    this.runPending();
  }

  /**
   * A press waiting to act (pressFirst): it acts once its control is down, if the control is still
   * there, as it was when pressed (what it knew then: a tap on a control that wasn't focused yet).
   */
  private runPending(): void {
    const pending = this.pending;
    if (!pending || performance.now() - pending.at < PRESS_IN_MS) return;
    this.pending = null;
    if (this.controls.some((c) => c.id === pending.control.id)) this.run(pending.control, pending.clicking);
  }

  private run(control: UiControl, clicking: boolean): void {
    this.clicking = clicking;
    try {
      control.accept?.();
    } finally {
      this.clicking = false;
    }
  }

  /** Presses a control: marks it pressed, and acts now or (pressFirst) once it's down. */
  private press(control: UiControl, clicking: boolean): void {
    pressMark.mark(this, control.id);
    if (this.options.pressFirst) this.pending = { control, at: performance.now(), clicking };
    else this.run(control, clicking);
  }

  /**
   * A modal view is being drawn over what's been declared so far this frame: those controls can't be
   * reached until it's gone (its own, declared next, are the only ones).
   */
  trap(): void {
    this.building = [];
  }

  /** Declares a control drawn this frame; true when it has the focus. */
  control(control: UiControl): boolean {
    this.building.push(control);
    return control.id === this.focused;
  }

  /** After drawing a frame: the focus follows its control, or recovers when the control has gone. */
  end(): void {
    this.controls = this.building;
    const current = this.controls.find((c) => c.id === this.focused);
    if (current) {
      this.lastBox = current;
      return;
    }
    // The nearest the d-pad can reach (a click-only control, as the bar's Back, only when there's no other).
    const reachable = this.controls.filter((c) => !c.skip);
    const candidates = reachable.length > 0 ? reachable : this.controls;
    if (this.focused !== null && this.lastBox && candidates.length > 0) {
      this.focused = nearest(candidates, centre(this.lastBox)).id;
    }
  }

  focus(id: string | null): void {
    this.focused = id;
  }

  has(id: string): boolean {
    return this.controls.some((c) => c.id === id);
  }

  /** The d-pad: the nearest control that way; false when there's none (or nothing to move from). */
  move(direction: 'up' | 'down' | 'left' | 'right', among?: (control: UiControl) => boolean): boolean {
    if (this.pending) return true;
    const candidates = this.controls.filter((c) => !c.skip && (!among || among(c)));
    const current = this.controls.find((c) => c.id === this.focused);
    if (current?.move?.(direction)) return true;
    if (!current) {
      if (candidates.length === 0) return false;
      this.focused = candidates[0].id;
      return true;
    }
    let best: UiControl | null = null;
    let bestScore = Infinity;
    for (const candidate of candidates) {
      if (candidate.id === current.id) continue;
      const score = directionalScore(current, candidate, direction);
      if (score < bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
    if (!best) return false;
    this.focused = best.id;
    return true;
  }

  /** A: presses the focused control. */
  accept(): boolean {
    if (this.pending) return true;
    const control = this.controls.find((c) => c.id === this.focused);
    if (!control?.accept) return false;
    this.press(control, false);
    return true;
  }

  /** A click or tap: focuses and presses the control under it; whether it pressed one (it then sounds like A). */
  click(x: number, y: number): boolean {
    if (this.pending) return true;
    const control = this.controlAt(x, y);
    if (!control) return false;
    if (!control.keepFocus) this.focused = control.id;
    if (!control.accept) return false;
    this.press(control, true);
    return true;
  }

  /** How far in the control `id` is being pressed, 0 to 1 (just pressed, by A or a tap): to draw it so (drawPressed). */
  pressAmount(id: string): number {
    return pressMark.amount(this, id);
  }

  /** The control drawn last (on top) under a point. */
  private controlAt(x: number, y: number): UiControl | undefined {
    for (let i = this.controls.length - 1; i >= 0; i--) {
      const c = this.controls[i];
      if (x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) return c;
    }
    return undefined;
  }

  /** The mouse over a control (web): it takes the focus. */
  hover(x: number, y: number): void {
    const control = this.controlAt(x, y);
    if (control && !control.keepFocus) this.focused = control.id;
  }
}

/** The least height a tap target gets (a legend's pill is drawn smaller): what a finger hits reliably. */
export const TAP_MIN_H = 44;

/**
 * A legend's pill (its box: the pill, and its text too when it has one key), tappable: a tap presses
 * the button it names as the controller would, on whatever has the focus ("B" goes back, "L" turns
 * the filter, "◀▶" splits into left and right halves). Click only, it never takes the focus. Nothing
 * for what a tap can't stand for (the d-pad, a held button).
 */
export function pillTarget(ctx: { focus: CanvasFocus; press: (key: PressKey) => boolean }, id: string, box: { x: number; y: number; w: number; h: number }, label: string): void {
  const keys = pillKeys(label);
  if (keys.length === 0) return;
  const h = Math.max(box.h, TAP_MIN_H);
  const y = box.y + box.h / 2 - h / 2;
  const w = box.w / keys.length;
  keys.forEach((key, i) => {
    ctx.focus.control({ id: keys.length > 1 ? `${id}-${i}` : id, x: box.x + i * w, y, w, h, skip: true, keepFocus: true, accept: () => void ctx.press(key) });
  });
}

/** Whether an action is a direction. */
export function isDirection(action: CanvasAction): action is 'up' | 'down' | 'left' | 'right' {
  return action === 'up' || action === 'down' || action === 'left' || action === 'right';
}

function centre(box: UiControl): { x: number; y: number } {
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
}

function nearest(controls: readonly UiControl[], point: { x: number; y: number }): UiControl {
  let best = controls[0];
  let bestDistance = Infinity;
  for (const control of controls) {
    const c = centre(control);
    const distance = Math.hypot(c.x - point.x, c.y - point.y);
    if (distance < bestDistance) {
      best = control;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * How good a move from `from` to `to` is that way (lower is better; Infinity when it isn't that way):
 * the gap along the direction, plus three times the distance across it (none while they overlap), so
 * a control in line wins over a nearer one off to the side; one that isn't in line and lies more
 * than about 70° off the direction doesn't count.
 */
function directionalScore(from: UiControl, to: UiControl, direction: 'up' | 'down' | 'left' | 'right'): number {
  const a = centre(from);
  const b = centre(to);
  const horizontal = direction === 'left' || direction === 'right';
  const ahead = direction === 'right' ? b.x - a.x : direction === 'left' ? a.x - b.x : direction === 'down' ? b.y - a.y : a.y - b.y;
  if (ahead <= 1) return Infinity;
  const gap = horizontal
    ? Math.max(0, direction === 'right' ? to.x - (from.x + from.w) : from.x - (to.x + to.w))
    : Math.max(0, direction === 'down' ? to.y - (from.y + from.h) : from.y - (to.y + to.h));
  const across = horizontal
    ? Math.max(0, Math.max(from.y, to.y) - Math.min(from.y + from.h, to.y + to.h))
    : Math.max(0, Math.max(from.x, to.x) - Math.min(from.x + from.w, to.x + to.w));
  const offCentre = horizontal ? Math.abs(b.y - a.y) : Math.abs(b.x - a.x);
  // Far off to the side and not in line: not that way (down from the bottom row of the team tiles
  // shouldn't land on the command panel across the screen).
  if (across > 0 && offCentre > ahead * 3) return Infinity;
  return gap + across * 3 + offCentre * 0.1;
}

/**
 * The usual handling of the controller in a canvas scene: the d-pad moves the focus (or goes to the
 * focused control, see UiControl.move), A presses. B and the jumps are the scene's: null hands them back.
 */
export function focusInput(focus: CanvasFocus, action: CanvasAction): boolean | null {
  if (isDirection(action)) {
    focus.move(action);
    return true;
  }
  if (action === 'accept') return focus.accept();
  return null;
}
