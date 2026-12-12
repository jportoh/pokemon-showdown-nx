import { inject } from '@angular/core';
import { ChampionsDex, DexMega, DexSpecies } from '@core/dex/champions-dex';
import { Rgba } from '@core/gl/gl-renderer';
import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { menuFocus } from '@core/gl/ui/menu-kit';
import { PokemonSet } from '@features/teambuilder/models/team';
import { GENDER_ID, NICKNAME_ID, SPECIES_ID } from './hero-view';
import { InfoPanel } from './info-panel';
import { CATEGORY_ICON_H, CATEGORY_ICON_W } from '@core/gl/ui/category-icons';
import { BESIDE_HERO_X, EDIT_BODY_BOTTOM, EDIT_BODY_Y, EDIT_RIGHT, LIFT, SLIDE_MS, WHITE, categoryBadge, menuCard, typeRgba } from './tb-draw';

/** The fields a list is opened for. */
export type DetailsField = 'species' | 'item' | 'ability' | 'move0' | 'move1' | 'move2' | 'move3';

export function cardId(field: DetailsField): string {
  return field === 'species' ? SPECIES_ID : `card-${field}`;
}

function moveId(slot: number): string {
  return `card-move${slot}`;
}

function gripId(slot: number): string {
  return `${moveId(slot)}-grip`;
}

/** Whether there are moves to put in another order. */
function canReorder(model: RowsModel): boolean {
  return !!model.reorder && (model.set?.moves.length ?? 0) > 1;
}

/** A move's grip: on the right of its tile, under its name. */
function gripBox(tile: Box): Box {
  return { x: tile.x + tile.w - GRIP - 6, y: tile.y + 67 - GRIP / 2, w: GRIP, h: GRIP };
}

const GAP = 14;
const CARRIED_H = 84;
const MOVE_H = 128;
/** The room between a move's tile and its focus ring. */
const RING_GAP = 5;
/** A move's grip: its tap target, and the size of its six dots. */
const GRIP = 48;
const GRIP_DOT = 5;
const ROWS: readonly DetailsField[] = ['item', 'ability', 'move0', 'move1', 'move2', 'move3'];

/** What the rows show and do. */
export interface RowsModel {
  set: PokemonSet | undefined;
  species: DexSpecies | undefined;
  mega: DexMega | undefined;
  open: (field: DetailsField) => void;
  /** Keeps the moves in a new order; without it they can't be reordered (the Calcs tab's rival). */
  reorder?: (moves: string[]) => void;
  /** Where the rows start: beside the full card (the default) or the compact one (the Calcs tab's rival). */
  x?: number;
}

/**
 * Beside the Pokémon's card on the Details tab: its item and its ability side by side, its four moves
 * two by two in their types' colours, and under them the info box, which says what the focused one is
 * (or the card's field: the species' stats and abilities, or what the nickname and gender do), the way
 * the games' summary screen does. A on one opens its list.
 *
 * A move can be picked up (its grip, or ROLE_KEYS.moveOrder): the d-pad swaps it with the one that way,
 * A puts it down there and B puts them all back; a tap on another move swaps the two and puts it down.
 */
export class SetRowsView {
  private readonly dex = inject(ChampionsDex);
  private readonly info = new InfoPanel();
  /** The move picked up: its place now, and the moves' order before and while it's carried. */
  private moving: { slot: number; before: readonly string[]; order: string[] } | null = null;
  /** The moves on their way to a new place: by that place, the one they come from and when. */
  private readonly slides = new Map<number, { from: number; at: number }>();
  /** The control to focus on the next frame: a move put down, or back. */
  private refocus: string | null = null;

  /** Whether a move is being carried. */
  get isMoving(): boolean {
    return this.moving !== null;
  }

  /** Forgets the move being carried, the order unchanged. */
  reset(): void {
    this.moving = null;
    this.refocus = null;
    this.slides.clear();
  }

  /** The place of the focused move, or -1 (an empty one isn't a move). */
  focusedMove(focused: string | null, moves: readonly string[]): number {
    return moves.findIndex((_, slot) => moveId(slot) === focused);
  }

  /** Picks the move at `slot` up; false when there's none, or no other to swap it with. */
  pickUp(moves: readonly string[], slot: number): boolean {
    if (slot < 0 || slot >= moves.length || moves.length < 2) return false;
    this.moving = { slot, before: moves, order: [...moves] };
    return true;
  }

  /** Puts the move carried down where it is; returns the moves' new order, to keep, or null without one. */
  drop(): string[] | null {
    const moving = this.moving;
    if (!moving) return null;
    this.moving = null;
    this.refocus = moveId(moving.slot);
    return moving.order;
  }

  /** B: the moves go back where they were, the focus with the one carried. */
  cancel(): void {
    const moving = this.moving;
    if (!moving) return;
    const at = performance.now();
    this.slides.clear();
    moving.before.forEach((name, slot) => {
      const from = moving.order.indexOf(name);
      if (from !== slot) this.slides.set(slot, { from, at });
    });
    this.refocus = moveId(moving.before.indexOf(moving.order[moving.slot]));
    this.moving = null;
  }

  /** Swaps the move carried with the one at `to` (an empty place has none). */
  private swap(to: number): void {
    const moving = this.moving;
    if (!moving || to === moving.slot || to >= moving.order.length) return;
    const { slot: from, order } = moving;
    [order[from], order[to]] = [order[to], order[from]];
    const at = performance.now();
    this.slides.set(to, { from, at });
    this.slides.set(from, { from: to, at });
    moving.slot = to;
  }

  /** The d-pad while carrying: the place that way, of the two by two. */
  private carry(direction: 'up' | 'down' | 'left' | 'right'): void {
    if (!this.moving) return;
    const { slot } = this.moving;
    const column = direction === 'left' ? 0 : direction === 'right' ? 1 : slot % 2;
    const row = direction === 'up' ? 0 : direction === 'down' ? 1 : Math.floor(slot / 2);
    this.swap(row * 2 + column);
  }

  draw(ctx: UiContext, shown: RowsModel): void {
    if (this.refocus) ctx.focus.focus(this.refocus);
    this.refocus = null;
    const moving = this.moving;
    let model = shown;
    if (moving) {
      // Only the moves can be reached, and the focus stays on the one carried.
      ctx.focus.trap();
      ctx.focus.focus(moveId(moving.slot));
      if (shown.set) model = { ...shown, set: { ...shown.set, moves: moving.order } };
    }
    const x = model.x ?? BESIDE_HERO_X;
    const w = EDIT_RIGHT - x;
    const tileW = (w - GAP) / 2;
    const movesTop = EDIT_BODY_Y + CARRIED_H + GAP;
    const place = (slot: number): Box => ({ x: x + (slot % 2) * (tileW + GAP), y: movesTop + Math.floor(slot / 2) * (MOVE_H + GAP), w: tileW, h: MOVE_H });
    // The move carried goes over the others, so it's drawn last.
    let held: (() => void) | null = null;
    for (const [i, field] of ROWS.entries()) {
      if (i < 2) {
        const box = { x: x + i * (tileW + GAP), y: EDIT_BODY_Y, w: tileW, h: CARRIED_H };
        pressed(ctx, cardId(field), box, () => this.drawCarried(ctx, box, field, model));
        continue;
      }
      const slot = i - 2;
      // The control is where the move ends up, so the d-pad and a tap don't depend on the slide.
      const focused = this.moveControl(ctx, place(slot), field, slot, model);
      const box = this.sliding(ctx.now, slot, place);
      if (moving?.slot === slot) held = () => this.drawHeld(ctx, box, slot, model);
      else pressed(ctx, moveId(slot), box, () => this.drawMove(ctx, box, slot, focused, model));
    }
    held?.();
    const top = movesTop + 2 * (MOVE_H + GAP);
    const box = { x, y: top, w, h: EDIT_BODY_BOTTOM - top };
    menuCard(ctx, box);
    this.drawInfo(ctx, box, model);
  }

  /** Where the move at `slot` is drawn now: its place, or on its way there. */
  private sliding(now: number, slot: number, place: (slot: number) => Box): Box {
    const box = place(slot);
    const slide = this.slides.get(slot);
    if (!slide) return box;
    const t = Math.min(1, Math.max(0, (now - slide.at) / SLIDE_MS));
    if (t >= 1) this.slides.delete(slot);
    const left = (1 - t) * (1 - t);
    const from = place(slide.from);
    return { ...box, x: box.x + (from.x - box.x) * left, y: box.y + (from.y - box.y) * left };
  }

  /** A move's control: A opens its list, or puts the one carried down there; and its grip, for a tap. */
  private moveControl(ctx: UiContext, box: Box, field: DetailsField, slot: number, model: RowsModel): boolean {
    const moves = model.set?.moves ?? [];
    if (!this.moving) {
      const focused = this.control(ctx, box, field, model);
      if (canReorder(model) && slot < moves.length) {
        ctx.focus.control({ id: gripId(slot), ...gripBox(box), skip: true, keepFocus: true, accept: () => void this.pickUp(moves, slot) });
      }
      return focused;
    }
    return ctx.focus.control({
      id: cardId(field),
      ...box,
      accept: () => {
        if (slot >= moves.length) return;
        this.swap(slot);
        const order = this.drop();
        if (order) model.reorder?.(order);
      },
      move: (direction) => {
        this.carry(direction);
        return true;
      },
    });
  }

  /** The move carried: lifted over the others, swaying a little. */
  private drawHeld(ctx: UiContext, box: Box, slot: number, model: RowsModel): void {
    ctx.renderer.rect(box.x + 6, box.y + 8, box.w, box.h, { fill: [0, 0, 0, 0.35], radius: 18, softness: 16 });
    this.drawMove(ctx, { ...box, y: box.y - LIFT + 2 * Math.sin(ctx.now / 180) }, slot, true, model);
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
  private drawMove(ctx: UiContext, box: Box, slot: number, focused: boolean, model: RowsModel): void {
    const p = ctx.palette;
    const name = model.set?.moves[slot] ?? '';
    const move = name ? this.dex.move(name) : undefined;
    const color = move ? typeRgba(move.type) : null;
    const left = box.x + 20;
    const maxWidth = box.w - 40;
    if (!move || !color) {
      this.drawTile(ctx, box, focused);
      label(ctx, `Move ${slot + 1}`, left, box.y + 32, { size: 17 }, p.muted); // fits: a counter
      label(ctx, name || 'No move', left, box.y + 66, { size: 25 }, name ? p.ink : p.muted, { maxWidth: name ? maxWidth - GRIP : maxWidth });
      if (name && canReorder(model)) this.drawGrip(ctx, box, slot, p.muted);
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
    if (canReorder(model)) this.drawGrip(ctx, box, slot, WHITE);
    const half = maxWidth / 2;
    this.drawNumber(ctx, 'Power', move.basePower ? String(move.basePower) : '—', left, box.y + 103);
    this.drawNumber(ctx, 'Acc', move.accuracy ? `${move.accuracy}%` : '—', left + half, box.y + 103);
    if (focused) menuFocus(ctx, { x: box.x - RING_GAP, y: box.y - RING_GAP, w: box.w + RING_GAP * 2, h: box.h + RING_GAP * 2 }, 18 + RING_GAP);
  }

  /** Six dots: the move can be picked up there. */
  private drawGrip(ctx: UiContext, box: Box, slot: number, fill: Rgba): void {
    const grip = gripBox(box);
    pressed(ctx, gripId(slot), grip, () => {
      for (let i = 0; i < 6; i++) {
        const x = grip.x + (GRIP - GRIP_DOT) / 2 + (i % 2 ? 1 : -1) * GRIP_DOT;
        const y = grip.y + (GRIP - GRIP_DOT) / 2 + (Math.floor(i / 2) - 1) * GRIP_DOT * 2;
        ctx.renderer.rect(x, y, GRIP_DOT, GRIP_DOT, { fill, radius: GRIP_DOT / 2 });
      }
    });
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
