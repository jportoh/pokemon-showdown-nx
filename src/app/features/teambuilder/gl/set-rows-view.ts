import { inject } from '@angular/core';
import { ChampionsDex, DexMega, DexSpecies } from '@core/dex/champions-dex';
import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { menuFocus } from '@core/gl/ui/menu-kit';
import { PokemonSet } from '@features/teambuilder/models/team';
import { GENDER_ID, NICKNAME_ID, SPECIES_ID } from './hero-view';
import { InfoPanel } from './info-panel';
import { CATEGORY_ICON_H, CATEGORY_ICON_W } from '@core/gl/ui/category-icons';
import { BESIDE_HERO_X, EDIT_BODY_BOTTOM, EDIT_BODY_Y, EDIT_RIGHT, WHITE, categoryBadge, menuCard, typeRgba } from './tb-draw';

/** The fields a list is opened for. */
export type DetailsField = 'species' | 'item' | 'ability' | 'move0' | 'move1' | 'move2' | 'move3';

export function cardId(field: DetailsField): string {
  return field === 'species' ? SPECIES_ID : `card-${field}`;
}

const GAP = 14;
const CARRIED_H = 84;
const MOVE_H = 128;
/** The room between a move's tile and its focus ring. */
const RING_GAP = 5;
const ROWS: readonly DetailsField[] = ['item', 'ability', 'move0', 'move1', 'move2', 'move3'];

/** What the rows show and do. */
export interface RowsModel {
  set: PokemonSet | undefined;
  species: DexSpecies | undefined;
  mega: DexMega | undefined;
  open: (field: DetailsField) => void;
  /** Where the rows start: beside the full card (the default) or the compact one (the Calcs tab's rival). */
  x?: number;
}

/**
 * Beside the Pokémon's card on the Details tab: its item and its ability side by side, its four moves
 * two by two in their types' colours, and under them the info box, which says what the focused one is
 * (or the card's field: the species' stats and abilities, or what the nickname and gender do), the way
 * the games' summary screen does. A on one opens its list.
 */
export class SetRowsView {
  private readonly dex = inject(ChampionsDex);
  private readonly info = new InfoPanel();

  draw(ctx: UiContext, model: RowsModel): void {
    const x = model.x ?? BESIDE_HERO_X;
    const w = EDIT_RIGHT - x;
    const tileW = (w - GAP) / 2;
    const movesTop = EDIT_BODY_Y + CARRIED_H + GAP;
    ROWS.forEach((field, i) => {
      const tile = { x: x + (i % 2) * (tileW + GAP), w: tileW };
      const box = i < 2 ? { ...tile, y: EDIT_BODY_Y, h: CARRIED_H } : { ...tile, y: movesTop + (Math.floor(i / 2) - 1) * (MOVE_H + GAP), h: MOVE_H };
      pressed(ctx, cardId(field), box, () => (i < 2 ? this.drawCarried(ctx, box, field, model) : this.drawMove(ctx, box, field, i - 2, model)));
    });
    const top = movesTop + 2 * (MOVE_H + GAP);
    const box = { x, y: top, w, h: EDIT_BODY_BOTTOM - top };
    menuCard(ctx, box);
    this.drawInfo(ctx, box, model);
  }

  /** Its item or its ability. */
  private drawCarried(ctx: UiContext, box: Box, field: DetailsField, model: RowsModel): void {
    const p = ctx.palette;
    const set = model.set;
    const focused = this.control(ctx, box, field, model);
    this.drawTile(ctx, box, focused);
    const value = field === 'item' ? set?.item : set?.ability;
    const item = field === 'item' && set?.item ? this.dex.item(set.item) : undefined;
    if (item) ctx.images.drawItem(item.id, box.x + 18, box.y + 18, 48);
    const left = box.x + (item ? 80 : 22);
    label(ctx, field === 'item' ? 'Item' : 'Ability', left, box.y + 26, { size: 17 }, p.muted);
    label(ctx, value || (field === 'item' ? 'No item' : 'No ability'), left, box.y + 56, { size: 24 }, value ? p.ink : p.muted, { maxWidth: box.x + box.w - 18 - left });
    if (focused) menuFocus(ctx, box, 18);
  }

  /** A move on its type's colour: its name, its category and type, its power and accuracy. */
  private drawMove(ctx: UiContext, box: Box, field: DetailsField, slot: number, model: RowsModel): void {
    const p = ctx.palette;
    const focused = this.control(ctx, box, field, model);
    const name = model.set?.moves[slot] ?? '';
    const move = name ? this.dex.move(name) : undefined;
    const color = move ? typeRgba(move.type) : null;
    const left = box.x + 20;
    const maxWidth = box.w - 40;
    if (!move || !color) {
      this.drawTile(ctx, box, focused);
      label(ctx, `Move ${slot + 1}`, left, box.y + 32, { size: 17 }, p.muted); // fits: a counter
      label(ctx, name || 'No move', left, box.y + 66, { size: 25 }, name ? p.ink : p.muted, { maxWidth });
      if (focused) menuFocus(ctx, box, 18);
      return;
    }
    const { renderer } = ctx;
    renderer.rect(box.x, box.y + 10, box.w, box.h, { fill: [0, 0, 0, 0.16], radius: 18, softness: 20 });
    renderer.rect(box.x, box.y, box.w, box.h, { fill: color, radius: 18 });
    label(ctx, name, left, box.y + 31, { size: 25 }, WHITE, { maxWidth });
    const cy = box.y + 67;
    // The icon has its own colour, close to some types': edged in white to stand out from all.
    renderer.rect(left - 2, cy - CATEGORY_ICON_H / 2 - 2, CATEGORY_ICON_W + 4, CATEGORY_ICON_H + 4, { fill: WHITE, radius: 6 });
    categoryBadge(ctx, move.category, left, cy);
    label(ctx, move.type, left + CATEGORY_ICON_W + 16, cy, { size: 19 }, WHITE); // fits: a type's name
    const half = maxWidth / 2;
    this.drawNumber(ctx, 'Power', move.basePower ? String(move.basePower) : '—', left, box.y + 103);
    this.drawNumber(ctx, 'Acc', move.accuracy ? `${move.accuracy}%` : '—', left + half, box.y + 103);
    if (focused) menuFocus(ctx, { x: box.x - RING_GAP, y: box.y - RING_GAP, w: box.w + RING_GAP * 2, h: box.h + RING_GAP * 2 }, 18 + RING_GAP);
  }

  private drawNumber(ctx: UiContext, name: string, value: string, x: number, cy: number): void {
    const width = label(ctx, name, x, cy, { size: 18 }, WHITE); // fits: Power or Acc.
    label(ctx, value, x + width + 10, cy, { size: 22 }, WHITE, { fast: true }); // fits: a number
  }

  /** A card with no colour of its own, lit while focused. */
  private drawTile(ctx: UiContext, box: Box, focused: boolean): void {
    menuCard(ctx, box);
    if (focused) ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: ctx.palette.select, radius: 18 });
  }

  private control(ctx: UiContext, box: Box, field: DetailsField, model: RowsModel): boolean {
    return !!model.set && ctx.focus.control({ id: cardId(field), ...box, accept: () => model.open(field) });
  }

  /** The info box: what the focused row or card field is. */
  private drawInfo(ctx: UiContext, box: Box, model: RowsModel): void {
    const set = model.set;
    const form = model.mega ?? model.species;
    const focused = ctx.focus.focused ?? '';
    if (focused === NICKNAME_ID) {
      this.info.text(ctx, box, 'Nickname', `Shown in battle instead of ${form?.name ?? 'its species'}. A to type one; leave it empty to use the species' name.`, false);
      return;
    }
    if (focused === GENDER_ID) {
      this.info.text(ctx, box, 'Gender', 'A changes it. With Either, the game picks one when the battle starts.', false);
      return;
    }
    const field = ROWS.find((f) => cardId(f) === focused);
    if (set && field === 'item' && set.item) {
      const item = this.dex.item(set.item);
      if (item) return this.info.item(ctx, box, item, false);
    }
    if (set && field === 'ability' && set.ability) {
      const desc = this.dex.ability(set.ability)?.desc ?? '';
      const mega = model.mega ? ` Once it Mega Evolves: ${model.mega.ability}.` : '';
      return this.info.text(ctx, box, set.ability, `${desc}${mega}`, false);
    }
    if (set && field?.startsWith('move')) {
      const move = this.dex.move(set.moves[Number(field.slice(4))] ?? '');
      if (move) return this.info.move(ctx, box, move, !!form?.types.includes(move.type), false);
    }
    if (field) {
      const what = field === 'item' ? 'an item' : field === 'ability' ? 'an ability' : 'a move';
      return this.info.text(ctx, box, field === 'item' ? 'No item' : field === 'ability' ? 'No ability' : 'No move', `Press A to choose ${what}.`, false);
    }
    if (form) return this.info.species(ctx, box, form, false);
    this.info.text(ctx, box, 'New Pokémon', 'Press A on the card to choose its species.', false);
  }
}
