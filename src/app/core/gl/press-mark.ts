import { GlRenderer } from './gl-renderer';

/** A pressed control goes in quickly, then comes back out (the home menu's options press the same way). */
export const PRESS_IN_MS = 80;
const PRESS_OUT_MS = 170;
/** All the way in: how small it gets (around its centre), and how far it sinks. */
const PRESS_SCALE = 0.95;
const PRESS_SINK = 3;

/**
 * The control just pressed, by A or by a tap, the same on every screen: every CanvasFocus marks it
 * here, and whoever draws it asks how far in it is (CanvasFocus.pressAmount) and draws it pressed
 * (drawPressed). One control at a time: a new press takes over. The press doesn't hold anything
 * back: what the control does happens at once, so a control that closes its box isn't seen pressed.
 */
export class PressMark {
  private owner: object | null = null;
  private id = '';
  private at = 0;

  /** A control was pressed (`owner`: whose controls it's among, as two screens may share ids). */
  mark(owner: object, id: string): void {
    this.owner = owner;
    this.id = id;
    this.at = performance.now();
  }

  /** How far in the control `id` of `owner` is, 0 to 1: quickly in, then back out. */
  amount(owner: object, id: string): number {
    if (this.owner !== owner || this.id !== id) return 0;
    const age = performance.now() - this.at;
    if (age >= PRESS_IN_MS + PRESS_OUT_MS) {
      this.owner = null;
      return 0;
    }
    if (age < PRESS_IN_MS) return 1 - Math.pow(1 - Math.max(0, age) / PRESS_IN_MS, 2);
    return 1 - (age - PRESS_IN_MS) / PRESS_OUT_MS;
  }
}

/** The app's one press mark. */
export const pressMark = new PressMark();

/**
 * Draws a control pressed `amount` (0 to 1): a little smaller, around the centre of `box`, and
 * lower, on top of whatever view is set (a carousel's). Plain when it isn't pressed.
 */
export function drawPressed(renderer: GlRenderer, box: { x: number; y: number; w: number; h: number }, amount: number, draw: () => void): void {
  const restore = pressIn(renderer, box, amount);
  try {
    draw();
  } finally {
    restore();
  }
}

const NOTHING = (): void => undefined;

/**
 * drawPressed for drawing that doesn't fit in a callback (a long loop body): what's drawn from here
 * until the returned function is called comes out pressed.
 */
export function pressIn(renderer: GlRenderer, box: { x: number; y: number; w: number; h: number }, amount: number): () => void {
  if (amount <= 0) return NOTHING;
  const [scale, tx, ty] = renderer.currentView;
  const k = 1 - (1 - PRESS_SCALE) * amount;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  // The press's own view (k, cx(1-k), cy(1-k)+sink) inside the one already set.
  renderer.setView(scale * k, scale * cx * (1 - k) + tx, scale * (cy * (1 - k) + PRESS_SINK * amount) + ty);
  return () => renderer.setView(scale, tx, ty);
}
