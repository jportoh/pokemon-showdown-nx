import { withAlpha } from '@core/gl/gl-renderer';
import { CanvasFocus } from '@core/gl/canvas-ui';
import { ImagePriority } from '@core/gl/sprite-bitmaps';
import { Box, UiContext, label, pressIn } from '@core/gl/ui/retro-kit';
import { drawChip, drawKeyButton, menuFocus, menuModal } from '@core/gl/ui/menu-kit';
import { CalcMode } from '@features/teambuilder/calc/calc-state';
import { CalcField, CalcOutcome, CalcSide, TerrainChoice, WeatherChoice } from '@features/teambuilder/calc/damage-calc';
import { DOWN, LEFT, RIGHT, UP, WHITE, arrow, keyPillButton, keyPillWidth } from './tb-draw';

const WEATHERS: readonly WeatherChoice[] = ['auto', 'none', 'Sun', 'Rain', 'Sand', 'Snow'];
const TERRAINS: readonly TerrainChoice[] = ['auto', 'none', 'Electric', 'Grassy', 'Psychic', 'Misty'];
/** From the least to the most, so R and ▶ raise it. */
const HP_STEPS = [1, 5, 10, 20, 25, 30, 33, 40, 50, 60, 70, 75, 80, 90, 100];
const STAGES: readonly [keyof CalcSide['boosts'], string][] = [['atk', 'Atk'], ['def', 'Def'], ['spa', 'SpA'], ['spd', 'SpD'], ['spe', 'Spe']];
const CONDITIONS: readonly ['reflect' | 'lightScreen' | 'auroraVeil' | 'friendGuard' | 'tailwind' | 'helpingHand', string][] = [
  ['reflect', 'Reflect'],
  ['lightScreen', 'Light Screen'],
  ['auroraVeil', 'Aurora Veil'],
  ['friendGuard', 'Friend Guard'],
  ['tailwind', 'Tailwind'],
  ['helpingHand', 'Helping Hand'],
];
const FIRST_ID = 'field-doubles';

/** Under the page bar (drawn over the page), down to the legend. */
const BOX: Box = { x: 110, y: 84, w: 1060, h: 574 };
const PAD = 26;
const INNER_X = BOX.x + PAD;
const INNER_W = BOX.w - 2 * PAD;
const GAP = 10;
/** The battle's settings in a row, and the two sides under them. */
const BATTLE_Y = BOX.y + 66;
const BATTLE_H = 74;
const SIDE_Y = BATTLE_Y + BATTLE_H + 8;
const SIDE_H = BOX.y + BOX.h - 12 - SIDE_Y;
const SIDE_HEAD_H = 68;
const SIDE_GAP = 16;
const SIDE_W = (INNER_W - SIDE_GAP) / 2;
const CONDITION_H = 40;
const STAGE_CELL_H = 100;

type SideKey = 'yours' | 'rival';

/** What the modal shows and changes. */
export interface FieldModel {
  field: CalcField;
  mode: CalcMode;
  /** Each Pokémon as it battles; a rival not chosen yet is null. */
  yours: { name: string; sprite: string };
  rival: { name: string; sprite: string } | null;
  outcome: CalcOutcome | null;
  change: (change: (field: CalcField) => CalcField) => void;
  close: () => void;
}

/** One control of the modal: its name, its value now, and a step to the value before or after. */
interface FieldControl {
  id: string;
  name: string;
  value: string;
  /** Not as the field starts (Off, ±0, Auto…): drawn lit, and counted. */
  changed: boolean;
  step: (by: 1 | -1) => void;
}

/**
 * The field every calc of the tab uses, in a modal (ROLE_KEYS.calcsField): the battle (Doubles or
 * Singles, the weather and terrain, Trick Room, a critical hit), and each side with everything it can
 * have whoever attacks, so it stays right when they swap: its screens, Friend Guard, Tailwind, Helping
 * Hand, its Pokémon's stat stages and its HP. L/R (or A) change the focused control at once; a tap
 * changes the one tapped (a stage's ▲ ▼, the HP's ◀ ▶). ROLE_KEYS.clear puts it all back (see
 * CalcsView); B, or its button, closes it. Beside the title: what Auto set up, a Terrain Seed at work,
 * and the moves that always land a critical hit.
 */
export class FieldModal {
  private shown = false;
  /** The last frame's controls by ID, for L/R. */
  private readonly controls = new Map<string, FieldControl>();

  constructor(private readonly focus: CanvasFocus) {}

  get isOpen(): boolean {
    return this.shown;
  }

  open(): void {
    this.shown = true;
    this.focus.focus(FIRST_ID);
  }

  close(): void {
    this.shown = false;
  }

  /** L/R: the focused control's value before or after. */
  step(by: 1 | -1): void {
    this.controls.get(this.focus.focused ?? '')?.step(by);
  }

  draw(ctx: UiContext, model: FieldModel): void {
    const p = ctx.palette;
    menuModal(ctx, BOX, undefined, 0.78);
    this.controls.clear();

    const battle = this.battle(model);
    const width = (INNER_W - GAP * (battle.length - 1)) / battle.length;
    battle.forEach((control, i) => this.drawSetting(ctx, { x: INNER_X + i * (width + GAP), y: BATTLE_Y, w: width, h: BATTLE_H }, control));
    const attacking = model.mode === 'attack';
    this.drawSide(ctx, INNER_X, 'yours', model, attacking);
    this.drawSide(ctx, INNER_X + SIDE_W + SIDE_GAP, 'rival', model, !attacking);

    // The title last: it counts the controls above.
    const cy = BOX.y + 36;
    let x = INNER_X + 4;
    x += label(ctx, 'Field', x, cy, { size: 30, bold: true }, p.ink) + 18;
    const changed = [...this.controls.values()].filter((control) => control.changed).length;
    if (changed > 0) x += drawChip(ctx, { text: `${changed} changed`, tone: 'muted' }, x, cy, 1, 32) + 18;
    const done = { x: BOX.x + BOX.w - PAD - 130, y: cy - 22, w: 130, h: 44 };
    label(ctx, notes(model.outcome), x, cy, { size: 16 }, p.muted, { maxWidth: done.x - 16 - x });
    drawKeyButton(ctx, 'field-done', done, 'B', 'Done', model.close);
  }

  private battle(model: FieldModel): FieldControl[] {
    const { field, outcome } = model;
    const set = (change: Partial<CalcField>) => model.change((f) => ({ ...f, ...change }));
    const next = <T>(values: readonly T[], current: T, by: 1 | -1): T => values[(values.indexOf(current) + by + values.length) % values.length];
    return [
      // Singles or Doubles is a choice, not a change: the team's format starts it.
      { id: FIRST_ID, name: 'Format', value: field.doubles ? 'Doubles' : 'Singles', changed: false, step: () => set({ doubles: !field.doubles }) },
      { id: 'field-weather', name: 'Weather', value: autoText(field.weather, outcome?.weather?.value), changed: field.weather !== 'auto', step: (by) => set({ weather: next(WEATHERS, field.weather, by) }) },
      { id: 'field-terrain', name: 'Terrain', value: autoText(field.terrain, outcome?.terrain?.value), changed: field.terrain !== 'auto', step: (by) => set({ terrain: next(TERRAINS, field.terrain, by) }) },
      { id: 'field-trickroom', name: 'Trick Room', value: onOff(field.trickRoom), changed: field.trickRoom, step: () => set({ trickRoom: !field.trickRoom }) },
      { id: 'field-crit', name: 'Critical hit', value: onOff(field.crit), changed: field.crit, step: () => set({ crit: !field.crit }) },
    ];
  }

  /** A side's card: its Pokémon and whether it attacks, its conditions, its stages and its HP. */
  private drawSide(ctx: UiContext, x: number, key: SideKey, model: FieldModel, attacks: boolean): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    const side = model.field[key];
    const set = (change: Partial<CalcSide>) => model.change((f) => ({ ...f, [key]: { ...f[key], ...change } }));
    renderer.rect(x, SIDE_Y, SIDE_W, SIDE_H, { fill: p.panel, stroke: p.rim, border: 1, radius: 16 });
    renderer.rect(x + 1, SIDE_Y + 1, SIDE_W - 2, SIDE_HEAD_H, { fill: withAlpha(p.hero, 0.8), fillEnd: withAlpha(p.hero, 0), radius: 15 });
    const mon = model[key];
    const sprite = mon ? ctx.images.sprite(mon.sprite, false, ImagePriority.Screen) : null;
    if (sprite) renderer.rect(x + 14, SIDE_Y + 2, 66, 66, { fill: WHITE, texture: sprite });
    const headY = SIDE_Y + 1 + SIDE_HEAD_H / 2;
    label(ctx, mon?.name ?? 'The rival', x + 92, headY, { size: 25, bold: true }, p.ink, { maxWidth: SIDE_W - 92 - 130 });
    const role = attacks ? 'Attacks' : 'Defends';
    const roleW = ctx.text.measure(role, { size: 16 }) + 28;
    renderer.rect(x + SIDE_W - 16 - roleW, headY - 14, roleW, 28, { fill: attacks ? p.accent : p.rim, radius: 14 });
    label(ctx, role, x + SIDE_W - 16 - roleW / 2, headY, { size: 16 }, attacks ? WHITE : p.ink, { align: 'center' });

    const left = x + 12;
    const inner = SIDE_W - 24;
    let y = SIDE_Y + SIDE_HEAD_H + 10;
    const conditionW = (inner - 7) / 2;
    CONDITIONS.forEach(([name, text], i) => {
      const box = { x: left + (i % 2) * (conditionW + 7), y: y + Math.floor(i / 2) * (CONDITION_H + 7), w: conditionW, h: CONDITION_H };
      this.drawCondition(ctx, box, { id: `field-${key}-${name}`, name: text, value: onOff(side[name]), changed: side[name], step: () => set({ [name]: !side[name] }) });
    });
    y += 3 * (CONDITION_H + 7) + 2;

    label(ctx, 'Stat stages', left + 4, y + 11, { size: 16 }, p.muted);
    y += 25;
    const stageW = (inner - 7 * (STAGES.length - 1)) / STAGES.length;
    STAGES.forEach(([stat, name], i) => {
      const value = side.boosts[stat];
      this.drawStage(ctx, { x: left + i * (stageW + 7), y, w: stageW, h: STAGE_CELL_H }, {
        id: `field-${key}-${stat}`,
        name,
        value: value > 0 ? `+${value}` : value < 0 ? `−${-value}` : '±0',
        changed: value !== 0,
        step: (by) => model.change((f) => ({ ...f, [key]: { ...f[key], boosts: { ...f[key].boosts, [stat]: Math.max(-6, Math.min(6, f[key].boosts[stat] + by)) } } })),
      });
    });
    y += STAGE_CELL_H + 7;

    const hp = nearestHp(side.hp);
    this.drawHp(ctx, { x: left, y, w: inner, h: SIDE_Y + SIDE_H - 8 - y }, hp, {
      id: `field-${key}-hp`,
      name: 'HP left',
      value: `${hp}%`,
      changed: side.hp !== 100,
      step: (by) => set({ hp: HP_STEPS[Math.max(0, Math.min(HP_STEPS.length - 1, HP_STEPS.indexOf(hp) + by))] }),
    }, () => set({ hp: 100 }));
  }

  /** Registers a control: A (or a tap) does `accept`, a step forward unless told otherwise. */
  private control(ctx: UiContext, box: Box, control: FieldControl, accept = () => control.step(1)): boolean {
    this.controls.set(control.id, control);
    return ctx.focus.control({ id: control.id, ...box, accept });
  }

  /** A setting of the battle: its name (between L and R while it has the focus) over its value. */
  private drawSetting(ctx: UiContext, box: Box, control: FieldControl): void {
    const p = ctx.palette;
    const focused = this.control(ctx, box, control);
    const release = pressIn(ctx, [control.id, `${control.id}-less`, `${control.id}-more`], box);
    ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: focused ? p.select : p.panel, stroke: p.rim, border: 1, radius: 16 });
    const cx = box.x + box.w / 2;
    label(ctx, control.name, cx, box.y + 21, { size: 17 }, p.muted, { align: 'center', maxWidth: box.w - 96 });
    if (focused) {
      keyPillButton(ctx, 'field-l', 'L', box.x + 9, box.y + 22);
      keyPillButton(ctx, 'field-r', 'R', box.x + box.w - 9 - keyPillWidth(ctx, 'R'), box.y + 22);
    }
    this.value(ctx, control, cx, box.y + 52, box.w - 16, 20);
    if (focused) menuFocus(ctx, box, 16);
    release();
  }

  private drawCondition(ctx: UiContext, box: Box, control: FieldControl): void {
    const p = ctx.palette;
    const focused = this.control(ctx, box, control);
    const release = pressIn(ctx, [control.id, `${control.id}-less`, `${control.id}-more`], box);
    const ink = control.changed ? WHITE : p.ink;
    ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: control.changed ? p.accent : focused ? p.select : p.button, radius: 12 });
    const cy = box.y + box.h / 2;
    const valueW = label(ctx, control.value, box.x + box.w - 14, cy, { size: 17 }, control.changed ? WHITE : p.muted, { align: 'right' }); // fits: a condition's short state
    label(ctx, control.name, box.x + 14, cy, { size: 18 }, ink, { maxWidth: box.w - valueW - 40 });
    if (focused) outline(ctx, box, 12);
    release();
  }

  /** A stat's stages: a tap on its top half raises them, on its bottom half lowers them. */
  private drawStage(ctx: UiContext, box: Box, control: FieldControl): void {
    const p = ctx.palette;
    const focused = this.control(ctx, box, control);
    const release = pressIn(ctx, [control.id, `${control.id}-less`, `${control.id}-more`], box);
    ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: focused ? p.select : p.button, radius: 12 });
    const cx = box.x + box.w / 2;
    label(ctx, control.name, cx, box.y + 16, { size: 16 }, p.muted, { align: 'center' }); // fits: a stat's short name
    this.tapStep(ctx, `${control.id}-more`, { ...box, h: box.h / 2 }, control, 1);
    this.tapStep(ctx, `${control.id}-less`, { ...box, y: box.y + box.h / 2, h: box.h / 2 }, control, -1);
    arrow(ctx, UP, cx - 7, box.y + 31, 2, p.ink);
    this.value(ctx, control, cx, box.y + 59, box.w - 8, 20, true);
    arrow(ctx, DOWN, cx - 7, box.y + 81, 2, p.ink);
    if (focused) outline(ctx, box, 12);
    release();
  }

  private drawHp(ctx: UiContext, box: Box, hp: number, control: FieldControl, refill: () => void): void {
    const p = ctx.palette;
    // A lowers it, and starts over from full.
    const focused = this.control(ctx, box, control, () => (hp === HP_STEPS[0] ? refill() : control.step(-1)));
    const release = pressIn(ctx, [control.id, `${control.id}-less`, `${control.id}-more`], box);
    if (focused) ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.select, radius: 12 });
    const cy = box.y + box.h / 2;
    label(ctx, control.name, box.x + 8, cy, { size: 16 }, p.muted); // fits: HP
    const bar = { x: box.x + 116, w: box.w - 116 - 110 };
    arrow(ctx, LEFT, bar.x - 24, cy - 7, 2, p.ink);
    ctx.renderer.rect(bar.x, cy - 6, bar.w, 12, { fill: p.rim, radius: 6 });
    ctx.renderer.rect(bar.x, cy - 6, Math.max(12, (bar.w * hp) / 100), 12, { fill: p.accent, radius: 6 });
    arrow(ctx, RIGHT, bar.x + bar.w + 16, cy - 7, 2, p.ink);
    label(ctx, control.value, box.x + box.w - 8, cy, { size: 20, bold: true }, p.ink, { align: 'right', fast: true }); // fits: a number
    this.tapStep(ctx, `${control.id}-less`, { x: box.x, y: box.y, w: bar.x - box.x + bar.w / 2, h: box.h }, control, -1);
    this.tapStep(ctx, `${control.id}-more`, { x: bar.x + bar.w / 2, y: box.y, w: box.x + box.w - bar.x - bar.w / 2, h: box.h }, control, 1);
    if (focused) outline(ctx, box, 12);
    release();
  }

  /** A part of a control only a tap reaches: it focuses the control and steps it. */
  private tapStep(ctx: UiContext, id: string, box: Box, control: FieldControl, by: 1 | -1): void {
    const accept = () => {
      this.focus.focus(control.id);
      control.step(by);
    };
    ctx.focus.control({ id, ...box, accept, skip: true, keepFocus: true });
  }

  /** A value centred on (cx, cy), in an accent pill when it's changed. */
  private value(ctx: UiContext, control: FieldControl, cx: number, cy: number, maxWidth: number, size: number, bold = false): void {
    const p = ctx.palette;
    const style = { size, bold };
    if (control.changed) {
      const width = Math.min(maxWidth, Math.max(52, ctx.text.measure(control.value, style) + 24));
      ctx.renderer.rect(cx - width / 2, cy - 14, width, 28, { fill: p.accent, radius: 14 });
    }
    label(ctx, control.value, cx, cy, style, control.changed ? WHITE : p.ink, { align: 'center', maxWidth: maxWidth - 8 });
  }
}

/** The focus just outside a control: a lit one's accent would hide it. */
function outline(ctx: UiContext, box: Box, radius: number): void {
  menuFocus(ctx, { x: box.x - 4, y: box.y - 4, w: box.w + 8, h: box.h + 8 }, radius + 4);
}

/** What else is at work: Auto's weather and terrain, a Terrain Seed, moves that always crit. */
function notes(outcome: CalcOutcome | null): string {
  return [
    ...[outcome?.weather, outcome?.terrain].filter((effect) => effect?.source).map((effect) => `Auto: ${effect?.source} → ${effect?.value}`),
    ...(outcome?.seeds ?? []),
    ...(outcome?.moves ?? []).filter((move) => move.alwaysCrit).map((move) => `${move.move} always lands a critical hit`),
  ].join(' · ');
}

function onOff(on: boolean): string {
  return on ? 'On' : 'Off';
}

/** "Auto (Rain)", "None", "Sun" */
function autoText(choice: string, current: string | undefined): string {
  if (choice === 'auto') return current ? `Auto (${current})` : 'Auto';
  return choice === 'none' ? 'None' : choice;
}

/** The HP step closest to `hp`. */
function nearestHp(hp: number): number {
  return HP_STEPS.reduce((best, step) => (Math.abs(step - hp) < Math.abs(best - hp) ? step : best), 100);
}
