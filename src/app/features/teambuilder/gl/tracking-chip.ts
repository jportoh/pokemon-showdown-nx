import { Rgba } from '@core/gl/gl-renderer';
import { UiContext, label } from '@core/gl/ui/retro-kit';
import type { TrackingSummary } from '@features/tracking/models/tracking';
import { WHITE, arrow } from './tb-draw';

/** Tracking's mark: a line going up on its axes, 11x9. */
const CHART = ['x.......xxx', 'x........xx', 'x..x....x.x', 'x.x.x..x...', 'xx...xx....', 'x..........', 'x..........', 'x..........', 'xxxxxxxxxxx'];
const CHART_SCALE = 1.5;
/** From the chip's left edge to its text: the mark and the room round it. */
const CHIP_TEXT_X = 36;
const CHIP_END = 14;

/** "24 battles", "1 battle", "no battles yet". */
export function battleCount(battles: number): string {
  return battles === 0 ? 'no battles yet' : `${battles} battle${battles === 1 ? '' : 's'}`;
}

/** The mark on its own, centred on `cy`. */
export function trackingChart(ctx: UiContext, x: number, cy: number, scale: number, color: Rgba): void {
  arrow(ctx, CHART, x, Math.round(cy - (CHART.length * scale) / 2), scale, color);
}

/** "v3 · 24 battles": a tracked team's mark, from `x` and at most `maxWidth` wide; returns its width. */
export function trackingChip(ctx: UiContext, tracked: TrackingSummary, x: number, cy: number, maxWidth: number, size = 14, note = ''): number {
  const text = `v${tracked.version}${note} · ${battleCount(tracked.battles)}`;
  const style = { size, bold: true };
  const width = Math.min(maxWidth, trackingChipWidth(ctx, tracked, size, note));
  const height = size + 12;
  ctx.renderer.rect(x, cy - height / 2, width, height, { fill: ctx.palette.accent, radius: height / 2 });
  trackingChart(ctx, x + 12, cy, CHART_SCALE, WHITE);
  label(ctx, text, x + CHIP_TEXT_X, cy, style, WHITE, { maxWidth: width - CHIP_TEXT_X - CHIP_END });
  return width;
}

export function trackingChipWidth(ctx: UiContext, tracked: TrackingSummary, size: number, note = ''): number {
  return Math.ceil(ctx.text.measure(`v${tracked.version}${note} · ${battleCount(tracked.battles)}`, { size, bold: true })) + CHIP_TEXT_X + CHIP_END + 1;
}
