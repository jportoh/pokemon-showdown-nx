import { STAGE } from '@core/gl/stage-size';
import { UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { VIVID } from './phone-theme';
import { gradientBand } from './vivid';

/** The header's height under the phone's own top bar. */
const HEADER_H = 60;

/**
 * A screen opened from a tab (a team, a Pokémon being edited): the gradient band along the top with a back
 * arrow, its title and an optional second line, and a "more" button (⋯) at the right when it has a
 * `menu`. Returns the header's bottom.
 */
export function backHeader(ctx: UiContext, title: string, subtitle: string, back: () => void, menu?: () => void): number {
  const p = ctx.palette;
  const { renderer } = ctx;
  const top = STAGE.insetTop + 8;
  const bottom = top + HEADER_H;
  gradientBand(ctx, bottom);
  const box = { x: 4, y: top + 6, w: 48, h: 48 };
  const focused = ctx.focus.control({ id: 'back', ...box, accept: back });
  pressed(ctx, 'back', box, () => {
    renderer.rect(box.x + 4, box.y + 4, box.w - 8, box.h - 8, { fill: VIVID.glass, stroke: focused ? p.focus : undefined, border: focused ? 3 : 0, radius: 20 });
    // A chevron: two arms of small squares meeting at the left.
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    for (let i = 0; i <= 5; i++) {
      renderer.rect(cx + 1 - i * 2, cy - 12 + i * 2, 4, 4, { fill: VIVID.white, radius: 1 });
      renderer.rect(cx - 9 + i * 2, cy - 2 + i * 2, 4, 4, { fill: VIVID.white, radius: 1 });
    }
  });
  const x = box.x + box.w + 6;
  let maxWidth = STAGE.w - x - 16;
  if (menu) {
    const more = { x: STAGE.w - 52, y: top + 6, w: 48, h: 48 };
    const moreFocused = ctx.focus.control({ id: 'menu', ...more, accept: menu });
    pressed(ctx, 'menu', more, () => {
      renderer.rect(more.x + 4, more.y + 4, more.w - 8, more.h - 8, { fill: VIVID.glass, stroke: moreFocused ? p.focus : undefined, border: moreFocused ? 3 : 0, radius: 20 });
      for (let i = -1; i <= 1; i++) renderer.rect(more.x + more.w / 2 - 3 + i * 9, more.y + more.h / 2 - 3, 6, 6, { fill: VIVID.white, radius: 3 });
    });
    maxWidth = more.x - 8 - x;
  }
  if (subtitle) {
    label(ctx, title, x, top + 22, { size: 19, bold: true }, VIVID.white, { maxWidth });
    label(ctx, subtitle, x, top + 43, { size: 13 }, VIVID.paleInk, { maxWidth });
  } else {
    label(ctx, title, x, top + HEADER_H / 2, { size: 21, bold: true }, VIVID.white, { maxWidth });
  }
  return bottom;
}
