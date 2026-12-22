import { Rgba } from '@core/gl/gl-renderer';
import { ROLE_KEYS } from '@core/input/console-keys';
import { menuFocus } from '@core/gl/ui/menu-kit';
import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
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

/** The chip as a button (click only, + does the same) that opens the team's performance. */
export function trackingButton(ctx: UiContext, id: string, box: Box, tracked: TrackingSummary, note: string, accept: () => void): void {
  const p = ctx.palette;
  const focused = ctx.focus.control({ id, ...box, accept, skip: true });
  const cy = box.y + box.h / 2;
  pressed(ctx, id, box, () => {
    ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.accent, radius: box.h / 2 });
    ctx.renderer.rect(box.x + 9, cy - 12, 28, 24, { fill: p.accentHover, radius: 6 });
    label(ctx, ROLE_KEYS.trackTeam.label, box.x + 23, cy, { size: 14, bold: true }, WHITE, { align: 'center' }); // fits: a button's name
    trackingChip(ctx, tracked, box.x + 36, cy, box.w - 40, 16, note);
    if (focused) menuFocus(ctx, box);
  });
}
