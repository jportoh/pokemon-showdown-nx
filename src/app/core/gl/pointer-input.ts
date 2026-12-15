import { STAGE } from './stage-size';

/** The events a tap or a click can arrive as: browsers send several for one press, a console engine maybe only some. */
const PRESS_EVENTS = ['touchstart', 'pointerdown', 'mousedown', 'touchend', 'pointerup', 'mouseup', 'click'] as const;
type Family = 'touch' | 'pointer' | 'mouse';
const FAMILY: Record<string, Family> = {
  touchstart: 'touch',
  touchend: 'touch',
  pointerdown: 'pointer',
  pointerup: 'pointer',
  mousedown: 'mouse',
  mouseup: 'mouse',
  click: 'mouse',
};
const DOWNS = new Set(['touchstart', 'pointerdown', 'mousedown']);
/** Another family's events this soon after the leading family's last one are copies of the same presses. */
const COPIES_MS = 800;
/** Events this close after the previous one, near its point, belong to the same moment (a burst). */
const BURST_MS = 30;
/** How near a burst's events are to its first one (farther, it's another finger). */
const SAME_PRESS_PX = 40;
/** How far a finger moves before it drags rather than taps (touchScroll), in stage pixels. */
const DRAG_PX = 8;
/** The events a moving finger or held mouse arrives as (touchScroll). */
const MOVE_EVENTS = ['touchmove', 'pointermove', 'mousemove'] as const;
const MOVE_FAMILY: Record<string, Family> = { touchmove: 'touch', pointermove: 'pointer', mousemove: 'mouse' };
/** The last raw events kept for the diagnostics (L3 + R3). */
const LOG_SIZE = 8;

interface PointLike {
  clientX?: number;
  clientY?: number;
  pageX?: number;
  pageY?: number;
  offsetX?: number;
  offsetY?: number;
}

interface PressEvent extends PointLike {
  type: string;
  pointerType?: string;
  target?: EventTarget | null;
  touches?: ArrayLike<PointLike>;
  changedTouches?: ArrayLike<PointLike>;
}

type Point = { x: number; y: number };

/**
 * The touchscreen and the mouse on the stage's canvas, turned into stage coordinates (1280x720).
 * Listens on the window, not the canvas, as a console may not aim its touch events at the canvas.
 * A console engine may tell each moment of a press as a burst (seen on the console): on lift, touchend ×3, pointerup ×2,
 * click ×2 and mouseup within 1 ms, all different objects (L3 log, test-x4). So a burst is ONE
 * moment, decided by its first event: a down presses (the tap: the control under it is focused and
 * pressed, like A), an up or click lifts the held press, and an up or click with nothing held (a
 * screen that only tells lifts) is the tap. Keeps the last raw events and the last tap's point for
 * the diagnostics.
 */
export class PointerInput {
  /** The last raw events, newest last (L3 + R3). */
  readonly log: string[] = [];
  /** Where the last tap landed, in stage coordinates (the diagnostics draw a dot there). */
  lastTap: Point | null = null;
  /** When the last tap came (performance.now): a hold-to-confirm pressed by it follows the finger (HoldAction). */
  lastTapAt = -Infinity;
  /** The family whose events count as the presses; the others' are copies while it goes on. */
  private leader: Family | null = null;
  private leaderAt = 0;
  /** Where the press went down, until it lifts. */
  private held: Point | null = null;
  /** The current burst: when its last event came, and where its first one was. */
  private burstAt = -Infinity;
  private burstPoint: Point | null = null;
  private lastLogAt = 0;
  private readonly seen = new WeakSet<object>();
  /** The last touch: the mouse moves a browser makes up after it don't move the focus. */
  private touchedAt = -Infinity;
  /** The finger's last point while it drags (touchScroll), and whether it has moved far enough to drag. */
  private dragPoint: Point | null = null;
  private dragging = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onTap: (x: number, y: number) => void,
    private readonly onHover: (x: number, y: number) => void,
    /** A finger dragging (touchScroll): how far it moved since the last call and where it is; `ended` once it lifts. */
    private readonly onDrag: (dx: number, dy: number, ended: boolean, x: number, y: number) => void = () => undefined,
  ) {}

  /** A finger is on the screen (or the mouse button down), from its press until it lifts; false where only lifts are told. */
  get pressing(): boolean {
    return this.held !== null;
  }

  /** Starts listening; returns the function that stops. */
  listen(): () => void {
    const press = (event: Event) => this.press(event as unknown as PressEvent);
    // Plain listeners: a template binding would render the app on every mouse move.
    const move = (event: Event) => {
      if (performance.now() - this.touchedAt < COPIES_MS) return;
      const point = this.point(event as unknown as PressEvent);
      if (point) this.onHover(point.x, point.y);
    };
    const drag = (event: Event) => this.drag(event as unknown as PressEvent & { buttons?: number });
    for (const type of PRESS_EVENTS) window.addEventListener(type, press, { passive: true });
    window.addEventListener('mousemove', move, { passive: true });
    if (STAGE.touchScroll) for (const type of MOVE_EVENTS) window.addEventListener(type, drag, { passive: true });
    return () => {
      for (const type of PRESS_EVENTS) window.removeEventListener(type, press);
      window.removeEventListener('mousemove', move);
      for (const type of MOVE_EVENTS) window.removeEventListener(type, drag);
    };
  }

  private press(event: PressEvent): void {
    // The same event handed over more than once.
    if (this.seen.has(event)) return;
    this.seen.add(event);
    const point = this.point(event);
    const now = performance.now();
    this.record(event, point, now);
    const family = FAMILY[event.type];
    if (family === 'touch' || (event.pointerType && event.pointerType !== 'mouse')) this.touchedAt = now;
    // One press arrives in several families (pointer, touch, the mouse events a browser makes up
    // after a touch, maybe late): the first one leads, and the others are copies while it goes on.
    if (this.leader && family !== this.leader && now - this.leaderAt < COPIES_MS) return;
    this.leader = family;
    this.leaderAt = now;
    const sameBurst =
      now - this.burstAt < BURST_MS && (!point || !this.burstPoint || distance(point, this.burstPoint) < SAME_PRESS_PX);
    this.burstAt = now;
    if (sameBurst) return;
    this.burstPoint = point;
    if (STAGE.touchScroll) {
      this.pressOnLift(event, point, now);
      return;
    }
    let tap: boolean;
    if (DOWNS.has(event.type)) {
      tap = true;
      this.held = point;
    } else {
      tap = !this.held;
      this.held = null;
    }
    if (!tap || !point) return;
    this.lastTap = point;
    this.lastTapAt = now;
    this.onTap(point.x, point.y);
  }

  /**
   * A press where touch scrolls (touchScroll): the finger going down only marks where; lifting it
   * taps there, unless it moved far enough to drag (then the drag ends instead).
   */
  private pressOnLift(event: PressEvent, point: Point | null, now: number): void {
    if (DOWNS.has(event.type)) {
      this.held = point;
      this.dragPoint = point;
      this.dragging = false;
      return;
    }
    const down = this.held;
    const dragged = this.dragging;
    this.held = null;
    this.dragPoint = null;
    this.dragging = false;
    if (dragged) {
      this.onDrag(0, 0, true, point?.x ?? 0, point?.y ?? 0);
      return;
    }
    // Nothing held: a screen that only tells lifts; the lift's own point is the tap.
    const tap = down ?? point;
    if (!tap) return;
    this.lastTap = tap;
    this.lastTapAt = now;
    this.onTap(tap.x, tap.y);
  }

  /** A finger (or the held mouse) moving (touchScroll): past DRAG_PX it drags, from then on by every move. */
  private drag(event: PressEvent & { buttons?: number }): void {
    const from = this.dragPoint;
    if (!from || !this.held) return;
    // Only the leading family's moves: the others are copies of the same finger.
    if (this.leader && MOVE_FAMILY[event.type] !== this.leader) return;
    if (event.type === 'mousemove' && !(event.buttons ?? 0)) return;
    const point = this.point(event, true);
    if (!point) return;
    if (!this.dragging && distance(point, this.held) < DRAG_PX) return;
    this.dragging = true;
    this.dragPoint = point;
    this.onDrag(point.x - from.x, point.y - from.y, false, point.x, point.y);
  }

  /** The event's point in stage coordinates, or null when it has none or falls outside the stage (`anywhere`: kept, for a drag that leaves it). */
  private point(event: PressEvent, anywhere = false): Point | null {
    const source = event.changedTouches?.[0] ?? event.touches?.[0] ?? event;
    const rect = this.canvas.getBoundingClientRect?.();
    const width = rect?.width || STAGE.w;
    const height = rect?.height || STAGE.h;
    let x: number;
    let y: number;
    if (isNumber(source.clientX) && isNumber(source.clientY)) {
      x = source.clientX - (rect?.left ?? 0);
      y = source.clientY - (rect?.top ?? 0);
    } else if (isNumber(source.pageX) && isNumber(source.pageY)) {
      x = source.pageX - (rect?.left ?? 0) - (window.scrollX || 0);
      y = source.pageY - (rect?.top ?? 0) - (window.scrollY || 0);
    } else if (isNumber(source.offsetX) && isNumber(source.offsetY)) {
      x = source.offsetX;
      y = source.offsetY;
    } else {
      return null;
    }
    x = (x * STAGE.w) / width;
    y = (y * STAGE.h) / height;
    if (!anywhere && (x < 0 || y < 0 || x >= STAGE.w || y >= STAGE.h)) return null;
    return { x, y };
  }

  private record(event: PressEvent, point: Point | null, now: number): void {
    const source = event.changedTouches?.[0] ?? event.touches?.[0] ?? event;
    const target = (event.target as Element | null)?.nodeName?.toLowerCase() ?? '?';
    const pair = (a?: number, b?: number) => (isNumber(a) && isNumber(b) ? `${Math.round(a)},${Math.round(b)}` : '-');
    const touches = event.touches ? ` t${event.touches.length}` : '';
    const at = point ? `→ ${Math.round(point.x)},${Math.round(point.y)}` : '→ none';
    // The page point only matters when the client point is missing (the HUD's lines are narrow).
    const page = isNumber(source.clientX) ? '' : ` p${pair(source.pageX, source.pageY)}`;
    // How long after the previous event it came: copies of one press come within a few ms.
    const after = Math.min(9999, Math.round(now - this.lastLogAt));
    this.lastLogAt = now;
    this.log.push(`+${after} ${event.type} ${target}${touches} c${pair(source.clientX, source.clientY)}${page} o${pair(source.offsetX, source.offsetY)} ${at}`);
    if (this.log.length > LOG_SIZE) this.log.shift();
  }
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
