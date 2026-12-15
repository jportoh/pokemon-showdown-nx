/** How fast a flung list slows down: the share of its speed left after a second. */
const FRICTION = 0.04;
/** Slower than this (px/s), a fling stops. */
const STOP_SPEED = 12;

/**
 * A vertical list a finger scrolls (the phone): how far it's scrolled, kept between 0 and as far as
 * the content goes past its window. A finger drags it directly; let go while moving, it glides on
 * and slows down. The screen tells it the window and the content's height every frame (`step`).
 */
export class Scroller {
  /** How far down the content is scrolled, in stage pixels. */
  offset = 0;
  private speed = 0;
  private dragging = false;
  private max = 0;
  /** The last drag's moves, to fling at the speed the finger had. */
  private samples: { at: number; dy: number }[] = [];

  /** Each frame: the room the list has and how tall its content is; glides a flung list on. */
  step(dt: number, viewport: number, content: number): void {
    this.max = Math.max(0, content - viewport);
    if (!this.dragging && this.speed !== 0) {
      this.offset += this.speed * dt;
      this.speed *= Math.pow(FRICTION, dt);
      if (Math.abs(this.speed) < STOP_SPEED) this.speed = 0;
    }
    if (this.offset < 0 || this.offset > this.max) {
      this.offset = Math.min(this.max, Math.max(0, this.offset));
      this.speed = 0;
    }
  }

  /** A finger moved by `dy` (GlScene.drag); `ended` when it lifts, flinging the list at its speed. */
  drag(dy: number, ended: boolean): void {
    const now = performance.now();
    if (ended) {
      this.dragging = false;
      const recent = this.samples.filter((s) => now - s.at < 100);
      const span = recent.length > 1 ? (recent[recent.length - 1].at - recent[0].at) / 1000 : 0;
      this.speed = span > 0 ? -recent.reduce((sum, s) => sum + s.dy, 0) / span : 0;
      this.samples = [];
      return;
    }
    this.dragging = true;
    this.speed = 0;
    this.offset = Math.min(this.max, Math.max(0, this.offset - dy));
    this.samples.push({ at: now, dy });
    if (this.samples.length > 8) this.samples.shift();
  }

  /** Scrolls so a row from `top` to `bottom` (content coordinates) shows in a window `viewport` tall. */
  reveal(top: number, bottom: number, viewport: number): void {
    if (top < this.offset) this.offset = top;
    else if (bottom > this.offset + viewport) this.offset = bottom - viewport;
  }
}
