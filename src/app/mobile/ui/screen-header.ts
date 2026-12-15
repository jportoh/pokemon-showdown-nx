import { STAGE } from '@core/gl/stage-size';
import { UiContext, label, pressed } from '@core/gl/ui/retro-kit';

/** The header's height under the phone's own top bar. */
const HEADER_H = 60;

/**
 * A screen opened from a tab (a team, a Pokémon being edited): the bar along the top with a back
 * arrow, its title and an optional second line, and a "more" button (⋯) at the right when it has a
 * `menu`. Returns the header's bottom.
 */
export function backHeader(ctx: UiContext, title: string, subtitle: string, back: () => void, menu?: () => void): number {
  const p = ctx.palette;
  const { renderer } = ctx;
  const top = STAGE.insetTop + 8;
  const bottom = top + HEADER_H;
  renderer.rect(0, 0, STAGE.w, bottom, { fill: p.bar });
  renderer.rect(0, bottom - 2, STAGE.w, 2, { fill: p.outline });
  const box = { x: 4, y: top + 6, w: 48, h: 48 };
  const focused = ctx.focus.control({ id: 'back', ...box, accept: back });
  pressed(ctx, 'back', box, () => {
    if (focused) renderer.rect(box.x + 2, box.y + 2, box.w - 4, box.h - 4, { fill: [0, 0, 0, 0], stroke: p.focus, border: 3, radius: 10 });
    // A chevron: two arms of small squares meeting at the left.
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    for (let i = 0; i <= 5; i++) {
      renderer.rect(cx + 3 - i * 2, cy - 12 + i * 2, 4, 4, { fill: p.ink, radius: 1 });
      renderer.rect(cx - 7 + i * 2, cy - 2 + i * 2, 4, 4, { fill: p.ink, radius: 1 });
    }
  });
  const x = box.x + box.w + 6;
  let maxWidth = STAGE.w - x - 16;
  if (menu) {
    const more = { x: STAGE.w - 52, y: top + 6, w: 48, h: 48 };
    const moreFocused = ctx.focus.control({ id: 'menu', ...more, accept: menu });
    pressed(ctx, 'menu', more, () => {
      if (moreFocused) renderer.rect(more.x + 2, more.y + 2, more.w - 4, more.h - 4, { fill: [0, 0, 0, 0], stroke: p.focus, border: 3, radius: 10 });
      for (let i = -1; i <= 1; i++) renderer.rect(more.x + more.w / 2 - 3 + i * 10, more.y + more.h / 2 - 3, 6, 6, { fill: p.ink, radius: 3 });
    });
    maxWidth = more.x - 8 - x;
  }
  if (subtitle) {
    label(ctx, title, x, top + 22, { size: 18, bold: true }, p.ink, { maxWidth });
    label(ctx, subtitle, x, top + 42, { size: 12 }, p.muted, { maxWidth });
  } else {
    label(ctx, title, x, top + HEADER_H / 2, { size: 20, bold: true }, p.ink, { maxWidth });
  }
  return bottom;
}
