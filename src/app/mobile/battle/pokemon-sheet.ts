import { Rgba, rgba, withAlpha } from '@core/gl/gl-renderer';
import { ImagePriority } from '@core/gl/sprite-bitmaps';
import { STAGE } from '@core/gl/stage-size';
import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { barColor } from '@features/battle/gl/hp-bar';
import { statColor } from '@features/battle/gl/screen/pokemon-info-view';
import { SpriteSet } from '@shared/utils/sprite-id';
import { VIVID, typeColour, typeTint } from '../ui/phone-theme';
import { moveKind, sectionLabel, typePill } from '../ui/vivid';

const SIDE = 16;
const STAT_ROW = 24;
const MOVE_H = 52;
const STAT_MAX = 200;
const STAGE_UP = rgba('#2b8a3e');
const STAGE_DOWN = rgba('#c92a2a');

/** One stat's row: its base value (for the bar), the real one when known (ours), its stage on the field. */
export interface CardStat {
  label: string;
  base: number;
  real?: number;
  stage: number;
}

export interface CardMove {
  name: string;
  /** '' when not revealed yet. */
  type: string;
  category: string;
  pp?: string;
}

/** Everything the sheet shows of one Pokémon. */
export interface PokemonCard {
  sprite: string;
  name: string;
  /** "SunRainCoach's · Lv 50 · ♀ · Garchomp". */
  subtitle: string;
  types: readonly string[];
  tera: boolean;
  /** 0..1, or null when it hasn't been seen. */
  hp: number | null;
  hpText: string;
  status: { text: string; color: string } | null;
  /** Where it is and its other stages ("On the field · Acc +1"). */
  note: string;
  stats: readonly CardStat[];
  item: string;
  itemId: string;
  ability: string;
  moves: readonly CardMove[];
  /** Moves are the ones used so far (a spectator's knowledge), not the full set. */
  movesSeen: boolean;
}

/**
 * One Pokémon in the battle, rising from the bottom (a tap on it on the field, on its box or in a
 * team's list): its sprite on its type's colour, name, types, HP and status; its stats as bars with
 * the stages it has now (and the real values for ours); its item and ability as far as they're known;
 * its moves in their types' colours. A tap above it, or the cross, closes it.
 */
export function drawPokemonSheet(ctx: UiContext, card: PokemonCard, spriteSet: SpriteSet, back: () => void, close: () => void): void {
  const p = ctx.palette;
  const { renderer } = ctx;
  ctx.focus.trap();
  renderer.rect(0, 0, STAGE.w, STAGE.h, { fill: withAlpha([0.05, 0.1, 0.15, 1], 0.55) });
  const statsH = 26 + card.stats.length * STAT_ROW;
  const movesH = 26 + 2 * (MOVE_H + 8);
  const contentH = 150 + statsH + 16 + 70 + 16 + movesH + 12;
  const top = Math.max(STAGE.insetTop + 40, STAGE.h - STAGE.insetBottom - contentH);
  ctx.focus.control({ id: 'info-outside', x: 0, y: 0, w: STAGE.w, h: top, accept: close, skip: true });
  renderer.rect(0, top, STAGE.w, STAGE.h - top + 20, { fill: p.panel, radius: 28 });
  ctx.focus.control({ id: 'info-sheet', x: 0, y: top, w: STAGE.w, h: STAGE.h - top, accept: () => undefined, skip: true });
  renderer.rect(STAGE.w / 2 - 22, top + 8, 44, 5, { fill: p.outline, radius: 3 });

  // The close cross.
  const closeBox = { x: STAGE.w - 56, y: top + 14, w: 44, h: 44 };
  const closeFocused = ctx.focus.control({ id: 'info-close', ...closeBox, accept: back });
  pressed(ctx, 'info-close', closeBox, () => {
    if (closeFocused) renderer.rect(closeBox.x, closeBox.y, closeBox.w, closeBox.h, { fill: [0, 0, 0, 0], stroke: p.focus, border: 3, radius: 10 });
    label(ctx, '✕', closeBox.x + closeBox.w / 2, closeBox.y + closeBox.h / 2, { size: 20, bold: true }, p.ink, { align: 'center' }); // fits: one glyph
  });

  // Its sprite on its type's colour, then its name, types, HP and status.
  const art = { x: SIDE, y: top + 26, w: 104, h: 104 };
  renderer.rect(art.x, art.y, art.w, art.h, { fill: typeTint(card.types[0] ?? 'Normal'), radius: 52 });
  const texture = ctx.images.sprite(card.sprite, false, ImagePriority.Screen, spriteSet);
  if (texture) renderer.rect(art.x - 8, art.y - 10, art.w + 16, art.h + 16, { fill: [1, 1, 1, 1], texture, uv: texture.uv ?? [0, 0, 1, 1] });
  const textX = art.x + art.w + 14;
  const textW = STAGE.w - textX - 60;
  label(ctx, card.name, textX, top + 38, { size: 20, bold: true }, p.ink, { maxWidth: textW });
  label(ctx, card.subtitle, textX, top + 60, { size: 12 }, p.muted, { maxWidth: STAGE.w - textX - SIDE });
  let x = textX;
  for (const type of card.types) x += typePill(ctx, card.tera ? `Tera ${type}` : type, x, top + 84, 11) + 6;
  const bar = { x: textX, y: top + 104, w: STAGE.w - textX - SIDE, h: 10 };
  renderer.rect(bar.x, bar.y, bar.w, bar.h, { fill: p.segmentFree, radius: 5 });
  if (card.hp !== null && card.hp > 0) renderer.rect(bar.x, bar.y, Math.max(10, bar.w * card.hp), bar.h, { fill: rgba(barColor(card.hp)), radius: 5 });
  let infoX = textX;
  if (card.status) {
    renderer.rect(infoX, top + 120, 38, 18, { fill: rgba(card.status.color), radius: 9 });
    label(ctx, card.status.text, infoX + 19, top + 129, { size: 10, bold: true }, VIVID.white, { align: 'center' }); // fits: three capitals
    infoX += 46;
  }
  label(ctx, card.hpText, infoX, top + 129, { size: 12, bold: true }, p.ink, { maxWidth: STAGE.w - infoX - SIDE });

  // Stats.
  let y = top + 150;
  sectionLabel(ctx, card.note ? `Stats · ${card.note}` : 'Stats', SIDE, y + 8, STAGE.w - SIDE * 2);
  y += 26;
  const barX = SIDE + 44 + 40;
  const barW = STAGE.w - barX - SIDE - 92;
  for (const stat of card.stats) {
    const cy = y + STAT_ROW / 2;
    label(ctx, stat.label, SIDE, cy, { size: 13, bold: true }, p.muted, { maxWidth: 44 });
    label(ctx, String(stat.base), SIDE + 44 + 32, cy, { size: 13, bold: true }, p.ink, { align: 'right', maxWidth: 36 });
    renderer.rect(barX, cy - 4, barW, 8, { fill: p.segmentFree, radius: 4 });
    renderer.rect(barX, cy - 4, Math.max(6, (barW * Math.min(stat.base, STAT_MAX)) / STAT_MAX), 8, { fill: rgba(statColor(stat.base)), radius: 4 });
    let right = STAGE.w - SIDE;
    if (stat.stage) {
      const text = stat.stage > 0 ? `+${stat.stage}` : `−${-stat.stage}`;
      renderer.rect(right - 34, cy - 10, 34, 20, { fill: stat.stage > 0 ? STAGE_UP : STAGE_DOWN, radius: 10 });
      label(ctx, text, right - 17, cy, { size: 12, bold: true }, VIVID.white, { align: 'center' }); // fits: two characters
      right -= 40;
    }
    if (stat.real !== undefined) label(ctx, String(stat.real), right, cy, { size: 13, bold: true }, p.accentText, { align: 'right', maxWidth: 50 });
    y += STAT_ROW;
  }

  // Item and ability.
  y += 16;
  const half = (STAGE.w - SIDE * 2 - 10) / 2;
  const itemBox = { x: SIDE, y, w: half, h: 62 };
  const abilityBox = { x: SIDE + half + 10, y, w: half, h: 62 };
  for (const [box, title, value, icon] of [
    [itemBox, 'Item', card.item, card.itemId],
    [abilityBox, 'Ability', card.ability, ''],
  ] as [Box, string, string, string][]) {
    renderer.rect(box.x, box.y, box.w, box.h, { fill: p.button, radius: 16 });
    sectionLabel(ctx, title, box.x + 12, box.y + 18, box.w - 24);
    let vx = box.x + 12;
    if (icon) {
      ctx.images.drawItem(icon, vx, box.y + 30, 24);
      vx += 30;
    }
    label(ctx, value || '—', vx, box.y + 42, { size: 14, bold: true }, p.ink, { maxWidth: box.x + box.w - 10 - vx });
  }
  y += 62 + 16;

  // Moves.
  sectionLabel(ctx, card.movesSeen ? 'Moves used' : 'Moves', SIDE, y + 8, STAGE.w - SIDE * 2);
  y += 26;
  const moveW = (STAGE.w - SIDE * 2 - 8) / 2;
  card.moves.slice(0, 4).forEach((move, i) => {
    const box = { x: SIDE + (i % 2) * (moveW + 8), y: y + Math.floor(i / 2) * (MOVE_H + 8), w: moveW, h: MOVE_H };
    const known = !!move.type;
    renderer.rect(box.x, box.y, box.w, box.h, { fill: known ? typeColour(move.type) : p.button, radius: 14 });
    const ink: Rgba = known ? VIVID.white : p.muted;
    label(ctx, move.name, box.x + 10, box.y + 16, { size: 14, bold: true }, ink, { maxWidth: box.w - 20 - (move.pp ? 40 : 0) });
    if (move.pp) label(ctx, move.pp, box.x + box.w - 10, box.y + 16, { size: 11, bold: true }, ink, { align: 'right', maxWidth: 40 });
    if (known) moveKind(ctx, move.type, move.category, box.x + 10, box.y + 37);
  });
}

