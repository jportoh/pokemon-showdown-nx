import { signal } from '@angular/core';
import { Rgba, rgba } from '@core/gl/gl-renderer';
import { STAGE } from '@core/gl/stage-size';
import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { PlayableFormat, RANDOM_PLAY_FORMATS, TEAM_PLAY_FORMATS } from '@shared/data/formats';
import { DeviceKeyboard } from '../ui/device-keyboard';
import { VIVID } from '../ui/phone-theme';
import { Scroller } from '../ui/scroller';
import { textField } from '../ui/text-field';
import { pokeBall, sectionLabel } from '../ui/vivid';

/** The random formats shown as big tiles, a glyph each (as the Switch's Random Battle page does), in this order. */
const TILES: readonly { id: string; glyph: string; colour: Rgba }[] = [
  { id: 'gen9randombattle', glyph: '9', colour: rgba('#e8590c') },
  { id: 'gen9championsrandombattle', glyph: 'C', colour: rgba('#2c6fe0') },
  { id: 'gen5randombattle', glyph: '5', colour: rgba('#2b8a3e') },
  { id: 'gen4randombattle', glyph: '4', colour: rgba('#7048e8') },
  { id: 'gen3randombattle', glyph: '3', colour: rgba('#d6336c') },
  { id: 'gen2randombattle', glyph: '2', colour: rgba('#0c7489') },
  { id: 'gen1randombattle', glyph: '1', colour: rgba('#c2410c') },
  { id: 'gen9randomdoublesbattle', glyph: '9', colour: rgba('#5a32c8') },
  { id: 'gen9championsrandomdoublesbattle', glyph: 'C', colour: rgba('#1971c2') },
];
const TILE_IDS = new Set(TILES.map((tile) => tile.id));
/** The other random formats, as chips under the tiles. */
const VARIANTS: readonly PlayableFormat[] = RANDOM_PLAY_FORMATS.filter((format) => !TILE_IDS.has(format.id));
const ALL: readonly PlayableFormat[] = [...TEAM_PLAY_FORMATS, ...RANDOM_PLAY_FORMATS];

const SIDE = 16;
const ROW_H = 58;
const TILE_H = 64;
const CHIP_H = 40;
const GAP = 8;
/** Where the sheet starts, under the header it leaves showing. */
const SHEET_TOP = 64;

/**
 * Every format, rising as a sheet over the lobby (canvas mockup "Juego móvil · todos los formatos"):
 * a search field (the device's keyboard), the formats played with your teams as rows, the random
 * ones by generation as coloured tiles and the rest as chips. A finger scrolls it; picking one closes it.
 */
export class FormatSheet {
  readonly query = signal('');
  readonly typing = signal(false);
  private readonly scroller = new Scroller();
  /** The scrolled part, this frame: a drag that starts in it scrolls. */
  private view: Box = { x: 0, y: 0, w: 0, h: 0 };

  reset(): void {
    this.scroller.offset = 0;
    this.query.set('');
  }

  drag(dy: number, ended: boolean): void {
    if (DeviceKeyboard.open) DeviceKeyboard.stop();
    this.scroller.drag(dy, ended);
  }

  draw(ctx: UiContext, current: string, dt: number, pick: (format: PlayableFormat) => void, close: () => void): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    renderer.rect(0, 0, STAGE.w, STAGE.h, { fill: VIVID.overlay });
    const top = STAGE.insetTop + SHEET_TOP;
    // Swallows taps on the dimmed lobby around it.
    ctx.focus.control({ id: 'formats-shade', x: 0, y: 0, w: STAGE.w, h: top, accept: close });
    renderer.rect(0, top, STAGE.w, STAGE.h - top + 40, { fill: p.panel, radius: 28 });
    ctx.focus.control({ id: 'formats-sheet', x: 0, y: top, w: STAGE.w, h: STAGE.h - top, accept: () => undefined });
    renderer.rect(STAGE.w / 2 - 22, top + 10, 44, 5, { fill: p.outline, radius: 3 });
    label(ctx, 'Formats', SIDE, top + 44, { size: 24, bold: true }, p.ink); // fits: fixed title
    const closeBox = { x: STAGE.w - SIDE - 44 + 8, y: top + 22, w: 44, h: 44 };
    ctx.focus.control({ id: 'formats-close', ...closeBox, accept: close });
    pressed(ctx, 'formats-close', closeBox, () => {
      const cx = closeBox.x + 22;
      const cy = closeBox.y + 22;
      for (let i = -4; i <= 4; i++) {
        renderer.rect(cx + i * 2 - 2, cy + i * 2 - 2, 4, 4, { fill: p.ink, radius: 1 });
        renderer.rect(cx + i * 2 - 2, cy - i * 2 - 2, 4, 4, { fill: p.ink, radius: 1 });
      }
    });
    textField(ctx, 'formats', { x: SIDE, y: top + 72, w: STAGE.w - SIDE * 2, h: 46 }, this.query(), 'Search formats', this.typing(), () => this.edit(), true);

    const viewTop = top + 128;
    const viewBottom = STAGE.h - Math.max(STAGE.insetBottom, DeviceKeyboard.cover());
    this.view = { x: 0, y: viewTop, w: STAGE.w, h: viewBottom - viewTop };
    renderer.clip(this.view);
    const height = this.content(ctx, viewTop - this.scroller.offset, current, pick);
    renderer.clip(null);
    this.scroller.step(dt, this.view.h, height + 24);
  }

  /** Draws the lists from `y` down; returns how tall they are. */
  private content(ctx: UiContext, y: number, current: string, pick: (format: PlayableFormat) => void): number {
    const start = y;
    const width = STAGE.w - SIDE * 2;
    const words = this.query().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length > 0) {
      const found = ALL.filter((format) => words.every((word) => `${format.label} ${format.detail}`.toLowerCase().includes(word)));
      if (found.length === 0) label(ctx, 'No format matches', SIDE, y + 20, { size: 15 }, ctx.palette.muted); // fits: fixed, short
      for (const format of found) {
        this.row(ctx, { x: SIDE, y, w: width, h: ROW_H }, format, format.id === current, pick);
        y += ROW_H + GAP;
      }
      return y - start;
    }
    sectionLabel(ctx, 'With your teams', SIDE, y + 8, width);
    y += 22;
    for (const format of TEAM_PLAY_FORMATS) {
      this.row(ctx, { x: SIDE, y, w: width, h: ROW_H }, format, format.id === current, pick);
      y += ROW_H + GAP;
    }
    y += 10;
    sectionLabel(ctx, 'Random battles', SIDE, y + 8, width);
    y += 22;
    const tileW = (width - GAP * 2) / 3;
    TILES.forEach((tile, i) => {
      const format = RANDOM_PLAY_FORMATS.find((f) => f.id === tile.id);
      if (!format) return;
      const box = { x: SIDE + (i % 3) * (tileW + GAP), y: y + Math.floor(i / 3) * (TILE_H + GAP), w: tileW, h: TILE_H };
      this.tile(ctx, box, tile.glyph, tile.colour, format, format.id === current, pick);
    });
    y += Math.ceil(TILES.length / 3) * (TILE_H + GAP) + 10;
    sectionLabel(ctx, 'More random formats', SIDE, y + 8, width);
    y += 22;
    let x = SIDE;
    const style = { size: 13, bold: true };
    for (const format of VARIANTS) {
      const text = format.short ?? format.label;
      const w = Math.min(width, ctx.text.measure(text, style) + 28);
      if (x + w > SIDE + width) {
        x = SIDE;
        y += CHIP_H + GAP;
      }
      this.variant(ctx, { x, y, w, h: CHIP_H }, text, format, format.id === current, pick);
      x += w + GAP;
    }
    y += CHIP_H;
    return y - start;
  }

  /** Whether a box shows in the scrolled part (a tap there counts). */
  private visible(box: Box): Box | null {
    const top = Math.max(box.y, this.view.y);
    const bottom = Math.min(box.y + box.h, this.view.y + this.view.h);
    return bottom - top > 8 ? { x: box.x, y: top, w: box.w, h: bottom - top } : null;
  }

  private row(ctx: UiContext, box: Box, format: PlayableFormat, on: boolean, pick: (format: PlayableFormat) => void): void {
    const p = ctx.palette;
    const hit = this.visible(box);
    if (!hit) return;
    const id = `format-${format.id}`;
    ctx.focus.control({ id, ...hit, accept: () => pick(format) });
    pressed(ctx, id, box, () => {
      ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: on ? p.select : p.button, stroke: on ? p.accent : undefined, border: on ? 2 : 0, radius: 16 });
      const badge = { x: box.x + 12, y: box.y + (box.h - 36) / 2, w: 36, h: 36 };
      ctx.renderer.rect(badge.x, badge.y, badge.w, badge.h, { fill: on ? p.accent : p.rim, radius: 12 });
      pokeBall(ctx, badge.x + 18, badge.y + 18, 10, on ? VIVID.ballRed : VIVID.white, on ? VIVID.white : p.muted);
      const x = badge.x + badge.w + 12;
      const maxWidth = box.x + box.w - 12 - x;
      label(ctx, format.label, x, box.y + 21, { size: 15, bold: true }, p.ink, { maxWidth });
      label(ctx, format.detail, x, box.y + 40, { size: 12 }, p.muted, { maxWidth });
    });
  }

  private tile(ctx: UiContext, box: Box, glyph: string, colour: Rgba, format: PlayableFormat, on: boolean, pick: (format: PlayableFormat) => void): void {
    const hit = this.visible(box);
    if (!hit) return;
    const id = `format-${format.id}`;
    ctx.focus.control({ id, ...hit, accept: () => pick(format) });
    pressed(ctx, id, box, () => {
      ctx.renderer.rect(box.x, box.y + 4, box.w, box.h - 4, { fill: [0, 0, 0, 0.25], radius: 16 });
      ctx.renderer.rect(box.x, box.y, box.w, box.h - 4, { fill: colour, stroke: on ? ctx.palette.ink : undefined, border: on ? 3 : 0, radius: 16 });
      label(ctx, glyph, box.x + box.w / 2, box.y + 22, { size: 24, bold: true }, VIVID.white, { align: 'center' }); // fits: one character
      label(ctx, format.short ?? format.label, box.x + box.w / 2, box.y + 45, { size: 11, bold: true }, VIVID.white, { align: 'center', maxWidth: box.w - 10 });
    });
  }

  private variant(ctx: UiContext, box: Box, text: string, format: PlayableFormat, on: boolean, pick: (format: PlayableFormat) => void): void {
    const p = ctx.palette;
    const hit = this.visible(box);
    if (!hit) return;
    const id = `format-${format.id}`;
    ctx.focus.control({ id, ...hit, accept: () => pick(format) });
    pressed(ctx, id, box, () => {
      ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: on ? p.accent : p.button, radius: box.h / 2 });
      label(ctx, text, box.x + box.w / 2, box.y + box.h / 2, { size: 13, bold: true }, on ? VIVID.white : p.ink, { align: 'center', maxWidth: box.w - 16 });
    });
  }

  private edit(): void {
    this.typing.set(true);
    DeviceKeyboard.start({
      value: this.query(),
      maxLength: 40,
      enter: 'search',
      input: (value) => {
        this.query.set(value);
        this.scroller.offset = 0;
      },
      closed: () => this.typing.set(false),
    });
  }
}

/** A random format's tile glyph and colour, where the format has one. */
export function formatTile(id: string): { glyph: string; colour: Rgba } | null {
  return TILES.find((tile) => tile.id === id) ?? null;
}
