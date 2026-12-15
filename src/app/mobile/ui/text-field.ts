import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { FIELD_ID } from './touch';

/**
 * A text field on the canvas, typed with the device's keyboard (DeviceKeyboard): a tap on it calls
 * `edit`, which opens the keyboard. While `typing`, the field is outlined and a caret blinks after
 * the text. `icon` draws a magnifying glass (a search).
 */
export function textField(
  ctx: UiContext,
  name: string,
  box: Box,
  value: string,
  placeholder: string,
  typing: boolean,
  edit: () => void,
  icon = false,
): void {
  const p = ctx.palette;
  const { renderer } = ctx;
  const id = `${FIELD_ID}${name}`;
  const focused = ctx.focus.control({ id, ...box, accept: edit });
  pressed(ctx, id, box, () => {
    renderer.rect(box.x, box.y, box.w, box.h, { fill: p.input, stroke: typing || focused ? p.focus : p.outline, border: typing || focused ? 3 : 2, radius: 10 });
    let x = box.x + 14;
    const cy = box.y + box.h / 2;
    if (icon) {
      // A magnifying glass: a ring and its handle.
      renderer.rect(x, cy - 9, 14, 14, { fill: [0, 0, 0, 0], stroke: p.muted, border: 2.5, radius: 7 });
      renderer.rect(x + 12, cy + 3, 7, 3, { fill: p.muted, radius: 1.5 });
      x += 28;
    }
    const maxWidth = box.x + box.w - 14 - x;
    if (value) label(ctx, value, x, cy, { size: 16 }, p.ink, { maxWidth });
    else label(ctx, placeholder, x, cy, { size: 16 }, p.muted, { maxWidth });
    if (typing && Math.floor(ctx.now / 530) % 2 === 0) {
      const width = value ? Math.min(maxWidth, ctx.text.measure(value, { size: 16 })) : 0;
      renderer.rect(x + width + 2, cy - 11, 2, 22, { fill: p.accent });
    }
  });
}
