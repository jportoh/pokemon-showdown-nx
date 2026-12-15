import { Rgba, withAlpha } from '@core/gl/gl-renderer';
import { STAGE } from '@core/gl/stage-size';
import { drawSprite } from '@core/gl/ui/menu-kit';
import { Box, UiContext, label, paragraph, pressed } from '@core/gl/ui/retro-kit';
import { DeviceKeyboard } from './device-keyboard';
import { Scroller } from './scroller';
import { textField } from './text-field';
import { moveKind, typePill } from './vivid';

const WHITE: Rgba = [1, 1, 1, 1];
const HEADER_H = 64;
const CHIP_H = 36;
const ROW_H = 60;
const SPECIES_ROW_H = 68;
const WRAP_ROW_H = 80;

/** One option of the sheet's list. */
export interface SheetRow {
  id: string;
  name: string;
  /** A line under the name (a move's type and category, an ability's effect). */
  detail?: string;
  /** At the row's right (a move's power and accuracy, an item's kind). */
  right?: string;
  /** In the danger colour (deleting a team). */
  danger?: boolean;
  /** A move's type colour, as a stripe down the row's left. */
  stripe?: Rgba | null;
  /** An item's icon, before its name. */
  item?: string;
  /** A move's type and category: its pill and its icon under the name. */
  move?: { type: string; category: string };
  /** A species' sprite and types. */
  sprite?: string;
  types?: readonly string[];
  /** The detail takes two lines (an ability's effect): every row of the list is taller. */
  wrap?: boolean;
}

/** What the sheet shows this frame. */
export interface SheetSpec {
  /** Small, over the title ("Incineroar · Move 1"). */
  subtitle: string;
  title: string;
  rows: readonly SheetRow[];
  selectedId: string;
  /** The filters' names (the first is all); none for a short list. */
  filters: readonly string[];
  filter: number;
  setFilter: (index: number) => void;
  pick: (id: string) => void;
  close: () => void;
  /** A text field over the list (a search, a name), typed with the device's keyboard. */
  field?: SheetField;
}

/** The sheet's text field. */
export interface SheetField {
  value: string;
  placeholder: string;
  /** The keyboard is up for it. */
  typing: boolean;
  /** A tap on it: opens the keyboard. */
  edit: () => void;
  /** A magnifying glass in it. */
  search?: boolean;
}

/**
 * A list rising from the bottom over the screen (mockup "elegir movimiento"): a species, an item, an
 * ability, a move or a nature to pick, with the filters that fit on a line, scrolled with a finger. A
 * row picks; the cross, or a tap on the dimmed screen above, closes it as it was.
 */
export class PickerSheet {
  readonly scroller = new Scroller();
  /** The sheet's top, where it was last drawn: a drag under it scrolls its list. */
  top = 0;

  /** A finger dragging the list: it scrolls, and the keyboard goes (as phones do). */
  drag(dy: number, ended: boolean): void {
    if (DeviceKeyboard.open) DeviceKeyboard.stop();
    this.scroller.drag(dy, ended);
  }

  /** Opening it again starts at the top of its list. */
  reset(): void {
    this.scroller.offset = 0;
  }

  draw(ctx: UiContext, spec: SheetSpec, dt: number): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    // Everything under it is dimmed and out of reach; a tap there closes it.
    ctx.focus.trap();
    renderer.rect(0, 0, STAGE.w, STAGE.h, { fill: withAlpha([0.05, 0.1, 0.15, 1], 0.55) });
    const top = STAGE.insetTop + 72;
    this.top = top;
    ctx.focus.control({ id: 'sheet-outside', x: 0, y: 0, w: STAGE.w, h: top, accept: spec.close, skip: true });
    renderer.rect(0, top, STAGE.w, STAGE.h - top + 20, { fill: p.panel, radius: 28 });
    renderer.rect(STAGE.w / 2 - 22, top + 8, 44, 5, { fill: p.outline, radius: 3 });

    label(ctx, spec.subtitle, 16, top + 26, { size: 12 }, p.muted, { maxWidth: STAGE.w - 80 });
    label(ctx, spec.title, 16, top + 48, { size: 20, bold: true }, p.ink, { maxWidth: STAGE.w - 80 });
    const close = { x: STAGE.w - 56, y: top + 14, w: 44, h: 44 };
    const closeFocused = ctx.focus.control({ id: 'sheet-close', ...close, accept: spec.close });
    pressed(ctx, 'sheet-close', close, () => {
      if (closeFocused) renderer.rect(close.x, close.y, close.w, close.h, { fill: [0, 0, 0, 0], stroke: p.focus, border: 3, radius: 10 });
      label(ctx, '✕', close.x + close.w / 2, close.y + close.h / 2, { size: 20, bold: true }, p.ink, { align: 'center' }); // fits: one glyph
    });

    let y = top + HEADER_H + 4;
    if (spec.field) {
      const field = spec.field;
      textField(ctx, 'sheet', { x: 14, y, w: STAGE.w - 28, h: 46 }, field.value, field.placeholder, field.typing, field.edit, field.search);
      y += 46 + 10;
    }
    if (spec.filters.length > 1) {
      this.drawFilters(ctx, spec, y);
      y += CHIP_H + 10;
    }
    // The device's keyboard lays over the bottom: the list ends above it.
    const bottom = STAGE.h - Math.max(STAGE.insetBottom, DeviceKeyboard.cover());
    this.drawRows(ctx, spec, { x: 0, y, w: STAGE.w, h: Math.max(0, bottom - y) }, dt);
  }

  /** The filters, as many as fit on one line. */
  private drawFilters(ctx: UiContext, spec: SheetSpec, y: number): void {
    const p = ctx.palette;
    let x = 14;
    spec.filters.forEach((name, i) => {
      const on = i === spec.filter;
      const w = ctx.text.measure(name, { size: 13, bold: on }) + 24;
      if (x + w > STAGE.w - 14) return;
      const box = { x, y, w, h: CHIP_H };
      const id = `sheet-filter-${i}`;
      const focused = ctx.focus.control({ id, ...box, accept: () => this.setFilter(spec, i) });
      pressed(ctx, id, box, () => {
        ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: on ? p.accent : p.button, stroke: focused ? p.focus : undefined, border: focused ? 3 : 0, radius: CHIP_H / 2 });
        label(ctx, name, box.x + box.w / 2, box.y + CHIP_H / 2, { size: 13, bold: on }, on ? WHITE : p.ink, { align: 'center', maxWidth: box.w - 12 });
      });
      x += w + 6;
    });
  }

  private setFilter(spec: SheetSpec, index: number): void {
    spec.setFilter(index);
    this.scroller.offset = 0;
  }

  /** The rows in view, a finger scrolling them. */
  private drawRows(ctx: UiContext, spec: SheetSpec, list: Box, dt: number): void {
    const p = ctx.palette;
    const rowH = spec.rows.some((row) => row.sprite) ? SPECIES_ROW_H : spec.rows.some((row) => row.wrap) ? WRAP_ROW_H : ROW_H;
    this.scroller.step(dt, list.h, spec.rows.length * rowH + 16);
    if (spec.rows.length === 0) {
      label(ctx, 'Nothing here', STAGE.w / 2, list.y + 40, { size: 15 }, p.muted, { align: 'center' }); // fits: fixed, short
      return;
    }
    ctx.renderer.clip(list);
    const first = Math.max(0, Math.floor(this.scroller.offset / rowH));
    const last = Math.min(spec.rows.length - 1, Math.ceil((this.scroller.offset + list.h) / rowH));
    for (let i = first; i <= last; i++) {
      const row = spec.rows[i];
      const box = { x: 12, y: list.y + i * rowH - this.scroller.offset, w: STAGE.w - 24, h: rowH - 4 };
      this.drawRow(ctx, row, box, list, row.id === spec.selectedId, () => spec.pick(row.id));
    }
    ctx.renderer.clip(null);
  }

  private drawRow(ctx: UiContext, row: SheetRow, box: Box, list: Box, selected: boolean, pick: () => void): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    const id = `sheet-row-${row.id}`;
    const top = Math.max(box.y, list.y);
    const bottom = Math.min(box.y + box.h, list.y + list.h);
    const focused = bottom > top && ctx.focus.control({ id, x: box.x, y: top, w: box.w, h: bottom - top, accept: pick });
    pressed(ctx, id, box, () => {
      renderer.rect(box.x, box.y, box.w, box.h, {
        fill: selected ? p.select : p.button,
        stroke: focused ? p.focus : selected ? p.accent : undefined,
        border: focused || selected ? 2 : 0,
        radius: 16,
      });
      let x = box.x + 14;
      if (row.stripe) renderer.rect(box.x + 4, box.y + 8, 5, box.h - 16, { fill: row.stripe, radius: 2 });
      if (row.item) {
        ctx.images.drawItem(row.item, x - 4, box.y + (box.h - 28) / 2, 28);
        x += 30;
      }
      if (row.sprite) {
        drawSprite(ctx, row.sprite, box.x + 4, box.y - 2, box.h + 4, 1);
        x = box.x + box.h + 12;
      }
      const rightW = row.right ? Math.min(110, ctx.text.measure(row.right, { size: 12 })) + 12 : 0;
      const maxWidth = box.x + box.w - 12 - rightW - x;
      const name = `${selected ? '✓ ' : ''}${row.name}`;
      const ink = row.danger ? p.danger : p.ink;
      if (row.move) {
        label(ctx, name, x, box.y + box.h / 2 - 10, { size: 16, bold: true }, ink, { maxWidth });
        moveKind(ctx, row.move.type, row.move.category, x, box.y + box.h / 2 + 13);
      } else if (row.types?.length) {
        label(ctx, name, x, box.y + box.h / 2 - 10, { size: 16, bold: true }, ink, { maxWidth });
        let pillX = x;
        for (const type of row.types) pillX += typePill(ctx, type, pillX, box.y + box.h / 2 + 13, 11) + 6;
      } else if (row.detail && row.wrap) {
        label(ctx, name, x, box.y + 20, { size: 16, bold: true }, ink, { maxWidth });
        paragraph(ctx, row.detail, x, box.y + 32, maxWidth, 17, { size: 12 }, p.muted, 2);
      } else if (row.detail) {
        label(ctx, name, x, box.y + box.h / 2 - 9, { size: 16, bold: true }, ink, { maxWidth });
        label(ctx, row.detail, x, box.y + box.h / 2 + 12, { size: 12 }, p.muted, { maxWidth });
      } else {
        label(ctx, name, x, box.y + box.h / 2, { size: 16, bold: true }, ink, { maxWidth });
      }
      if (row.right) label(ctx, row.right, box.x + box.w - 12, box.y + box.h / 2, { size: 12 }, p.muted, { align: 'right', maxWidth: 110 });
    });
  }
}
