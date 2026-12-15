import type { STAGE } from '@core/gl/stage-size';

/** The phone's stage is this wide in stage pixels: a phone's width in CSS pixels, so sizes read as on the web. */
export const PHONE_W = 390;
/** A window wider than tall (a desktop browser) shows a phone of this height. */
const PREVIEW_H = 844;
/** The shortest and tallest phone shapes the layouts are made for. */
const MIN_H = 640;
const MAX_H = 900;
/** The densest the canvas gets: phones have 3 device pixels per CSS pixel. */
const PHONE_MAX_SCALE = 3;

/**
 * The phone build's stage: 390 wide and as tall as the screen's shape asks (844 on a 19.5:9 phone),
 * with the room the phone's own bars take (notch, gesture bar) at the top and bottom. A desktop
 * window shows a 390x844 phone in its middle.
 */
export function phoneStage(): Partial<typeof STAGE> {
  const width = window.innerWidth || PHONE_W;
  const height = window.innerHeight || PREVIEW_H;
  if (width >= height) return { w: PHONE_W, h: PREVIEW_H, maxScale: PHONE_MAX_SCALE, insetTop: 24, insetBottom: 0, touchScroll: true };
  const toStage = PHONE_W / width;
  const insets = safeAreaInsets();
  return {
    w: PHONE_W,
    h: Math.min(MAX_H, Math.max(MIN_H, Math.round(height * toStage))),
    maxScale: PHONE_MAX_SCALE,
    touchScroll: true,
    insetTop: Math.round(insets.top * toStage),
    insetBottom: Math.round(insets.bottom * toStage),
  };
}

/** The screen's safe-area insets in CSS pixels (index.html asks for viewport-fit=cover), measured on a probe. */
function safeAreaInsets(): { top: number; bottom: number } {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const insets = { top: parseFloat(style.paddingTop) || 0, bottom: parseFloat(style.paddingBottom) || 0 };
  probe.remove();
  return insets;
}
