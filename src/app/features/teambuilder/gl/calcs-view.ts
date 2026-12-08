import { inject } from '@angular/core';
import { ROLE_KEYS } from '@core/input/console-keys';
import { ChampionsDex, DexMega, DexSpecies } from '@core/dex/champions-dex';
import { CanvasFocus } from '@core/gl/canvas-ui';
import { GlDiagnostics } from '@core/gl/gl-diagnostics';
import { Rgba, rgba, withAlpha } from '@core/gl/gl-renderer';
import { ImagePriority } from '@core/gl/sprite-bitmaps';
import { Box, UiContext, label, pressIn, pressed } from '@core/gl/ui/retro-kit';
import { menuFocus } from '@core/gl/ui/menu-kit';
import { CalcMode, CalcState } from '@features/teambuilder/calc/calc-state';
import { BattleForme, CalcBoosts, CalcField, CalcSide, CalcOutcome, CalcRun, DamageCalc, MoveCalc, percent } from '@features/teambuilder/calc/damage-calc';
import { RivalSet, RivalSets, spreadText } from '@features/teambuilder/calc/rival-sets';
import { PokemonSet } from '@features/teambuilder/models/team';
import { FieldModal } from './field-modal';
import { RivalEditor } from './rival-editor';
import { RivalPicker } from './rival-picker';
import { EDIT_BODY_BOTTOM, EDIT_BODY_Y, EDIT_RIGHT, EDIT_X, LEFT, RIGHT, TIER_FILL, WHITE, WrapCache, arrow, categoryBadge, keyPill, menuCard, shortcutButton, typePills, typeRgba } from './tb-draw';
import { CATEGORY_ICON_H, CATEGORY_ICON_W } from '@core/gl/ui/category-icons';

export const RIVAL_ID = 'calc-rival';
const EDIT_ID = 'calc-rival-edit';
const MOVE_PREFIX = 'calc-move-';
const FORME_PREFIX = 'calc-forme-';
/** A variable move's variant chooser (◀ 4 hits ▶), after its pill in place of the tag. */
const VARIANT_W = 128;
/** The two Pokémon's panels with who attacks between them, the moves' card under them, and the detail box. */
const PANEL_W = 516;
const PANEL_H = 216;
const PAD = 4;
const ROW_H = 49;
const ROWS = { x: EDIT_X, y: EDIT_BODY_Y + PANEL_H + 12, w: EDIT_RIGHT - EDIT_X, h: 4 * ROW_H + PAD * 2 };
const DETAIL_Y = ROWS.y + ROWS.h + 10;
/** A panel's text, beside its sprite. */
const TEXT_X = 128;
/** A move row: the move's pill (its category inside), what's flagged beside it, and the damage's numbers after the bar. */
const NAME_W = 330;
const TAG_W = 92;
const PERCENT_W = 180;
const KO_W = 132;
/** The rival's Edit button. */
const EDIT_W = 92;
/** The stage chips, in the order they're drawn (the Speed after everything ends the row). */
const STAGE_CHIPS: readonly (readonly [keyof CalcBoosts, string])[] = [
  ['atk', 'Atk'],
  ['def', 'Def'],
  ['spa', 'SpA'],
  ['spd', 'SpD'],
  ['spe', 'Spe'],
];
const SIDE_EFFECTS: readonly (readonly [keyof CalcSide, string])[] = [
  ['tailwind', 'Tailwind'],
  ['helpingHand', 'Helping Hand'],
  ['reflect', 'Reflect'],
  ['lightScreen', 'Light Screen'],
  ['auroraVeil', 'Aurora Veil'],
  ['friendGuard', 'Friend Guard'],
];
/** Where a rival's set comes from. */
const SOURCES: Readonly<Record<RivalSet['source'], string>> = { common: 'common set', team: 'your team', custom: 'your edit', preset: 'generic spread' };
/** The species the tab starts on: the format's most used Pokémon. */
const FIRST_RIVAL = 'Incineroar';
const HP_GREEN: Rgba = rgba('#4cd07d');
const HP_YELLOW: Rgba = rgba('#e8c547');
const HP_RED: Rgba = rgba('#ef5350');
/** The 2HKO badge's text on its fixed orange, in every theme. */
const KO_DARK_INK: Rgba = rgba('#0b1016');

/** What the tab needs from the editor: the Pokémon being edited and its team's format. */
export interface CalcsModel {
  set: PokemonSet;
  format: string;
}

/**
 * The Calcs tab, the whole page wide: your Pokémon and the rival face to face, each as it battles on
 * this field (its HP, stages, Speed and what's up on its side), and between them who attacks (a tap or
 * ROLE_KEYS.calcsSwap swaps them). Under them, a row per move of the one attacking, worked out by
 * @smogon/calc (the damage as a bar of the target's HP, its range, how many hits it takes), and the
 * focused move's full calc at the bottom. A on the rival picks another from a list; left/right go
 * through its sets: the format's common ones, your teams' and generic spreads.
 * ROLE_KEYS.calcsField opens the field; ROLE_KEYS.editRival edits the rival's set (RivalEditor), which
 * then takes the tab's place.
 */
export class CalcsView {
  private readonly dex = inject(ChampionsDex);
  private readonly state = inject(CalcState);
  private readonly calc = inject(DamageCalc);
  private readonly sets = inject(RivalSets);
  private readonly diagnostics = inject(GlDiagnostics);
  private readonly picker: RivalPicker;
  private readonly field: FieldModal;
  /** The rival's set being edited (R3). */
  readonly editor: RivalEditor;
  private readonly wraps = new WrapCache();

  /** The team's format, for the forme chips (the field is made for it). */
  private format = '';
  /** The last outcome and what it was worked out from (frames are many, changes few). */
  private memo: { set: PokemonSet; rival: RivalSet; mode: CalcMode; field: CalcField; run: CalcRun; done: boolean; stepped: number } | null = null;

  constructor(private readonly focus: CanvasFocus) {
    this.picker = new RivalPicker(focus);
    this.field = new FieldModal(focus);
    this.editor = new RivalEditor(focus);
  }

  /** The rival list or the field is open, or the rival is edited (they keep the d-pad, A and B). */
  get isOpen(): boolean {
    return this.picker.isOpen || this.field.isOpen || this.editor.isOpen;
  }

  get isEditing(): boolean {
    return this.editor.isOpen;
  }

  get isPicking(): boolean {
    return this.picker.isOpen;
  }

  /** What A does in the rival picker. */
  get pickerAction(): string {
    return this.picker.action;
  }

  get fieldOpen(): boolean {
    return this.field.isOpen;
  }

  /** Whether the rival's card has the focus (A picks another, left/right its sets). */
  get onRival(): boolean {
    return this.focus.focused === RIVAL_ID;
  }

  /** Whether a variable move's row has the focus (left/right: its variant). */
  get onVariableMove(): boolean {
    const id = this.focus.focused ?? '';
    return id.startsWith(MOVE_PREFIX) && !!this.memo?.run.outcome.moves[Number(id.slice(MOVE_PREFIX.length))]?.variant;
  }

  /** Whether a forme chip has the focus (A: the next forme). */
  get onForme(): boolean {
    return (this.focus.focused ?? '').startsWith(FORME_PREFIX);
  }

  /** The rival's card. */
  focusFirst(): void {
    this.focus.focus(RIVAL_ID);
  }

  /** B: closes the list, the field or the editing (a step at a time); false when none is open. */
  back(): boolean {
    if (this.editor.isOpen) {
      if (!this.editor.back()) this.focus.focus(RIVAL_ID);
      return true;
    }
    if (this.field.isOpen) {
      this.closeField();
      return true;
    }
    if (this.picker.isOpen) {
      this.closePicker();
      return true;
    }
    return false;
  }

  /** ZR: the other way round (your moves on the rival, or the rival's on yours). */
  swap(): boolean {
    if (this.isOpen) return false;
    this.state.mode.update((mode) => (mode === 'attack' ? 'defend' : 'attack'));
    return true;
  }

  /** ZL: the field (or, while it's open, the field as it starts); while editing, the editor's. */
  pressField(format: string): boolean {
    if (this.editor.isOpen) return this.editor.pressClear();
    if (this.picker.isOpen) return false;
    if (this.field.isOpen) {
      this.state.reset(format);
      return true;
    }
    this.state.fieldFor(format);
    this.field.open();
    return true;
  }

  /** L/R while the rival list or the field is open: the list's filters, or the focused row's value. */
  pressLR(by: 1 | -1): boolean {
    if (this.editor.isOpen) return this.editor.pressLR(by);
    if (this.field.isOpen) {
      this.field.step(by);
      return true;
    }
    if (!this.picker.isOpen) return false;
    this.picker.stepFilter(by);
    return true;
  }

  /** Search (ROLE_KEYS.search): the rival list's or an edited list's. */
  pressSearch(): boolean {
    if (this.editor.isOpen) return this.editor.pressSearch();
    if (this.field.isOpen || !this.picker.isOpen) return false;
    this.picker.openSearch();
    return true;
  }

  /** Edit the rival (ROLE_KEYS.editRival), from the Calcs page itself. */
  pressEditRival(): boolean {
    if (this.editor.isOpen || this.field.isOpen || this.picker.isOpen) return false;
    return this.edit();
  }

  /** Starts editing the rival's set. */
  private edit(): boolean {
    if (!this.state.rival()) return false;
    this.editor.open();
    return true;
  }

  /** Home/End in the rival list. */
  jump(to: 'first' | 'last'): boolean {
    if (this.editor.isOpen) return this.editor.jump(to);
    if (!this.picker.isOpen) return false;
    this.picker.jump(to);
    return true;
  }

  /** "Doubles · Rain (Drizzle) · Reflect": the field as the header sums it up. */
  fieldSummary(format: string): string {
    const field = this.state.fieldFor(format);
    const outcome = this.memo?.run.outcome;
    const target = this.state.mode() === 'attack' ? field.rival : field.yours;
    const parts = [field.doubles ? 'Doubles' : 'Singles'];
    const weather = outcome?.weather;
    const terrain = outcome?.terrain;
    if (weather) parts.push(weather.source ? `${weather.value} (${weather.source.split("'s ")[1]})` : weather.value);
    if (terrain) parts.push(terrain.source ? `${terrain.value} (${terrain.source.split("'s ")[1]})` : `${terrain.value} Terrain`);
    if (target.reflect) parts.push('Reflect');
    if (target.lightScreen) parts.push('Light Screen');
    if (target.auroraVeil) parts.push('Aurora Veil');
    if (field.crit) parts.push('Critical hit');
    if (parts.length === 1) parts.push('no weather');
    return parts.join(' · ');
  }

  draw(ctx: UiContext, model: CalcsModel): void {
    if (this.editor.isOpen) {
      this.editor.draw(ctx);
      return;
    }
    const field = this.state.fieldFor(model.format);
    const rival = this.rival();
    const mode = this.state.mode();
    const outcome = rival ? this.outcome(model.set, rival, mode, field, ctx.now) : null;
    this.format = model.format;
    this.drawYours(ctx, model.set, mode, field, outcome);
    this.drawCentre(ctx, mode, outcome);
    this.drawRival(ctx, rival, mode, field, outcome);
    this.drawMoves(ctx, rival, mode, outcome);
    this.drawDetail(ctx, rival, mode, outcome);
    if (this.field.isOpen) {
      const shown = (set: PokemonSet, side: 'yours' | 'rival') => {
        const form = this.form(set, side, mode);
        return { name: set.name || form.name, sprite: form.sprite };
      };
      this.field.draw(ctx, { field, mode, yours: shown(model.set, 'yours'), rival: rival && shown(rival.set, 'rival'), outcome, change: (f) => this.state.update(f), close: () => this.closeField() });
    }
    if (this.picker.isOpen) this.picker.draw(ctx, rival, (set) => this.pick(set), () => this.closePicker());
  }

  /** The rival, the format's most used Pokémon to start with. */
  private rival(): RivalSet | null {
    let rival = this.state.rival();
    if (!rival) {
      rival = this.sets.firstSet(FIRST_RIVAL) ?? null;
      if (rival) this.state.rival.set(rival);
    }
    return rival;
  }

  /**
   * The outcome, its next pending move worked out once a frame: a frame
   * for all four took up to 77 ms on the console.
   */
  private outcome(set: PokemonSet, rival: RivalSet, mode: CalcMode, field: CalcField, now: number): CalcOutcome {
    const started = performance.now();
    let memo = this.memo;
    if (!memo || memo.set !== set || memo.rival !== rival || memo.mode !== mode || memo.field !== field) {
      const run = mode === 'attack' ? this.calc.begin(set, rival.set, 'yours', field) : this.calc.begin(rival.set, set, 'rival', field);
      // Until a move is worked out again, the last numbers for it stay (a stage or the field changed): no rows blinking.
      const before = memo?.run.outcome.moves ?? [];
      run.outcome.moves.forEach((move, i) => {
        if (before[i]?.move === move.move && before[i].kind !== 'pending') run.outcome.moves[i] = before[i];
      });
      // Setting it up is a frame's share already: its first move in the next one.
      memo = this.memo = { set, rival, mode, field, run, done: false, stepped: now };
      this.diagnostics.record('calc', performance.now() - started);
    } else if (!memo.done && memo.stepped !== now) {
      memo.stepped = now;
      memo.done = !memo.run.step();
      this.diagnostics.record('calc', performance.now() - started);
    }
    return memo.run.outcome;
  }

  // ---------------------------------------------------------------- face to face

  /** A panel's card, its inner edge marked when its Pokémon is the one attacking, and the sprite on it. */
  private drawPanel(ctx: UiContext, box: Box, form: { sprite: string } | undefined, attacks: Rgba | null, focused: boolean): void {
    const p = ctx.palette;
    menuCard(ctx, box);
    if (focused) ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.select, radius: 18 });
    else ctx.renderer.rect(box.x + 1, box.y + 1, box.w - 2, box.h - 2, { fill: withAlpha(p.hero, 0.7), fillEnd: withAlpha(p.hero, 0), radius: 17 });
    if (attacks) ctx.renderer.rect(box.x === EDIT_X ? box.x + box.w - 10 : box.x + 5, box.y + 20, 5, box.h - 40, { fill: attacks, radius: 2.5 });
    const sprite = form?.sprite ? ctx.images.sprite(form.sprite, false, ImagePriority.Screen) : null;
    if (sprite) ctx.renderer.rect(box.x + 16, box.y + 8, 104, 104, { fill: WHITE, texture: sprite });
  }

  /** Its name, and its types ending the line. */
  private drawName(ctx: UiContext, box: Box, name: string, types: readonly string[]): void {
    const left = box.x + TEXT_X;
    const typesX = box.x + box.w - 18 - (types.length * 76 - 6);
    const width = typesX - 12 - left;
    label(ctx, name, left, box.y + 26, { size: 25, bold: true }, ctx.palette.ink, { maxWidth: width, minSize: 17 });
    typePills(ctx, types, typesX, box.y + 14, 70, 76, 24, 14);
  }

  /** "[icon] Sitrus Berry · Careful · Intimidate" */
  private drawCarried(ctx: UiContext, set: PokemonSet, ability: string, x: number, cy: number, maxWidth: number, color: Rgba): void {
    const item = set.item ? this.dex.item(set.item) : undefined;
    if (item) ctx.images.drawItem(item.id, x, cy - 12, 24);
    const inset = item ? 30 : 0;
    label(ctx, [set.item || 'No item', set.nature, ability].filter(Boolean).join(' · '), x + inset, cy, { size: 17 }, color, { maxWidth: maxWidth - inset });
  }

  /** Your Pokémon, on the left. */
  private drawYours(ctx: UiContext, set: PokemonSet, mode: CalcMode, field: CalcField, outcome: CalcOutcome | null): void {
    const p = ctx.palette;
    const box = { x: EDIT_X, y: EDIT_BODY_Y, w: PANEL_W, h: PANEL_H };
    const form = this.form(set, 'yours', mode);
    this.drawPanel(ctx, box, form, mode === 'attack' ? p.accent : null, false);
    this.drawName(ctx, box, set.name || form.name, form.types);
    this.drawFormeChip(ctx, box, set, 'yours', form.forme);
    const left = box.x + TEXT_X;
    const width = box.x + box.w - 18 - left;
    this.drawCarried(ctx, set, form.ability, left, box.y + 66, width, p.ink);
    label(ctx, spreadText(set), left, box.y + 98, { size: 17 }, p.muted, { maxWidth: width });
    drawBattleState(ctx, box, field.yours, battleState(field, outcome, mode, 'yours'));
  }

  /** Who attacks, which way, who moves first, and the swap. */
  private drawCentre(ctx: UiContext, mode: CalcMode, outcome: CalcOutcome | null): void {
    const p = ctx.palette;
    const cx = (EDIT_X + EDIT_RIGHT) / 2;
    const y = EDIT_BODY_Y;
    const attack = mode === 'attack';
    const color = attack ? p.accentText : p.danger;
    arrow(ctx, attack ? RIGHT : LEFT, cx - 12, y + 12, 6, color);
    label(ctx, attack ? 'You attack' : 'They attack', cx, y + 76, { size: 20, bold: true }, p.ink, { align: 'center', maxWidth: 170 });
    if (outcome) this.drawVerdict(ctx, outcome, mode, cx, y + 113);
    // A tap leaves the focus where it was: the same move row, of the other one now.
    const box = { x: cx - 64, y: y + 148, w: 128, h: 46 };
    const focused = ctx.focus.control({ id: 'calcs-swap', ...box, skip: true, keepFocus: true, accept: () => this.swap() });
    pressed(ctx, 'calcs-swap', box, () => {
      ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: focused ? p.select : p.panel, stroke: p.rim, border: 1, radius: 23 });
      const keyW = keyPill(ctx, ROLE_KEYS.calcsSwap.label, box.x + 14, box.y + 23);
      label(ctx, 'Swap', box.x + 24 + keyW, box.y + 23, { size: 18, bold: true }, p.ink, { maxWidth: box.w - keyW - 34 });
    });
  }

  /** The rival, on the right: A picks another, left/right its sets. */
  private drawRival(ctx: UiContext, rival: RivalSet | null, mode: CalcMode, field: CalcField, outcome: CalcOutcome | null): void {
    const p = ctx.palette;
    const box = { x: EDIT_RIGHT - PANEL_W, y: EDIT_BODY_Y, w: PANEL_W, h: PANEL_H };
    const focused = ctx.focus.control({
      id: RIVAL_ID,
      ...box,
      accept: () => this.openPicker(),
      move: (direction) => (direction === 'left' || direction === 'right' ? (this.stepSet(direction === 'left' ? -1 : 1), true) : false),
    });
    const form = rival ? this.form(rival.set, 'rival', mode) : undefined;
    // The card sinks for A (another rival) or a tap on its set's arrows.
    const release = pressIn(ctx, [RIVAL_ID, `${RIVAL_ID}-less`, `${RIVAL_ID}-more`], box);
    this.drawPanel(ctx, box, form, mode === 'defend' ? p.danger : null, focused);
    if (focused) menuFocus(ctx, box, 18);
    if (!rival || !form) {
      label(ctx, 'A: choose a rival', box.x + 24, box.y + box.h / 2, { size: 24, bold: true }, p.muted);
      release();
      return;
    }
    this.drawName(ctx, box, rival.set.name || form.name, form.types);
    this.drawFormeChip(ctx, box, rival.set, 'rival', form.forme);

    // Its set's title (left/right), which one it is, and Edit (ROLE_KEYS.editRival) ending the line.
    const left = box.x + TEXT_X;
    const setY = box.y + 61;
    const sets = this.sets.setsFor(rival.species);
    const index = sets.findIndex((set) => set.id === rival.id);
    const editBox = { x: box.x + box.w - 18 - EDIT_W, y: setY - 18, w: EDIT_W, h: 36 };
    shortcutButton(ctx, EDIT_ID, editBox, ROLE_KEYS.editRival.label, 'Edit', { size: 17, accept: () => this.edit() });
    arrow(ctx, LEFT, left, setY - 7, 2, p.accentText);
    const titleW = label(ctx, rival.title, left + 20, setY, { size: 19, bold: true }, p.ink, { maxWidth: editBox.x - 28 - (left + 20) });
    arrow(ctx, RIGHT, left + 28 + titleW, setY - 7, 2, p.accentText);
    // For a finger: each arrow, the set before or after (the d-pad's left and right on the card).
    if (sets.length > 1) {
      ctx.focus.control({ id: `${RIVAL_ID}-less`, x: left - 18, y: setY - 22, w: 44, h: 44, skip: true, keepFocus: true, accept: () => this.stepSet(-1) });
      ctx.focus.control({ id: `${RIVAL_ID}-more`, x: left + 14 + titleW, y: setY - 22, w: 44, h: 44, skip: true, keepFocus: true, accept: () => this.stepSet(1) });
    }

    // What it carries; under it its points, and which of its sets it is.
    const right = box.x + box.w - 18;
    this.drawCarried(ctx, rival.set, form.ability, left, box.y + 91, right - left, p.ink);
    const whichW = label(ctx, `Set ${index + 1} of ${sets.length}`, right, box.y + 117, { size: 16 }, p.muted, { align: 'right', fast: true }); // fits: a counter
    label(ctx, spreadText(rival.set), left, box.y + 117, { size: 16 }, p.muted, { maxWidth: right - whichW - 12 - left });
    drawBattleState(ctx, box, field.rival, battleState(field, outcome, mode, 'rival'));
    release();
  }

  /**
   * "You first" as a pill: the faster one on this field (Choice Scarf, Swift Swim in rain,
   * Tailwind…), the slower one under Trick Room.
   */
  private drawVerdict(ctx: UiContext, outcome: CalcOutcome, mode: CalcMode, cx: number, cy: number): void {
    const p = ctx.palette;
    const yours = mode === 'attack' ? outcome.speed.attacker : outcome.speed.target;
    const its = mode === 'attack' ? outcome.speed.target : outcome.speed.attacker;
    const room = outcome.speed.trickRoom;
    const youFirst = room ? yours < its : yours > its;
    const verdict = (yours === its ? 'Speed tie' : youFirst ? 'You first' : 'It first') + (room ? ' · TR' : '');
    const color = yours === its ? p.muted : youFirst ? p.accentText : p.danger;
    const style = { size: 16, bold: true };
    const w = ctx.text.measure(verdict, style) + 28;
    ctx.renderer.rect(cx - w / 2, cy - 15, w, 30, { fill: p.panel, stroke: color, radius: 15, border: 2 });
    label(ctx, verdict, cx, cy, style, color, { align: 'center' }); // fits: the pill is as wide as its text
  }

  /** Left/right on the rival's card: its previous or next set. */
  private stepSet(by: 1 | -1): void {
    const rival = this.state.rival();
    if (!rival) return;
    const sets = this.sets.setsFor(rival.species);
    const index = sets.findIndex((set) => set.id === rival.id);
    const next = sets[(index + by + sets.length) % sets.length];
    if (next) this.state.rival.set(next);
  }

  // ---------------------------------------------------------------- the moves

  private drawMoves(ctx: UiContext, rival: RivalSet | null, mode: CalcMode, outcome: CalcOutcome | null): void {
    const p = ctx.palette;
    const moves = outcome?.moves ?? [];
    menuCard(ctx, ROWS);
    if (rival && moves.length === 0) {
      const text =
        mode === 'attack'
          ? 'Your Pokémon has no moves yet: give it some on the Details tab.'
          : `This ${rival.source === 'preset' ? 'generic spread' : 'set'} has no moves. ${ROLE_KEYS.editRival.label} edits it and gives it some; left/right on the rival's card: a common set or one of your teams' has them.`;
      this.wraps.draw(ctx, text, ROWS.x + 24, ROWS.y + 20, ROWS.w - 48, 30, { size: 20 }, p.muted, 4);
      return;
    }
    moves.forEach((move, i) => {
      const box = { x: ROWS.x + PAD, y: ROWS.y + PAD + i * ROW_H, w: ROWS.w - PAD * 2, h: ROW_H };
      if (i) ctx.renderer.rect(box.x + 16, box.y, box.w - 32, 1, { fill: p.rim });
      const variant = move.variant;
      const step = (by: 1 | -1) => variant && this.state.setVariant(move.move, (variant.index + by + variant.count) % variant.count);
      const focused = ctx.focus.control({
        id: `${MOVE_PREFIX}${i}`,
        ...box,
        accept: () => undefined,
        // A variable move's left/right: its variant (the hits, ×2…).
        move: (direction) => (variant && (direction === 'left' || direction === 'right') ? (step(direction === 'left' ? -1 : 1), true) : false),
      });
      this.drawMove(ctx, box, move, focused, step);
    });
  }

  private drawMove(ctx: UiContext, box: Box, move: MoveCalc, focused: boolean, step: (by: 1 | -1) => void): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    if (focused) {
      renderer.rect(box.x, box.y, box.w, box.h, { fill: p.select, radius: 14 });
      menuFocus(ctx, box, 14);
    }
    const cy = box.y + box.h / 2;
    // The move on its type's colour, its category inside on the right, edged in white to stand out (a long name gets an ellipsis).
    const pill = { x: box.x + 8, y: box.y + 5, w: NAME_W, h: box.h - 10 };
    const iconX = pill.x + pill.w - 10 - CATEGORY_ICON_W;
    renderer.rect(pill.x, pill.y, pill.w, pill.h, { fill: typeRgba(move.type) ?? p.rim, radius: 12 });
    label(ctx, move.move, pill.x + 16, cy, { size: 20 }, WHITE, { maxWidth: iconX - 10 - (pill.x + 16) });
    renderer.rect(iconX - 2, cy - CATEGORY_ICON_H / 2 - 2, CATEGORY_ICON_W + 4, CATEGORY_ICON_H + 4, { fill: WHITE, radius: 6 });
    categoryBadge(ctx, move.category, iconX, cy);
    let x = pill.x + pill.w + 14;
    if (move.variant) {
      this.drawVariant(ctx, { x, y: cy - 17, w: VARIANT_W - 14, h: 34 }, move, focused, step);
      x += VARIANT_W;
    } else {
      label(ctx, moveTag(move), x, cy, { size: 16 }, p.muted, { maxWidth: TAG_W - 8 });
      x += TAG_W;
    }

    const koX = box.x + box.w - 10 - KO_W;
    const textRight = koX - 14;
    if (move.kind !== 'damage') {
      const text =
        move.kind === 'pending' ? '…' : move.kind === 'status' ? 'No damage' : move.kind === 'immune' ? "It doesn't affect the target" : 'Not in the calc';
      label(ctx, text, x, cy, { size: 18 }, p.muted);
      return;
    }

    // The damage as a bar of the target's HP: up to the lowest roll solid, to the highest lighter.
    const barW = textRight - PERCENT_W - x;
    const bar = { x, y: cy - 10, w: barW, h: 20 };
    const fill = koFill(ctx, move);
    renderer.rect(bar.x, bar.y, bar.w, bar.h, { fill: p.rim, radius: 10 });
    const minW = (bar.w * Math.min(100, move.minPercent)) / 100;
    const maxW = (bar.w * Math.min(100, move.maxPercent)) / 100;
    if (maxW > minW) renderer.rect(bar.x, bar.y, Math.max(maxW, 4), bar.h, { fill: withAlpha(fill, 0.45), radius: Math.min(10, maxW / 2) });
    if (minW > 0) renderer.rect(bar.x, bar.y, minW, bar.h, { fill, radius: Math.min(10, minW / 2) });
    renderer.rect(bar.x + bar.w / 2 - 1, bar.y, 2, bar.h, { fill: p.ink });

    label(ctx, `${percent(move.minPercent)} – ${percent(move.maxPercent)}%`, textRight, cy - 10, { size: 20, bold: true }, p.ink, { align: 'right', fast: true }); // fits: numbers
    label(ctx, `${move.min}–${move.max} HP`, textRight, cy + 13, { size: 15 }, p.muted, { align: 'right', fast: true }); // fits: numbers

    const ko = koBadge(move);
    renderer.rect(koX, cy - 20, KO_W, 40, { fill: ko.tier === 3 ? p.rim : fill, radius: 20 });
    const ink = ko.tier === 3 ? p.ink : ko.tier === 1 ? p.contrast : KO_DARK_INK;
    label(ctx, ko.title, koX + KO_W / 2, cy - 8, { size: 18, bold: true }, ink, { align: 'center' }); // fits: a KO badge's short title
    label(ctx, ko.detail, koX + KO_W / 2, cy + 11, { size: 14 }, ink, { align: 'center', maxWidth: KO_W - 20 });
  }

  /** ◀ 4 hits ▶: a variable move's variant, changed with left/right on its row or a tap on an arrow. */
  private drawVariant(ctx: UiContext, box: Box, move: MoveCalc, focused: boolean, step: (by: 1 | -1) => void): void {
    const p = ctx.palette;
    const cy = box.y + box.h / 2;
    const id = `${MOVE_PREFIX}${move.move}`;
    pressed(ctx, [`${id}-less`, `${id}-more`], box, () => {
      ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.panel, stroke: focused ? p.accent : p.rim, border: focused ? 2 : 1, radius: box.h / 2 });
      arrow(ctx, LEFT, box.x + 10, cy - 7, 2, p.accentText);
      arrow(ctx, RIGHT, box.x + box.w - 18, cy - 7, 2, p.accentText);
      label(ctx, move.variant?.label ?? '', box.x + box.w / 2, cy, { size: 17, bold: true }, p.ink, { align: 'center', maxWidth: box.w - 44, fast: true });
    });
    // For a finger: each half, the variant before or after.
    ctx.focus.control({ id: `${id}-less`, x: box.x - 6, y: box.y - 4, w: box.w / 2 + 6, h: box.h + 8, skip: true, keepFocus: true, accept: () => step(-1) });
    ctx.focus.control({ id: `${id}-more`, x: box.x + box.w / 2, y: box.y - 4, w: box.w / 2 + 6, h: box.h + 8, skip: true, keepFocus: true, accept: () => step(1) });
  }

  // ---------------------------------------------------------------- the detail box

  private drawDetail(ctx: UiContext, rival: RivalSet | null, mode: CalcMode, outcome: CalcOutcome | null): void {
    const p = ctx.palette;
    const box = { x: EDIT_X, y: DETAIL_Y, w: EDIT_RIGHT - EDIT_X, h: EDIT_BODY_BOTTOM - DETAIL_Y };
    menuCard(ctx, box);
    const id = this.focus.focused ?? '';
    const move = id.startsWith(MOVE_PREFIX) ? outcome?.moves[Number(id.slice(MOVE_PREFIX.length))] : undefined;
    const x = box.x + 20;
    const width = box.w - 40;
    const top = box.y + 6;
    const style = { size: 17 };
    if (move?.kind === 'damage') {
      const { desc, notes } = move.detail();
      const text = desc.replace(' -- ', ' — ');
      this.wraps.draw(ctx, text, x, top, width, 20, style, p.ink, 2);
      // The notes take the lines the calc leaves.
      const used = Math.max(1, this.wraps.get(ctx, text, style, width, 2).length);
      if (notes.length) this.wraps.draw(ctx, notes.join(' · '), x, top + used * 20, width, 20, { size: 16 }, p.muted, 3 - used);
      return;
    }
    if (move?.kind === 'pending') return;
    if (move) {
      this.wraps.draw(ctx, move.kind === 'immune' ? `${move.move} has no effect on the target (its type or ability).` : `${move.move} doesn't deal damage.`, x, top, width, 20, style, p.muted, 2);
      return;
    }
    if (!rival) return;
    // On the rival's card: its set's moves, and how to change it.
    const moves = rival.set.moves.length ? rival.set.moves.join(' · ') : 'No moves (a generic spread: it only takes hits)';
    this.wraps.draw(ctx, `${rival.title} (${SOURCES[rival.source]}): ${moves}`, x, top, width, 20, style, p.ink, 2);
    const source = rival.source === 'common' ? ` · Common sets from the ${this.sets.source}` : '';
    label(ctx, `A: another Pokémon · ◀▶: its other sets · ${ROLE_KEYS.editRival.label}: edit this one${source}`, x, box.y + box.h - 18, { size: 16 }, p.muted, { maxWidth: width });
  }

  // ---------------------------------------------------------------- the rival picker

  private openPicker(): void {
    this.picker.open(this.state.rival());
  }

  private pick(set: RivalSet): void {
    this.state.rival.set(set);
    this.closePicker();
  }

  private closeField(): void {
    this.field.close();
    this.focus.focus(RIVAL_ID);
  }

  private closePicker(): void {
    this.picker.close();
    this.focus.focus(RIVAL_ID);
  }

  /**
   * A panel's Pokémon in the forme it battles in here (the one chosen on its chip, or its default for
   * its role): its name, types, sprite and ability.
   */
  private form(set: PokemonSet, side: 'yours' | 'rival', mode: CalcMode): { name: string; types: readonly string[]; sprite: string; ability: string; forme: BattleForme | undefined } {
    const attacks = (mode === 'attack') === (side === 'yours');
    const forme = this.calc.forme(set, attacks ? 'attacker' : 'target', this.state.forme(side));
    const species: DexSpecies | DexMega | undefined = (forme?.mega && this.dex.megaById(forme.name)) || this.dex.species(set.species);
    return {
      name: forme?.mega ? forme.name : (species?.name ?? set.species),
      types: forme?.types ?? species?.types ?? [],
      sprite: species?.sprite ?? '',
      ability: forme?.ability ?? set.ability,
      forme,
    };
  }

  /**
   * ◀ Mega Y ▶ under the sprite, for a Pokémon with more than one forme: A or a tap goes to its next
   * one (a tap on an arrow, the one before or after).
   */
  private drawFormeChip(ctx: UiContext, panel: Box, set: PokemonSet, side: 'yours' | 'rival', forme: BattleForme | undefined): void {
    const formes = this.calc.formes(set);
    if (!forme || formes.length < 2) return;
    const p = ctx.palette;
    const index = formes.findIndex((f) => f.name === forme.name);
    const step = (by: 1 | -1) => this.state.setForme(side, this.format, formes[(index + by + formes.length) % formes.length].name);
    const box = { x: panel.x + 12, y: panel.y + 104, w: 112, h: 25 };
    const id = `${FORME_PREFIX}${side}`;
    const focused = ctx.focus.control({ id, ...box, accept: () => step(1) });
    ctx.focus.control({ id: `${id}-less`, x: box.x - 4, y: box.y - 4, w: 28, h: box.h + 8, skip: true, keepFocus: true, accept: () => step(-1) });
    ctx.focus.control({ id: `${id}-more`, x: box.x + box.w - 24, y: box.y - 4, w: 28, h: box.h + 8, skip: true, keepFocus: true, accept: () => step(1) });
    pressed(ctx, [id, `${id}-less`, `${id}-more`], box, () => {
      ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: focused ? p.select : p.panel, stroke: focused ? p.accent : p.rim, border: focused ? 2 : 1, radius: box.h / 2 });
      if (focused) menuFocus(ctx, box, box.h / 2);
      const cy = box.y + box.h / 2;
      arrow(ctx, LEFT, box.x + 8, cy - 6, 2, p.accentText);
      arrow(ctx, RIGHT, box.x + box.w - 15, cy - 6, 2, p.accentText);
      label(ctx, forme.label, box.x + box.w / 2, cy, { size: 15, bold: true }, p.ink, { align: 'center', maxWidth: box.w - 34, fast: true });
    });
  }
}

/** One Pokémon as it battles on this field: its HP left (of its full HP, 0 unknown), its stages and its Speed. */
interface BattleState {
  hp: number;
  maxHp: number;
  boosts: CalcBoosts;
  /** Its Speed after everything (stage, item, ability, Tailwind…); 0 unknown. */
  speed: number;
}

/** Your Pokémon's state or the rival's, whichever of the two attacks. */
function battleState(field: CalcField, outcome: CalcOutcome | null, mode: CalcMode, whose: 'yours' | 'rival'): BattleState {
  const side = field[whose];
  const attacker = (mode === 'attack') === (whose === 'yours');
  if (!outcome) return { hp: side.hp, maxHp: 0, boosts: side.boosts, speed: 0 };
  return attacker
    ? { hp: side.hp, maxHp: outcome.attackerHp, boosts: outcome.attackerBoosts, speed: outcome.speed.attacker }
    : { hp: side.hp, maxHp: outcome.targetHp, boosts: outcome.targetBoosts, speed: outcome.speed.target };
}

/**
 * A Pokémon's state at the bottom of its panel: its HP over a bar, with what's up on its side (what
 * counts depends on who attacks, but all of it is shown), then its stages as chips (lit when raised or
 * lowered) and its Speed after everything.
 */
function drawBattleState(ctx: UiContext, box: Box, side: CalcSide, state: BattleState): void {
  const p = ctx.palette;
  const x = box.x + 20;
  const w = box.w - 40;
  const cy = box.y + 143;
  const hpText = state.maxHp ? `HP ${Math.max(1, Math.floor((state.maxHp * state.hp) / 100))} / ${state.maxHp}` : 'HP';
  const effectsX = x + label(ctx, hpText, x, cy, { size: 17 }, p.muted, { fast: true }) + 16; // fits: numbers
  const percentX = x + w - label(ctx, `${state.hp}%`, x + w, cy, { size: 18, bold: true }, p.ink, { align: 'right', fast: true }) - 12; // fits: a number
  const effects = SIDE_EFFECTS.filter(([key]) => side[key]).map(([, name]) => name);
  label(ctx, effects.join(' · '), effectsX, cy, { size: 16 }, p.accentText, { maxWidth: percentX - effectsX });
  ctx.renderer.rect(x, cy + 13, w, 12, { fill: p.rim, radius: 6 });
  ctx.renderer.rect(x, cy + 13, Math.max(8, (w * state.hp) / 100), 12, { fill: state.hp > 50 ? HP_GREEN : state.hp > 20 ? HP_YELLOW : HP_RED, radius: state.hp < 3 ? 4 : 6 });

  const chipW = (w - 5 * 6) / 6;
  const chip = (i: number, text: string, ink: Rgba, lit: boolean): void => {
    const at = { x: x + i * (chipW + 6), y: cy + 33, w: chipW, h: 30 };
    ctx.renderer.rect(at.x, at.y, at.w, at.h, { fill: lit ? p.panel : p.rim, stroke: lit ? ink : p.rim, radius: 15, border: lit ? 2 : 1 });
    label(ctx, text, at.x + at.w / 2, at.y + at.h / 2, { size: 15, bold: lit }, ink, { align: 'center', maxWidth: at.w - 8, fast: true });
  };
  STAGE_CHIPS.forEach(([stat, name], i) => {
    const value = state.boosts[stat];
    chip(i, `${name} ${stage(value)}`, value > 0 ? p.accentText : value < 0 ? p.danger : p.ink, value !== 0);
  });
  // The Speed itself, apart from the stages.
  const at = { x: x + 5 * (chipW + 6), y: cy + 33, w: chipW, h: 30 };
  ctx.renderer.rect(at.x, at.y, at.w, at.h, { fill: p.button, stroke: p.outline, radius: 15, border: 2 });
  label(ctx, `Spe ${state.speed || '—'}`, at.x + at.w / 2, at.y + at.h / 2, { size: 15, bold: true }, p.ink, { align: 'center', maxWidth: at.w - 8, fast: true });
}

/** "+1", "±0", "−2" */
function stage(value: number): string {
  return value > 0 ? `+${value}` : value < 0 ? `−${-value}` : '±0';
}

/** What to flag beside a move: its priority, or that it hits both foes. */
function moveTag(move: MoveCalc): string {
  if (move.priority > 0) return `+${move.priority} prio`;
  if (move.alwaysCrit) return 'Crits';
  return move.spread ? 'Spread' : '';
}

/**
 * How many hits it takes, as the badge says it: "2HKO" over "guaranteed", "38% chance" or "possible"
 * (the calc can't put a number on it). The tier (1 a KO in one hit, 2 in two, 3 more) colours it; a
 * chance under even counts as the next tier.
 */
function koBadge(move: MoveCalc): { title: string; detail: string; tier: 1 | 2 | 3 } {
  if (move.hits <= 0) return { title: 'No KO', detail: 'in a few hits', tier: 3 };
  const title = move.hits === 1 ? 'OHKO' : `${move.hits}HKO`;
  const sure = move.chance >= 1;
  const detail = sure ? 'guaranteed' : move.chance <= 0 ? 'possible' : `${Math.max(0.1, Math.round(move.chance * 1000) / 10)}% chance`;
  const tier = Math.min(3, move.hits + (move.chance >= 0.5 ? 0 : 1)) as 1 | 2 | 3;
  return { title, detail, tier };
}

function koFill(ctx: UiContext, move: MoveCalc): Rgba {
  const tier = koBadge(move).tier;
  return tier === 1 ? ctx.palette.danger : tier === 2 ? TIER_FILL : ctx.palette.muted;
}
