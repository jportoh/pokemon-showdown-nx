// The screen for an app opened in applet mode (from the Album): the console gives applets too little
// memory for the GL driver, so the screen has no WebGL2 (docs/native.md) and neither the gate nor the
// app can draw. Instead of a black screen, a 2D one (the screen still gives a 2D context) says how to
// open it in application mode, in the player's theme, and A (or B, +, or a tap) closes the app.

import { fillBold } from '../../src/app/core/gl/faux-bold';
import { paletteHex } from '../../src/app/core/gl/ui/palettes';
import { BUTTON_A, BUTTON_B, FAMILY, FAUX_BOLD, fit, roundRect, savedTheme } from './gate-screen';

const W = 1280;
const H = 720;
const BOX = { x: 160, y: 150, w: 960, h: 420 };
const BUTTON = { w: 250, h: 52 };
/** The controller's + (navigator.getGamepads()' standard order on the console). */
const BUTTON_PLUS = 9;
const TAP_EVENTS = ['touchend', 'pointerup', 'mouseup', 'click'] as const;

interface Screen2d {
  getContext(id: '2d'): CanvasRenderingContext2D | null;
}

export const APPLET_TEXT = {
  status: 'Open it in application mode',
  detail: [
    'Opened from the Album, the console gives the app too little memory to draw.',
    'Hold R while you open any game: the Homebrew Menu opens with all of it.',
    'Open Pokémon Showdown from there.',
    'Its icon on the HOME menu, if you installed it, always opens it that way.',
  ],
  close: 'Close',
};

/**
 * Draws the screen and resolves once the player closes it (false when the screen gives no 2D context
 * either: nothing could be shown). `footer`: the versions, as the gate shows them.
 */
export function showAppletScreen(footer: string): Promise<boolean> {
  let c: CanvasRenderingContext2D | null = null;
  try {
    c = (globalThis.screen as unknown as Screen2d).getContext('2d');
  } catch {
    c = null;
  }
  if (!c) return Promise.resolve(false);
  paint(c, footer);
  return new Promise((resolve) => {
    // A button held from before (R, to open the Homebrew Menu, or A) must be let go first.
    let held = new Set(pressed());
    const done = () => {
      for (const type of TAP_EVENTS) window.removeEventListener(type, done);
      resolve(true);
    };
    for (const type of TAP_EVENTS) window.addEventListener(type, done, { passive: true });
    const poll = () => {
      const now = pressed();
      held = new Set([...held].filter((button) => now.includes(button)));
      if (now.some((button) => !held.has(button))) done();
      else requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  });
}

function pressed(): number[] {
  try {
    const pad = navigator.getGamepads().find((candidate): candidate is Gamepad => candidate !== null);
    return pad ? [BUTTON_A, BUTTON_B, BUTTON_PLUS].filter((index) => pad.buttons[index]?.pressed) : [];
  } catch {
    return [];
  }
}

function paint(c: CanvasRenderingContext2D, footer: string): void {
  const { appearance, theme } = savedTheme();
  const p = paletteHex(appearance, theme);
  const say = (text: string, x: number, y: number, size: number, colour: string, bold = false, maxWidth?: number) => {
    c.font = `${bold && !FAUX_BOLD ? 'bold ' : ''}${size}px ${FAMILY}`;
    c.fillStyle = colour;
    const fitted = maxWidth ? fit(c, text, maxWidth) : text;
    if (bold && FAUX_BOLD) fillBold(c, fitted, x, y, size, 1);
    else c.fillText(fitted, x, y);
  };
  c.fillStyle = p.bg;
  c.fillRect(0, 0, W, H);
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  say('POKÉMON SHOWDOWN!', W / 2, 90, 40, p.logo, true);

  // The retro box (as the gate's): the outline around a rim, the panel inside.
  const { x, y, w, h } = BOX;
  c.fillStyle = 'rgba(0, 0, 0, 0.16)';
  roundRect(c, x, y + 6, w, h, 14);
  c.fillStyle = p.outline;
  roundRect(c, x, y, w, h, 14);
  c.fillStyle = p.panel;
  roundRect(c, x + 3, y + 3, w - 6, h - 6, 11);
  c.strokeStyle = p.rim;
  c.lineWidth = 3;
  roundRect(c, x + 4.5, y + 4.5, w - 9, h - 9, 10, true);
  say(APPLET_TEXT.status, W / 2, y + 60, 28, p.ink, true, w - 60);
  APPLET_TEXT.detail.forEach((line, i) => say(line, W / 2, y + 122 + i * 38, 20, p.ink, false, w - 60));

  // A's button, in the accent, with its controller pill.
  const bx = (W - BUTTON.w) / 2;
  const by = y + h - 40 - BUTTON.h;
  c.fillStyle = p.accent;
  roundRect(c, bx, by, BUTTON.w, BUTTON.h, 6);
  c.strokeStyle = p.bar;
  c.lineWidth = 2;
  roundRect(c, bx + 1, by + 1, BUTTON.w - 2, BUTTON.h - 2, 5, true);
  const pillW = 36;
  const cy = by + BUTTON.h / 2;
  c.fillStyle = p.select;
  roundRect(c, bx + 10, cy - 12, pillW, 24, 3);
  say('A', bx + 10 + pillW / 2, cy, 14, p.ink, true);
  say(APPLET_TEXT.close, bx + 10 + pillW + (BUTTON.w - 20 - pillW) / 2, cy, 18, '#ffffff', true);

  say(footer, W / 2, H - 16, 14, p.muted);
}
