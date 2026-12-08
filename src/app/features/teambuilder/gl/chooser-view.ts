import { inject } from '@angular/core';
import { ROLE_KEYS } from '@core/input/console-keys';
import { CanvasFocus } from '@core/gl/canvas-ui';
import { CanvasKeyboard } from '@core/gl/ui/canvas-keyboard';
import { Box, ListView, ScrollWatch, UiContext, arrowButton, label } from '@core/gl/ui/retro-kit';
import { drawKeyButton, menuFocus } from '@core/gl/ui/menu-kit';
import { ImagePriority } from '@core/gl/sprite-bitmaps';
import { toId } from '@shared/utils/to-id';
import { CATEGORY_ICON_W } from '@core/gl/ui/category-icons';
import { BESIDE_COMPACT_X, EDIT_BODY_BOTTOM, EDIT_BODY_Y, EDIT_RIGHT, EDIT_X, TOP, WHITE, WrapCache, categoryBadge, keyPillButton, menuCard, searchBox, typePills } from './tb-draw';

export interface ChooserOption {
  id: string;
  name: string;
  /** A move's type (its row takes the type's colour), or a species' types. */
  type?: string;
  types?: readonly string[];
  category?: string;
  /** A move's accuracy ("90%"), at the row's end. */
  accuracy?: string;
  /** An item's ID, whose icon starts the row; a species' sprite. */
  icon?: string;
  sprite?: string;
  /** Shown at the row's end: a move's power (before its accuracy), an item's kind. */
  value?: string;
  /** IDs a search also finds it by (a species' abilities and moves). */
  keywords?: readonly string[];
}

/** How the rows look: a species (its sprite and types), an ability, an item (its icon), a move (its colours). */
export type ChooserRows = 'species' | 'ability' | 'item' | 'move';

/** A way to narrow the list, which L/R step through. */
export interface ChooserFilter {
  name: string;
  test: (option: ChooserOption) => boolean;
  /** A search looks through every option instead (the popular items). */
  searchesAll?: boolean;
}

/** What the editor has the chooser show: the list of the field pressed. */
export interface ChooserSpec {
  /** The search's name for the options ("moves"), and the keyboard's title. */
  noun: string;
  title: string;
  options: readonly ChooserOption[];
  selectedId: string;
  rows: ChooserRows;
  /** A search box (the canvas keyboard) over the list. */
  searchable: boolean;
  /** The filters, the first one on when the list opens; none for a short list. */
  filters: readonly ChooserFilter[];
  /** Shown instead of the list (moves of a species the format doesn't allow). */
  unavailable: string;
  /** What an option is, in the detail panel beside the list. */
  describe: (ctx: UiContext, box: Box, id: string) => void;
}

const ROW_H = 58;
/** A species' row: room for its sprite. */
const SPECIES_ROW_H = 68;
/** Rows shown under the search box and the filters, of species, and without either. */
const VISIBLE_SEARCHABLE = 7;
const VISIBLE_SPECIES = 6;
const VISIBLE_PLAIN = 7;
const LIST_W = 560;
/** The species' list takes the card's place too. */
const SPECIES_LIST_W = 700;
const PANEL_GAP = 20;
/** The scroll bar's room, right of the rows. */
const SCROLL_LANE = 12;
/** Back and the list's pages (▲ ▼, when it's longer than it shows), in the header's row for a finger. */
const TOOL_H = 44;
/** Names the canvas keyboard lists while searching, under its text. */
const HINT_NAMES = 4;
const MAX_QUERY_LENGTH = 24;
const SEARCH_ID = 'chooser-search';

/**
 * A list to pick a species, an item, an ability or a move from, beside the Pokémon's compact card (a
 * species' list, in its place): a
 * search box for long lists (a few letters on the canvas keyboard, which lists the matches as they're
 * typed; OK goes to the first one), the filters (L/R), and the options a row each, a page at a time,
 * which the d-pad walks (moving the list a row past the first or last one shown). Beside the list, the
 * detail panel says what the focused option is. A picks; B, or Back in the header, leaves it as it was.
 */
export class ChooserView {
  private readonly keyboard = inject(CanvasKeyboard);
  private readonly wraps = new WrapCache();
  private readonly scroll = new ScrollWatch();
  private readonly searchable = new ListView('choose-s', ROW_H, VISIBLE_SEARCHABLE, 0, false);
  private readonly species = new ListView('choose-n', SPECIES_ROW_H, VISIBLE_SPECIES, 0, false);
  private readonly plain = new ListView('choose-p', ROW_H, VISIBLE_PLAIN, 0, false);

  private query = '';
  private filter = 0;
  /** The matches of the last options, filter and query, kept until one of them changes. */
  private memo: { options: readonly ChooserOption[]; filter: ChooserFilter | undefined; query: string; matches: readonly ChooserOption[] } | null = null;

  constructor(private readonly focus: CanvasFocus) {}

  /** Opens on a list: no search, the first filter, and the current choice shown and focused. */
  open(spec: ChooserSpec): void {
    this.query = '';
    this.filter = 0;
    // The current choice may not pass the first filter (a held item that isn't popular): then All.
    if (spec.selectedId && !this.results(spec).some((option) => option.id === spec.selectedId)) {
      const all = spec.filters.findIndex((filter) => filter.name === 'All');
      if (all >= 0) this.filter = all;
    }
    this.show(spec, spec.selectedId);
  }

  /** Whether the focus is in the chooser (its search box or a row). */
  hasFocus(): boolean {
    const id = this.focus.focused ?? '';
    return id === SEARCH_ID || id.startsWith('choose-');
  }

  /** L/R: the previous or next filter, on its first option; false without filters. */
  stepFilter(spec: ChooserSpec, by: 1 | -1): boolean {
    const count = spec.filters.length;
    if (count < 2) return false;
    this.filter = (this.filter + by + count) % count;
    this.show(spec, '');
    return true;
  }

  /** R3: the search box's keyboard, from anywhere in the list; false for a list without one. */
  openSearch(spec: ChooserSpec): boolean {
    if (!spec.searchable || spec.unavailable) return false;
    this.search(spec, this.focus.focused ?? SEARCH_ID);
    return true;
  }

  /** Home/End: the list's first or last option. */
  jump(spec: ChooserSpec, to: 'first' | 'last'): void {
    this.list(spec).jump(to, this.results(spec).length, this.focus);
  }

  draw(ctx: UiContext, spec: ChooserSpec, picked: (id: string) => void, close: () => void): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    const wide = spec.rows === 'species';
    this.scroll.update(ctx, `${spec.title}|${this.focus.focused}`);
    const x = wide ? EDIT_X : BESIDE_COMPACT_X;
    const width = wide ? SPECIES_LIST_W : LIST_W;
    const results = this.results(spec);
    const list = this.list(spec);
    let top = EDIT_BODY_Y;

    if (spec.searchable) {
      searchBox(ctx, SEARCH_ID, { x, y: top, w: width, h: 48 }, this.query, `Search ${spec.noun}`, list.range(results.length) || 'None', () => this.search(spec));
      top += 56;
    }
    if (spec.filters.length > 1) {
      filterChips(ctx, { x, y: top, w: width, h: 36 }, spec.filters.map((filter) => filter.name), this.filter);
      top += 44;
    } else if (!spec.searchable) {
      label(ctx, `${results.length} ${spec.noun}`, x + 4, top + 14, { size: 18 }, p.muted); // fits: a counter
      top += 36;
    }

    // As tall as its rows when they're few (the abilities).
    const message = spec.unavailable || (results.length === 0 ? 'No matches. Try fewer letters, or another filter.' : '');
    const rowH = wide ? SPECIES_ROW_H : ROW_H;
    const listBox = { x, y: top, w: width, h: spec.searchable ? EDIT_BODY_BOTTOM - top : Math.max(1, Math.min(list.visible, results.length)) * rowH + 4 };
    menuCard(ctx, listBox);
    if (message) this.wraps.draw(ctx, message, listBox.x + 24, listBox.y + 24, listBox.w - 48, 28, { size: 20 }, p.muted, 6);
    // The scroll bar has a lane of its own beside the rows: the focused one's border never meets it.
    const scrolls = results.length > list.visible;
    list.draw(
      ctx,
      listBox.x + 2,
      listBox.y + 2,
      listBox.w - 4 - (scrolls ? SCROLL_LANE : 0),
      results.length,
      (row) => {
        if (row.index > list.start) renderer.rect(row.box.x + 16, row.box.y, row.box.w - 32, 1, { fill: p.rim });
        this.drawRow(ctx, spec, results[row.index], row.box, row.focused);
      },
      (index) => picked(results[index].id),
    );
    if (scrolls) {
      // Where the rows shown are in the list.
      const track = listBox.h - 32;
      const thumb = Math.max(28, (track * list.visible) / results.length);
      const y = listBox.y + 16 + ((track - thumb) * list.start) / (results.length - list.visible);
      renderer.rect(listBox.x + listBox.w - 10, y, 4, thumb, { fill: p.accentText, radius: 2 });
    }

    // Beside the list: the focused option (the current choice while the search box has the focus).
    const panelX = x + width + PANEL_GAP;
    const panel = { x: panelX, y: EDIT_BODY_Y, w: EDIT_RIGHT - panelX, h: EDIT_BODY_BOTTOM - EDIT_BODY_Y };
    menuCard(ctx, panel);
    const focusedIndex = this.focusedIndex(list);
    const shown = focusedIndex !== null ? results[focusedIndex] : spec.options.find((option) => option.id === spec.selectedId);
    if (shown && !spec.unavailable) spec.describe(ctx, panel, shown.id);
    else this.wraps.draw(ctx, `Pick from the list, or press ${ROLE_KEYS.search.label} to search ${spec.noun}.`, panel.x + 24, panel.y + 24, panel.w - 48, 28, { size: 20 }, p.muted, 4);
    this.drawTools(ctx, list, results.length, close);
  }

  /** Back, and the list's pages when it's longer than it shows, at the right of the header's row. */
  private drawTools(ctx: UiContext, list: ListView, count: number, close: () => void): void {
    const y = TOP + 4;
    const back = { x: EDIT_RIGHT - 124, y, w: 124, h: TOOL_H };
    drawKeyButton(ctx, 'chooser-back', back, 'B', 'Back', close);
    if (count <= list.visible) return;
    const page = (by: 1 | -1) => list.page(by, count, ctx.focus);
    arrowButton(ctx, 'chooser-down', { x: back.x - 84, y, w: 64, h: TOOL_H }, '▼', list.canPage(1, count), () => page(1));
    arrowButton(ctx, 'chooser-up', { x: back.x - 156, y, w: 64, h: TOOL_H }, '▲', list.canPage(-1, count), () => page(-1));
  }

  private drawRow(ctx: UiContext, spec: ChooserSpec, option: ChooserOption, box: Box, focused: boolean): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    const chosen = option.id === spec.selectedId;
    if (focused || chosen) renderer.rect(box.x, box.y, box.w, box.h, { fill: focused ? p.select : p.button, radius: 14 });
    const cy = box.y + box.h / 2;
    const right = box.x + box.w - 22;
    let left = box.x + 20;
    let end = right;
    // The current choice: said at the row's end where there's room, else a bar at its start.
    if (chosen && (spec.rows === 'item' || spec.rows === 'ability')) {
      const width = ctx.text.measure('Current', { size: 16 }) + 24;
      end -= width;
      renderer.rect(end, cy - 14, width, 28, { fill: p.rim, radius: 14 });
      label(ctx, 'Current', end + width / 2, cy, { size: 16 }, p.ink, { align: 'center' });
      end -= 12;
    } else if (chosen) renderer.rect(box.x + 5, box.y + 12, 4, box.h - 24, { fill: p.accentText, radius: 2 });
    switch (spec.rows) {
      case 'move':
        label(ctx, option.accuracy ?? '', right, cy, { size: 18 }, p.muted, { align: 'right', fast: true }); // fits: a number
        label(ctx, option.value ?? '', right - 66, cy, { size: 22 }, p.ink, { align: 'right', fast: true }); // fits: a number
        end = right - 118 - CATEGORY_ICON_W;
        categoryBadge(ctx, option.category ?? '', end, cy);
        if (option.type) {
          end -= 8 + 88;
          typePills(ctx, [option.type], end, cy - 13, 88, 96, 26, 16);
        }
        break;
      case 'species': {
        const types = option.types ?? [];
        const sprite = option.sprite ? ctx.images.sprite(option.sprite, false, ImagePriority.Screen) : null;
        if (sprite) renderer.rect(left - 4, box.y + 2, 64, 64, { fill: WHITE, texture: sprite });
        left += 74;
        end = right - types.length * 96 + 8;
        typePills(ctx, types, end, cy - 13, 88, 96, 26, 16);
        break;
      }
      case 'item':
        if (option.icon) ctx.images.drawItem(option.icon, left - 4, box.y + 9, 40);
        left += 52;
        if (option.value) end -= 8 + label(ctx, option.value, end, cy, { size: 16 }, p.muted, { align: 'right' }); // fits: a short figure
        break;
      default:
        break;
    }
    label(ctx, option.name, left, cy, { size: 22 }, p.ink, { maxWidth: end - left - 12 });
    if (focused) menuFocus(ctx, box, 14);
  }

  /**
   * The search box: the canvas keyboard, which lists the matches as they're typed; OK focuses the
   * first, cancelling goes back to `from` (where R3 was pressed).
   */
  private search(spec: ChooserSpec, from = SEARCH_ID): void {
    this.keyboard.open({
      label: `Search ${spec.noun}`,
      value: this.query,
      maxLength: MAX_QUERY_LENGTH,
      hint: (text) => {
        const words = searchWords(text);
        if (words.length === 0) return spec.rows === 'species' ? 'Type part of a name, an ability or a move' : 'Type part of a name';
        const found = matching(this.pool(spec, true), words);
        if (found.length === 0) return 'No matches';
        const names = found.slice(0, HINT_NAMES).map((option) => option.name).join(', ');
        return `${found.length} ${found.length === 1 ? 'match' : 'matches'}: ${names}${found.length > HINT_NAMES ? '…' : ''}`;
      },
      done: (value) => {
        if (value === null) {
          this.focus.focus(from);
          return;
        }
        this.query = value;
        const list = this.list(spec);
        list.start = 0;
        this.focus.focus(this.results(spec).length > 0 ? `${list.id}-0` : SEARCH_ID);
      },
    });
  }

  /** The list from its start, on an option (the first one when it isn't there). */
  private show(spec: ChooserSpec, id: string): void {
    const list = this.list(spec);
    const results = this.results(spec);
    if (results.length === 0) {
      list.start = 0;
      this.focus.focus(spec.searchable && !spec.unavailable ? SEARCH_ID : null);
      return;
    }
    const index = Math.max(0, results.findIndex((option) => option.id === id));
    list.start = Math.max(0, index - 1);
    list.reveal(index, results.length);
    this.focus.focus(`${list.id}-${index}`);
  }

  /** The options the filter on lets through (all of them while searching with a "searches all" one). */
  private pool(spec: ChooserSpec, searching: boolean): readonly ChooserOption[] {
    const filter = spec.filters[this.filter];
    if (!filter || (searching && filter.searchesAll)) return spec.options;
    return spec.options.filter(filter.test);
  }

  private results(spec: ChooserSpec): readonly ChooserOption[] {
    if (spec.unavailable) return [];
    const filter = spec.filters[this.filter];
    if (this.memo?.options !== spec.options || this.memo.filter !== filter || this.memo.query !== this.query) {
      const words = searchWords(this.query);
      this.memo = { options: spec.options, filter, query: this.query, matches: matching(this.pool(spec, words.length > 0), words) };
    }
    return this.memo.matches;
  }

  private list(spec: ChooserSpec): ListView {
    if (spec.rows === 'species') return this.species;
    return spec.searchable ? this.searchable : this.plain;
  }

  /** The row with the focus, if one has it. */
  private focusedIndex(list: ListView): number | null {
    const id = this.focus.focused ?? '';
    const prefix = `${list.id}-`;
    return id.startsWith(prefix) ? Number(id.slice(prefix.length)) : null;
  }
}

/** Filters as chips between L and R, the one `on` lit; as many as fit in `box`, around it. */
export function filterChips(ctx: UiContext, box: Box, names: readonly string[], on: number): void {
  const p = ctx.palette;
  const cy = box.y + box.h / 2;
  const style = { size: 18 };
  const widths = names.map((name) => ctx.text.measure(name, style) + 28);
  const keyW = 34;
  const room = box.w - 2 * (keyW + 8);
  // From the filter on, add the next ones while they fit, then the ones before it.
  let first = on;
  let last = on;
  let used = widths[on];
  while (last + 1 < widths.length && used + 6 + widths[last + 1] <= room) used += 6 + widths[++last];
  while (first > 0 && used + 6 + widths[first - 1] <= room) used += 6 + widths[--first];

  keyPillButton(ctx, 'filter-l', 'L', box.x, cy);
  let x = box.x + keyW + 8;
  for (let i = first; i <= last; i++) {
    const lit = i === on;
    ctx.renderer.rect(x, box.y, widths[i], box.h, { fill: lit ? p.accent : p.button, radius: box.h / 2 });
    label(ctx, names[i], x + widths[i] / 2, cy, style, lit ? WHITE : p.muted, { align: 'center', maxWidth: widths[i] - 12 });
    x += widths[i] + 6;
  }
  keyPillButton(ctx, 'filter-r', 'R', x + 2, cy);
}
/** A query's words, as IDs (letters and digits only). */
export function searchWords(query: string): string[] {
  return query.toLowerCase().split(/\s+/).map(toId).filter(Boolean);
}

/** A keyword search needs this many letters (fewer would match nearly every species). */
const MIN_KEYWORD_QUERY = 3;

/**
 * The options whose name has every word, names starting with the first word first; then the ones
 * with a keyword starting with the whole query (a species' ability or move: "fake out").
 */
export function matching(options: readonly ChooserOption[], words: readonly string[]): readonly ChooserOption[] {
  if (words.length === 0) return options;
  const found = options.filter((option) => {
    const name = toId(option.name);
    return words.every((word) => name.includes(word));
  });
  const first = words[0];
  const query = words.join('');
  const byName = new Set(found);
  const byKeyword =
    query.length < MIN_KEYWORD_QUERY ? [] : options.filter((option) => !byName.has(option) && !!option.keywords?.some((keyword) => keyword.startsWith(query)));
  return [...found.filter((o) => toId(o.name).startsWith(first)), ...found.filter((o) => !toId(o.name).startsWith(first)), ...byKeyword];
}
