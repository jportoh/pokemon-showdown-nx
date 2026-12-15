import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { CanvasFocus, focusInput } from '@core/gl/canvas-ui';
import { Rgba } from '@core/gl/gl-renderer';
import { GlStage, StageFrame } from '@core/gl/gl-stage';
import { STAGE } from '@core/gl/stage-size';
import { ChampionsDex } from '@core/dex/champions-dex';
import { GlTheme } from '@core/gl/ui/gl-theme';
import { drawSprite } from '@core/gl/ui/menu-kit';
import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { MAX_STAT_POINTS, MAX_TOTAL_STAT_POINTS, NATURES, STAT_IDS, calcStat, totalStatPoints } from '@features/teambuilder/data/game-rules';
import { matching, searchWords } from '@features/teambuilder/gl/chooser-view';
import { MOVE_FIELDS, SetChoosers } from '@features/teambuilder/gl/set-choosers';
import { DetailsField } from '@features/teambuilder/gl/set-rows-view';
import { typeRgba } from '@features/teambuilder/gl/tb-draw';
import { MAX_TEAM_SIZE, PokemonSet, StatId } from '@features/teambuilder/models/team';
import { TeamStore } from '@features/teambuilder/state/team-store';
import { TEAM_FORMATS } from '@shared/data/formats';
import { spriteId } from '@shared/utils/sprite-id';
import { toId } from '@shared/utils/to-id';
import { PickerSheet, SheetRow, SheetSpec } from '../ui/picker-sheet';
import { DeviceKeyboard } from '../ui/device-keyboard';
import { backHeader } from '../ui/screen-header';
import { Scroller } from '../ui/scroller';
import { tap } from '../ui/touch';
import { VIVID, typeColour, typeTint } from '../ui/phone-theme';
import { moveKind, typePill } from '../ui/vivid';
import { speciesInfo } from '@core/dex/species';
import { shortFormat } from './teams-scene';

type Tab = 'details' | 'stats';
/**
 * The sheet open over the editor: a field of the set, the nature, the team's menu (⋯), its format,
 * its new name, or asking before removing the Pokémon or deleting the team.
 */
type Picking = DetailsField | 'nature' | 'menu' | 'format' | 'rename' | 'remove' | 'delete' | null;
const NOT_FIELDS: ReadonlySet<Picking> = new Set<Picking>(['nature', 'menu', 'format', 'rename', 'remove', 'delete']);
const MAX_QUERY_LENGTH = 24;
const MAX_TEAM_NAME_LENGTH = 30;

const MARGIN = 14;
const WHITE: Rgba = [1, 1, 1, 1];
const STAT_FULL: Record<StatId, string> = { hp: 'HP', atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' };
const SLIDER_THUMB = 28;

/** A stat's slider this frame, on screen, for a finger dragging it. */
interface SliderTrack {
  stat: StatId;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * One Pokémon of a team (mockups "Editor · Details / Stats"): the team's six along the top to jump
 * between, the Pokémon's card (a tap picks the species), and two tabs: Details (item, ability, the
 * four moves; a tap opens the list to pick from) and Stats (the 66 points, a slider for each stat,
 * the nature). Lists rise as a sheet from the bottom. Opened from the Teams tab, so it has a back
 * arrow instead of the tab bar.
 */
@Component({
  selector: 'app-mobile-team-editor-scene',
  template: '',
})
export class MobileTeamEditorScene {
  private readonly router = inject(Router);
  private readonly stage = inject(GlStage);
  private readonly theme = inject(GlTheme);
  private readonly store = inject(TeamStore);
  private readonly dex = inject(ChampionsDex);
  private readonly route = inject(ActivatedRoute);

  private readonly focus = new CanvasFocus();
  private readonly scroller = new Scroller();
  private readonly sheet = new PickerSheet();

  private readonly teamId = this.route.snapshot.paramMap.get('id') ?? '';
  private readonly team = computed(() => this.store.team(this.teamId));
  private readonly slot = signal(0);
  private readonly pokemon = computed(() => this.team()?.sets[this.slot()]);
  private readonly tab = signal<Tab>('details');
  private readonly picking = signal<Picking>(null);
  private readonly field = computed(() => {
    const picking = this.picking();
    return picking && !NOT_FIELDS.has(picking) ? (picking as DetailsField) : null;
  });
  private readonly choosers = new SetChoosers(this.pokemon, this.field);
  private readonly sheetFilter = signal(0);
  /** What's typed in the list's search. */
  private readonly query = signal('');
  /** The team's name while it's being renamed. */
  private readonly nameDraft = signal('');
  /** The device's keyboard is up. */
  private readonly typing = signal(false);

  /** The sheet's rows: the open field's options through its filter, or the natures. */
  private readonly sheetRows = computed((): SheetRow[] => {
    if (this.picking() === 'nature') {
      return NATURES.map((nature) => ({
        id: nature.name,
        name: nature.name,
        detail: nature.plus && nature.minus ? `▲ ${STAT_FULL[nature.plus]}   ▼ ${STAT_FULL[nature.minus]}` : 'Neutral',
      }));
    }
    const spec = this.choosers.spec();
    if (!spec) return [];
    // As on the console: a search goes through every option when the filter on "searches all".
    const filter = spec.filters[this.sheetFilter()];
    const words = searchWords(this.query());
    const pool = !filter || (words.length > 0 && filter.searchesAll) ? spec.options : spec.options.filter((option) => filter.test(option));
    const options = matching(pool, words);
    const rows: SheetRow[] = options.map((option) => {
      if (spec.rows === 'species') return { id: option.id, name: option.name, sprite: option.sprite, types: option.types };
      if (spec.rows === 'move') {
        return {
          id: option.id,
          name: option.name,
          move: option.type && option.category ? { type: option.type, category: option.category } : undefined,
          right: option.category === 'Status' ? (option.accuracy ?? '') : `${option.value} · ${option.accuracy}`,
          stripe: option.type ? typeRgba(option.type) : null,
        };
      }
      if (spec.rows === 'ability') return { id: option.id, name: option.name, detail: this.dex.ability(option.name)?.desc ?? '', wrap: true };
      if (spec.rows === 'item') return { id: option.id, name: option.name, right: option.value, item: option.name };
      return { id: option.id, name: option.name, right: option.value };
    });
    const clear = this.choosers.clearLabel();
    return clear && words.length === 0 ? [{ id: '', name: clear }, ...rows] : rows;
  });

  /** Where the last tap landed: a slider's track is set from it. */
  private tapAt: { x: number; y: number } | null = null;
  private sliders: SliderTrack[] = [];
  /** What the finger's drag moves, decided where it started. */
  private dragging: 'scroll' | 'sheet' | StatId | null = null;
  /** The content's window under the team's strip, this frame. */
  private content: Box = { x: 0, y: 0, w: 0, h: 0 };

  constructor() {
    const slot = Number(this.route.snapshot.queryParamMap.get('slot') ?? 0);
    this.slot.set(Number.isInteger(slot) ? Math.max(0, Math.min(MAX_TEAM_SIZE - 1, slot)) : 0);
    // An empty slot (a new team) opens on its species list.
    if (this.team() && !this.pokemon()) this.openPicker('species');
    const hide = this.stage.show({
      draw: (frame) => this.draw(frame),
      input: (action) => (action === 'back' ? this.back() : (focusInput(this.focus, action) ?? false)),
      click: (x, y) => {
        this.tapAt = { x, y };
        return tap(this.focus, x, y);
      },
      hover: (x, y) => this.focus.hover(x, y),
      drag: (dx, dy, ended, x, y) => this.drag(dx, dy, ended, x, y),
    });
    inject(DestroyRef).onDestroy(() => {
      hide();
      if (DeviceKeyboard.open) DeviceKeyboard.stop();
      this.store.flush();
    });
  }

  private back(): boolean {
    if (this.picking()) this.closeSheet();
    else void this.router.navigateByUrl('/teams');
    return true;
  }

  // ---------------------------------------------------------------- drawing

  private draw(frame: StageFrame): void {
    const p = this.theme.palette();
    const ctx: UiContext = { ...frame, focus: this.focus, palette: p };
    const { renderer } = frame;
    renderer.beginPlain(p.bg);
    this.focus.begin();
    this.sliders = [];
    const team = this.team();
    const count = team?.sets.length ?? 0;
    const subtitle = team ? `${shortFormat(team.format)} · ${Math.min(this.slot() + 1, MAX_TEAM_SIZE)} of ${Math.max(count, this.slot() + 1)}` : '';
    const headerBottom = backHeader(ctx, team?.name || 'Team', subtitle, () => this.back(), team ? () => this.openPicker('menu') : undefined);
    if (!team) {
      label(ctx, 'This team is gone', STAGE.w / 2, headerBottom + 80, { size: 16 }, p.muted, { align: 'center' }); // fits: fixed, short
    } else {
      const stripBottom = this.drawStrip(ctx, headerBottom + 10, count);
      this.content = { x: 0, y: stripBottom + 10, w: STAGE.w, h: STAGE.h - stripBottom - 10 - STAGE.insetBottom };
      renderer.clip(this.content);
      const height = this.drawContent(ctx, this.content.y - this.scroller.offset);
      renderer.clip(null);
      this.scroller.step(frame.dt, this.content.h, height + 20);
    }
    if (this.picking()) this.sheet.draw(ctx, this.sheetSpec(), frame.dt);
    this.focus.end();
    renderer.end();
  }

  /** The team's six: a tap edits that one; the first empty slot adds one. Returns its bottom. */
  private drawStrip(ctx: UiContext, top: number, count: number): number {
    const p = ctx.palette;
    const team = this.team()!;
    const gap = 8;
    const w = (STAGE.w - MARGIN * 2 - gap * 5) / 6;
    for (let i = 0; i < MAX_TEAM_SIZE; i++) {
      const box = { x: MARGIN + i * (w + gap), y: top, w, h: 48 };
      const set = team.sets[i];
      const on = i === this.slot();
      const reachable = i <= count;
      const id = `slot-${i}`;
      const focused = reachable && ctx.focus.control({ id, ...box, accept: () => this.openSlot(i) });
      pressed(ctx, id, box, () => {
        ctx.renderer.rect(box.x, box.y, box.w, box.h, {
          fill: set ? typeTint(this.typesOf(set)[0] ?? 'normal') : p.button,
          stroke: focused ? p.focus : on ? p.accent : undefined,
          border: on || focused ? 3 : 0,
          radius: 14,
        });
        if (set) drawSprite(ctx, this.spriteOf(set), box.x + (box.w - 56) / 2, box.y - 10, 56, 1);
        else if (i === count) label(ctx, '+', box.x + box.w / 2, box.y + box.h / 2, { size: 24, bold: true }, p.accentText, { align: 'center' }); // fits: one glyph
      });
    }
    return top + 48;
  }

  private openSlot(index: number): void {
    if (index === this.slot()) return;
    this.slot.set(index);
    this.picking.set(null);
    this.scroller.offset = 0;
    // A new slot starts with its species.
    if (!this.team()?.sets[index]) this.openPicker('species');
  }

  /** The card and the tab's body from `top` (scrolled); returns how tall it all is. */
  private drawContent(ctx: UiContext, top: number): number {
    let y = this.drawCard(ctx, top);
    const pokemon = this.pokemon();
    if (!pokemon) return y - top;
    y = this.drawTabs(ctx, y + 12);
    y = this.tab() === 'details' ? this.drawDetails(ctx, pokemon, y + 12) : this.drawStats(ctx, pokemon, y + 12);
    return y - top;
  }

  /** The control `id` over `box`, where it shows in the content's window; true when it has the focus. */
  private control(ctx: UiContext, id: string, box: Box, accept: () => void, move?: (direction: 'up' | 'down' | 'left' | 'right') => boolean): boolean {
    const top = Math.max(box.y, this.content.y);
    const bottom = Math.min(box.y + box.h, this.content.y + this.content.h);
    if (bottom <= top) return false;
    return ctx.focus.control({ id, x: box.x, y: top, w: box.w, h: bottom - top, accept, move });
  }

  /** The Pokémon: sprite, name, types; a tap picks the species. Returns its bottom. */
  private drawCard(ctx: UiContext, top: number): number {
    const p = ctx.palette;
    const pokemon = this.pokemon();
    const box = { x: MARGIN, y: top, w: STAGE.w - MARGIN * 2, h: 116 };
    const focused = this.control(ctx, 'species', box, () => this.openPicker('species'));
    pressed(ctx, 'species', box, () => {
      card(ctx, box, focused);
      const art = { x: box.x + 10, y: box.y + 10, w: 96, h: 96 };
      ctx.renderer.rect(art.x, art.y, art.w, art.h, { fill: pokemon ? typeTint(this.choosers.formTypes()[0] ?? 'normal') : p.select, radius: 16 });
      const x = art.x + art.w + 14;
      const maxWidth = box.x + box.w - 14 - x;
      if (!pokemon) {
        label(ctx, '+', art.x + art.w / 2, art.y + art.h / 2, { size: 40, bold: true }, p.accentText, { align: 'center' }); // fits: one glyph
        label(ctx, 'Choose a Pokémon', x, box.y + 46, { size: 20, bold: true }, p.ink, { maxWidth });
        label(ctx, "From the format's list", x, box.y + 72, { size: 13 }, p.muted, { maxWidth });
        return;
      }
      drawSprite(ctx, this.spriteOf(pokemon), art.x - 4, art.y - 8, art.w + 8, 1);
      const mega = this.choosers.mega();
      label(ctx, pokemon.name || mega?.name || pokemon.species, x, box.y + 34, { size: 22, bold: true }, p.ink, { maxWidth });
      let pillX = x;
      for (const type of this.choosers.formTypes()) pillX += typePill(ctx, type, pillX, box.y + 64, 12) + 6;
      label(ctx, mega ? this.choosers.megaSummary() : 'Tap to change species', x, box.y + 94, { size: 12 }, p.muted, { maxWidth });
    });
    return box.y + box.h;
  }

  /** Details | Stats, as a segmented control. Returns its bottom. */
  private drawTabs(ctx: UiContext, top: number): number {
    const p = ctx.palette;
    const box = { x: MARGIN, y: top, w: STAGE.w - MARGIN * 2, h: 46 };
    ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.rim, radius: 23 });
    const tabs: readonly [Tab, string][] = [
      ['details', 'Details'],
      ['stats', 'Stats'],
    ];
    const w = (box.w - 6) / tabs.length;
    tabs.forEach(([tab, name], i) => {
      const on = tab === this.tab();
      const button = { x: box.x + 3 + i * w, y: box.y + 3, w: w - (i < tabs.length - 1 ? 3 : 0), h: box.h - 6 };
      const id = `tab-${tab}`;
      const focused = this.control(ctx, id, button, () => this.setTab(tab));
      pressed(ctx, id, button, () => {
        if (on) ctx.renderer.rect(button.x, button.y, button.w, button.h, { fill: p.accent, radius: 20 });
        if (focused) ctx.renderer.rect(button.x, button.y, button.w, button.h, { fill: [0, 0, 0, 0], stroke: p.focus, border: 3, radius: 20 });
        label(ctx, name, button.x + button.w / 2, button.y + button.h / 2, { size: 15, bold: on }, on ? WHITE : p.ink, { align: 'center' }); // fits: two short names
      });
    });
    return box.y + box.h;
  }

  private setTab(tab: Tab): void {
    this.tab.set(tab);
    this.scroller.offset = 0;
  }

  /** Item and ability side by side, then the four moves. Returns the bottom. */
  private drawDetails(ctx: UiContext, pokemon: PokemonSet, top: number): number {
    const p = ctx.palette;
    const half = (STAGE.w - MARGIN * 2 - 8) / 2;
    const fields: readonly ['item' | 'ability', string, string][] = [
      ['item', 'Item', pokemon.item || 'No item'],
      ['ability', 'Ability', pokemon.ability || 'No ability'],
    ];
    fields.forEach(([field, name, value], i) => {
      const box = { x: MARGIN + i * (half + 8), y: top, w: half, h: 60 };
      const focused = this.control(ctx, field, box, () => this.openPicker(field));
      pressed(ctx, field, box, () => {
        card(ctx, box, focused);
        label(ctx, name.toUpperCase(), box.x + 14, box.y + 18, { size: 11, bold: true }, p.muted); // fits: "ITEM" / "ABILITY"
        const icon = field === 'item' && pokemon.item ? 26 : 0;
        if (icon) ctx.images.drawItem(pokemon.item, box.x + 10, box.y + 27, 24);
        label(ctx, value, box.x + 14 + icon, box.y + 40, { size: 16, bold: true }, p.ink, { maxWidth: box.w - 28 - icon });
      });
    });
    let y = top + 60 + 18;
    label(ctx, 'MOVES', MARGIN + 2, y, { size: 12, bold: true }, p.muted); // fits: fixed heading
    y += 12;
    MOVE_FIELDS.forEach((field, i) => {
      const box = { x: MARGIN, y, w: STAGE.w - MARGIN * 2, h: 62 };
      const name = pokemon.moves[i];
      const move = name ? this.dex.move(toId(name)) : undefined;
      // Moves stay contiguous: past the first empty one there's nothing to pick yet.
      if (i > pokemon.moves.length) return;
      const focused = this.control(ctx, field, box, () => this.openPicker(field));
      pressed(ctx, field, box, () => {
        card(ctx, box, focused);
        if (!name) {
          label(ctx, '+ Add a move', box.x + 16, box.y + box.h / 2, { size: 16, bold: true }, p.accentText); // fits: fixed, short
          return;
        }
        if (move) ctx.renderer.rect(box.x, box.y + 12, 5, box.h - 24, { fill: typeColour(move.type), radius: 2 });
        const right = move ? (move.category === 'Status' ? 'Status' : `${move.basePower} pow`) : '';
        const accuracy = move ? (move.accuracy ? `${move.accuracy}%` : '—') : '';
        label(ctx, name, box.x + 18, box.y + 22, { size: 17, bold: true }, p.ink, { maxWidth: box.w - 110 });
        if (move) moveKind(ctx, move.type, move.category, box.x + 18, box.y + 44);
        label(ctx, right, box.x + box.w - 14, box.y + 22, { size: 12 }, p.muted, { align: 'right', maxWidth: 80 });
        label(ctx, accuracy, box.x + box.w - 14, box.y + 44, { size: 12 }, p.muted, { align: 'right', maxWidth: 80 });
      });
      y += box.h + 8;
    });
    return y;
  }

  /** The points left and the nature, then a slider for each stat. Returns the bottom. */
  private drawStats(ctx: UiContext, pokemon: PokemonSet, top: number): number {
    const p = ctx.palette;
    const used = totalStatPoints(pokemon.evs);
    const total = { x: MARGIN, y: top, w: STAGE.w - MARGIN * 2, h: 64 };
    card(ctx, total, false);
    const natureW = 128;
    const barW = total.w - 24 - natureW - 12;
    label(ctx, 'Stat points', total.x + 12, total.y + 20, { size: 13 }, p.muted); // fits: fixed
    const usedX = total.x + 12 + ctx.text.measure('Stat points', { size: 13 }) + 8;
    label(ctx, `${used} / ${MAX_TOTAL_STAT_POINTS}`, usedX, total.y + 20, { size: 16, bold: true }, p.ink, { fast: true }); // fits: a number
    ctx.renderer.rect(total.x + 12, total.y + 40, barW, 8, { fill: p.segmentFree, radius: 4 });
    if (used) ctx.renderer.rect(total.x + 12, total.y + 40, Math.max(8, (barW * Math.min(used, MAX_TOTAL_STAT_POINTS)) / MAX_TOTAL_STAT_POINTS), 8, { fill: p.accent, radius: 4 });
    const natureBox = { x: total.x + total.w - 12 - natureW, y: total.y + 10, w: natureW, h: 44 };
    const natureFocused = this.control(ctx, 'nature', natureBox, () => this.openPicker('nature'));
    pressed(ctx, 'nature', natureBox, () => {
      ctx.renderer.rect(natureBox.x, natureBox.y, natureBox.w, natureBox.h, { fill: p.select, stroke: natureFocused ? p.focus : undefined, border: natureFocused ? 3 : 0, radius: 14 });
      label(ctx, 'Nature', natureBox.x + 10, natureBox.y + 13, { size: 11 }, p.muted); // fits: fixed
      label(ctx, `${pokemon.nature || 'Serious'} ▾`, natureBox.x + 10, natureBox.y + 30, { size: 14, bold: true }, p.ink, { maxWidth: natureBox.w - 16 });
    });

    const species = this.choosers.mega() ?? this.choosers.species();
    const nature = NATURES.find((n) => n.name === pokemon.nature);
    let y = total.y + total.h + 10;
    for (const stat of STAT_IDS) {
      const box = { x: MARGIN, y, w: STAGE.w - MARGIN * 2, h: 56 };
      card(ctx, box, false);
      const points = pokemon.evs[stat] ?? 0;
      const base = species?.baseStats[stat] ?? 0;
      const mark = nature?.plus === stat ? ' ▲' : nature?.minus === stat ? ' ▼' : '';
      label(ctx, `${STAT_FULL[stat]}${mark}`, box.x + 12, box.y + 20, { size: 14, bold: true }, nature?.plus === stat ? p.danger : nature?.minus === stat ? p.lowered : p.ink, { maxWidth: 80 });
      label(ctx, `base ${base}`, box.x + 12, box.y + 39, { size: 11 }, p.muted, { maxWidth: 80 });
      const track = { x: box.x + 96, y: box.y + 6, w: box.w - 96 - 92, h: 44 };
      const id = `slider-${stat}`;
      const focused = this.control(
        ctx,
        id,
        track,
        () => this.tapAt && this.setPointsAt(stat, track, this.tapAt.x),
        (direction) => (direction === 'left' || direction === 'right' ? (this.setPoints(stat, points + (direction === 'right' ? 1 : -1)), true) : false),
      );
      this.sliders.push({ stat, ...track });
      this.drawSlider(ctx, track, points, focused);
      label(ctx, String(points), box.x + box.w - 56, box.y + box.h / 2, { size: 14, bold: true }, p.accentText, { align: 'right', fast: true }); // fits: a number
      label(ctx, String(calcStat(stat, base, points, pokemon.nature)), box.x + box.w - 12, box.y + box.h / 2, { size: 18, bold: true }, p.ink, { align: 'right', fast: true }); // fits: a number
      y += box.h + 6;
    }
    label(ctx, 'Drag a slider, or tap where on it. Level 50.', MARGIN + 2, y + 10, { size: 12 }, p.muted, { maxWidth: STAGE.w - MARGIN * 2 });
    return y + 20;
  }

  private drawSlider(ctx: UiContext, track: Box, points: number, focused: boolean): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    const cy = track.y + track.h / 2;
    const travel = track.w - SLIDER_THUMB;
    const thumbX = track.x + (travel * points) / MAX_STAT_POINTS;
    renderer.rect(track.x, cy - 4, track.w, 8, { fill: p.segmentFree, radius: 4 });
    renderer.rect(track.x, cy - 4, thumbX - track.x + SLIDER_THUMB / 2, 8, { fill: p.accent, radius: 4 });
    renderer.rect(thumbX, cy - SLIDER_THUMB / 2 + 3, SLIDER_THUMB, SLIDER_THUMB, { fill: VIVID.accentShadow, radius: SLIDER_THUMB / 2 });
    renderer.rect(thumbX, cy - SLIDER_THUMB / 2, SLIDER_THUMB, SLIDER_THUMB, { fill: WHITE, stroke: focused ? p.focus : p.accent, border: 3, radius: SLIDER_THUMB / 2 });
  }

  // ---------------------------------------------------------------- input

  private drag(dx: number, dy: number, ended: boolean, x: number, y: number): void {
    if (!this.dragging) {
      // Decided where the finger started.
      const startX = x - dx;
      const startY = y - dy;
      if (this.picking()) this.dragging = 'sheet';
      else this.dragging = this.sliders.find((s) => startX >= s.x - 8 && startX < s.x + s.w + 8 && startY >= s.y && startY < s.y + s.h)?.stat ?? 'scroll';
    }
    const what = this.dragging;
    if (what === 'sheet') this.sheet.drag(dy, ended);
    else if (what === 'scroll') this.scroller.drag(dy, ended);
    else if (!ended) {
      const track = this.sliders.find((s) => s.stat === what);
      if (track) this.setPointsAt(what, track, x);
    }
    if (ended) this.dragging = null;
  }

  /** A stat's points from where on its slider the finger is. */
  private setPointsAt(stat: StatId, track: Box, x: number): void {
    const travel = track.w - SLIDER_THUMB;
    this.setPoints(stat, Math.round(((x - track.x - SLIDER_THUMB / 2) / travel) * MAX_STAT_POINTS));
  }

  /** A stat's points, as far as the 32 a stat and the 66 in all allow. */
  private setPoints(stat: StatId, points: number): void {
    const pokemon = this.pokemon();
    if (!pokemon) return;
    const others = totalStatPoints(pokemon.evs) - (pokemon.evs[stat] ?? 0);
    const value = Math.max(0, Math.min(MAX_STAT_POINTS, MAX_TOTAL_STAT_POINTS - others, points));
    if (value === (pokemon.evs[stat] ?? 0)) return;
    this.update({ evs: { ...pokemon.evs, [stat]: value } });
  }

  // ---------------------------------------------------------------- picking

  private openPicker(picking: Exclude<Picking, null>): void {
    if (DeviceKeyboard.open) DeviceKeyboard.stop();
    this.picking.set(picking);
    this.sheetFilter.set(0);
    this.query.set('');
    this.sheet.reset();
  }

  private closeSheet(): void {
    if (DeviceKeyboard.open) DeviceKeyboard.stop();
    this.picking.set(null);
  }

  /** The search field tapped: the device's keyboard types in it. */
  private search(): void {
    this.typing.set(true);
    DeviceKeyboard.start({
      value: this.query(),
      maxLength: MAX_QUERY_LENGTH,
      enter: 'search',
      input: (value) => {
        this.query.set(value);
        this.sheet.reset();
      },
      closed: () => this.typing.set(false),
    });
  }

  /** The name field tapped (or Rename chosen): the device's keyboard types the team's new name. */
  private editName(): void {
    this.typing.set(true);
    DeviceKeyboard.start({
      value: this.nameDraft(),
      maxLength: MAX_TEAM_NAME_LENGTH,
      enter: 'done',
      input: (value) => this.nameDraft.set(value),
      submit: () => this.saveName(),
      closed: () => this.typing.set(false),
    });
  }

  private saveName(): void {
    const team = this.team();
    const name = this.nameDraft().trim();
    if (team && name) this.store.rename(team.id, name);
    this.closeSheet();
  }

  private sheetSpec(): SheetSpec {
    const picking = this.picking();
    const pokemon = this.pokemon();
    const who = pokemon?.species || `Slot ${this.slot() + 1}`;
    const close = () => this.closeSheet();
    const team = this.team();
    if (picking === 'menu' || picking === 'format' || picking === 'rename' || picking === 'remove' || picking === 'delete') {
      return { ...this.teamSheet(picking, team?.name ?? '', pokemon), close };
    }
    if (picking === 'nature') {
      return {
        subtitle: who,
        title: 'Nature',
        rows: this.sheetRows(),
        selectedId: pokemon?.nature ?? '',
        filters: [],
        filter: 0,
        setFilter: () => undefined,
        pick: (id) => {
          this.update({ nature: id });
          close();
        },
        close,
      };
    }
    const spec = this.choosers.spec();
    return {
      subtitle: who,
      title: spec?.title ?? '',
      rows: this.sheetRows(),
      selectedId: spec?.selectedId ?? '',
      filters: spec?.filters.map((filter) => filter.name) ?? [],
      filter: this.sheetFilter(),
      setFilter: (index) => {
        this.sheetFilter.set(index);
        this.sheet.reset();
      },
      pick: (id) => this.pick(id),
      close,
      field: spec?.searchable
        ? { value: this.query(), placeholder: spec.rows === 'species' ? 'Name, ability or move' : 'Search', typing: this.typing(), edit: () => this.search(), search: true }
        : undefined,
    };
  }

  /** The team's own sheets: its menu, its format, its name, and the two that ask first. */
  private teamSheet(picking: 'menu' | 'format' | 'rename' | 'remove' | 'delete', name: string, pokemon: PokemonSet | undefined): Omit<SheetSpec, 'close'> {
    const team = this.team();
    const none = { selectedId: '', filters: [], filter: 0, setFilter: () => undefined };
    if (picking === 'format') {
      return {
        ...none,
        subtitle: name,
        title: 'Format',
        rows: TEAM_FORMATS.map((format) => ({ id: format.id, name: shortFormat(format.id) })),
        selectedId: team?.format ?? '',
        pick: (id) => {
          if (team) this.store.setFormat(team.id, id);
          this.closeSheet();
        },
      };
    }
    if (picking === 'rename') {
      return {
        ...none,
        subtitle: name,
        title: 'Rename team',
        rows: [{ id: 'save', name: 'Save' }],
        pick: () => this.saveName(),
        field: { value: this.nameDraft(), placeholder: 'Team name', typing: this.typing(), edit: () => this.editName() },
      };
    }
    if (picking === 'remove') {
      const species = pokemon?.species ?? '';
      return {
        ...none,
        subtitle: name,
        title: `Remove ${species}?`,
        rows: [
          { id: 'yes', name: `Remove ${species}`, detail: 'Its moves, item and stats go with it', danger: true },
          { id: 'no', name: 'Cancel' },
        ],
        pick: (id) => (id === 'yes' ? this.removePokemon() : this.closeSheet()),
      };
    }
    if (picking === 'delete') {
      return {
        ...none,
        subtitle: name,
        title: 'Delete this team?',
        rows: [
          { id: 'yes', name: 'Delete team', detail: `${team?.sets.length ?? 0} Pokémon; it can't be undone`, danger: true },
          { id: 'no', name: 'Cancel' },
        ],
        pick: (id) => (id === 'yes' ? this.deleteTeam() : this.closeSheet()),
      };
    }
    const rows: SheetRow[] = [
      { id: 'rename', name: 'Rename team' },
      { id: 'format', name: 'Format', right: team ? shortFormat(team.format) : '' },
      { id: 'favourite', name: team?.favourite ? '★ Favourite' : 'Make favourite', detail: team?.favourite ? 'Tap to stop' : 'The first team chosen for its format' },
    ];
    if (pokemon) rows.push({ id: 'remove', name: `Remove ${pokemon.species}`, danger: true });
    rows.push({ id: 'delete', name: 'Delete team', danger: true });
    return {
      ...none,
      subtitle: name,
      title: 'Team',
      rows,
      pick: (id) => this.menuPick(id),
    };
  }

  private menuPick(id: string): void {
    const team = this.team();
    if (!team) return;
    if (id === 'favourite') {
      this.store.toggleFavourite(team.id);
      this.closeSheet();
    } else if (id === 'rename') {
      this.openPicker('rename');
      this.nameDraft.set(team.name);
      // This tap is the finger's own: the keyboard may open now.
      this.editName();
    } else if (id === 'format' || id === 'remove' || id === 'delete') {
      this.openPicker(id);
    }
  }

  private removePokemon(): void {
    const team = this.team();
    if (!team) return;
    const left = team.sets.length - 1;
    this.store.removePokemon(team.id, this.slot());
    this.slot.set(Math.max(0, Math.min(this.slot(), left - 1)));
    this.scroller.offset = 0;
    this.closeSheet();
  }

  private deleteTeam(): void {
    const team = this.team();
    this.closeSheet();
    if (!team) return;
    this.store.remove(team.id);
    void this.router.navigateByUrl('/teams');
  }

  private pick(id: string): void {
    const field = this.field();
    if (!field) return;
    if (field === 'species') this.pickSpecies(id);
    else this.update(this.choosers.picked(field, id));
    this.closeSheet();
  }

  /** A species, or a Mega: its base species with the Mega Stone (as the console's editor does). */
  private pickSpecies(id: string): void {
    const mega = this.dex.megaById(id);
    const species = this.dex.species(mega?.base ?? id);
    const team = this.team();
    if (!species || !team) return;
    const current = this.pokemon() ?? newPokemon();
    const ability = species.abilities.includes(current.ability) ? current.ability : (species.abilities[0] ?? '');
    const gender = species.gender === 'N' ? '' : species.gender || current.gender;
    const heldStone = this.dex.allMegas.find((m) => m.item === toId(current.item));
    const item = mega ? (this.dex.item(mega.item)?.name ?? mega.item) : heldStone && heldStone.base !== species.id ? '' : current.item;
    const moves = species.name === current.species ? current.moves : [];
    this.store.setPokemon(team.id, Math.min(this.slot(), team.sets.length), { ...current, species: species.name, ability, gender, item, moves });
  }

  private update(changes: Partial<PokemonSet>): void {
    const team = this.team();
    const pokemon = this.pokemon();
    if (team && pokemon) this.store.setPokemon(team.id, this.slot(), { ...pokemon, ...changes });
  }

  private spriteOf(set: PokemonSet): string {
    return this.dex.mega(set.species, set.item)?.sprite ?? spriteId(set.species);
  }

  private typesOf(set: PokemonSet): readonly string[] {
    return this.dex.mega(set.species, set.item)?.types ?? this.dex.species(set.species)?.types ?? speciesInfo(set.species)?.types ?? [];
  }
}

function newPokemon(): PokemonSet {
  return { name: '', species: '', item: '', ability: '', gender: '', shiny: false, evs: {}, nature: 'Serious', moves: [] };
}

/** A white card on a soft shadow (outlined in the focus colour while focused). */
function card(ctx: UiContext, box: Box, focused: boolean, radius = 16): void {
  const p = ctx.palette;
  ctx.renderer.rect(box.x, box.y + 3, box.w, box.h, { fill: VIVID.cardShadow, radius, softness: 10 });
  ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.panel, stroke: focused ? p.focus : undefined, border: focused ? 3 : 0, radius });
}
