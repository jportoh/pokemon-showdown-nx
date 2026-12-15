/**
 * The stage's size, in stage pixels, and how dense the canvas may get. The console app draws a fixed
 * 1280x720 stage; the phone build (main.mobile.ts) sets its own portrait size before the app starts,
 * from the screen's shape, and never changes it after. GlStage, GlStageHost and PointerInput read it,
 * so the same canvas machinery serves both. Console scenes keep their own 1280x720 layout constants.
 */
export const STAGE = {
  w: 1280,
  h: 720,
  /** The densest the canvas gets, in canvas pixels per stage pixel (2560x1440 on the console). */
  maxScale: 2,
  /** Room the phone's own bars take at the top and bottom (notch, gesture bar), in stage pixels. */
  insetTop: 0,
  insetBottom: 0,
  /**
   * Touch scrolls (the phone): a tap counts when the finger lifts without having moved, and a finger
   * that moves drags the screen (GlScene.drag). The console taps as the finger goes down.
   */
  touchScroll: false,
};

/** Sets the stage's size before the app starts (the phone build). */
export function setStageSize(size: Partial<typeof STAGE>): void {
  Object.assign(STAGE, size);
}
