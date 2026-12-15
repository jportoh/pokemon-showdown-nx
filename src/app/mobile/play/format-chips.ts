import { STAGE } from '@core/gl/stage-size';
import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { PLAYABLE_FORMATS, PlayableFormat } from '@shared/data/formats';
import { Scroller } from '../ui/scroller';
import { RAISED_DEPTH, chip, sectionLabel } from '../ui/vivid';

const MARGIN = 14;
const CHIP_H = 40;

/** The chips' formats: the most played (the rest are behind All formats). */
export const POPULAR_FORMATS: readonly PlayableFormat[] = ['gen9championsvgc2026regmd', 'gen9randombattle', 'gen3randombattle', 'gen9championsbssregmd'].flatMap(
  (id) => PLAYABLE_FORMATS.find((format) => format.id === id) ?? [],
);

/** A format as its chip names it. */
export function chipName(format: PlayableFormat): string {
  return format.label.replace(/^VGC 2026 /, 'VGC ').replace(/ Random Battle$/, ' Random');
}

/**
 * "Popular" with the link to every format, then the popular formats as chips in a row a finger slides
 * sideways (the one picked first, when it isn't one of them). Shared by the Battle and Live tabs.
 */
export class FormatChips {
  private readonly scroll = new Scroller();
  /** The row, this frame: a drag that starts in it slides the chips. */
  private row: Box = { x: 0, y: 0, w: 0, h: 0 };

  /** Back to the row's start (another format picked from the sheet). */
  reset(): void {
    this.scroll.offset = 0;
  }

  /** Whether a drag starting at `y` is the row's. */
  holds(y: number): boolean {
    return y >= this.row.y && y < this.row.y + this.row.h;
  }

  /** A finger sliding the row (the scroller's "down" is its "left"). */
  drag(dx: number, ended: boolean): void {
    this.scroll.drag(dx, ended);
  }

  /** Draws the label and the row from `top`; returns the row's bottom. */
  draw(ctx: UiContext, top: number, dt: number, current: PlayableFormat, pick: (format: PlayableFormat) => void, openAll: () => void, locked = false): number {
    const p = ctx.palette;
    sectionLabel(ctx, 'Popular', MARGIN, top + 14, 160);
    const allBox = { x: STAGE.w - MARGIN - 130, y: top - 6, w: 130 + 8, h: 40 };
    ctx.focus.control({ id: 'all-formats', ...allBox, accept: () => !locked && openAll() });
    pressed(ctx, 'all-formats', allBox, () => {
      const right = STAGE.w - MARGIN;
      const ink = locked ? p.muted : p.accentText;
      label(ctx, 'All formats', right - 16, top + 14, { size: 14, bold: true }, ink, { align: 'right' }); // fits: fixed, in its 130
      // A chevron: two short arms meeting at the right.
      for (let i = 0; i <= 3; i++) {
        ctx.renderer.rect(right - 10 + i * 1.5, top + 14 - 6 + i * 1.5, 3, 3, { fill: ink, radius: 1 });
        ctx.renderer.rect(right - 10 + i * 1.5, top + 14 + 3 - i * 1.5, 3, 3, { fill: ink, radius: 1 });
      }
    });

    const rowTop = top + 32;
    const formats = POPULAR_FORMATS.some((format) => format.id === current.id) ? POPULAR_FORMATS : [current, ...POPULAR_FORMATS];
    const style = { size: 14, bold: true };
    const widths = formats.map((format) => ctx.text.measure(chipName(format), style) + 34);
    const content = widths.reduce((sum, w) => sum + w + 8, MARGIN * 2 - 8);
    const h = CHIP_H + RAISED_DEPTH;
    this.row = { x: 0, y: rowTop, w: STAGE.w, h };
    this.scroll.step(dt, STAGE.w, content);
    ctx.renderer.clip({ x: 0, y: rowTop - 4, w: STAGE.w, h: h + 8 });
    let x = MARGIN - this.scroll.offset;
    formats.forEach((format, i) => {
      const w = widths[i];
      const box = { x, y: rowTop, w, h };
      x += w + 8;
      if (box.x + w < 0 || box.x > STAGE.w) return;
      const left = Math.max(0, box.x);
      const visible = { ...box, x: left, w: Math.min(STAGE.w, box.x + w) - left };
      chip(ctx, `chip-${format.id}`, box, chipName(format), format.id === current.id, !locked, () => pick(format), visible);
    });
    ctx.renderer.clip(null);
    return rowTop + h;
  }
}
