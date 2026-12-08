import { StatTable } from '@core/dex/champions-dex';
import { CanvasFocus } from '@core/gl/canvas-ui';
import { withAlpha } from '@core/gl/gl-renderer';
import { Box, UiContext, label, pressIn, pressed } from '@core/gl/ui/retro-kit';
import { drawKeyButton, menuFocus, menuModal } from '@core/gl/ui/menu-kit';
import { MAX_STAT_POINTS, MAX_TOTAL_STAT_POINTS, NATURES, STAT_IDS, STAT_NAMES, calcStat, totalStatPoints } from '@features/teambuilder/data/game-rules';
import { PokemonSet, StatId, StatSpread } from '@features/teambuilder/models/team';
import { CalcState } from '@features/teambuilder/calc/calc-state';
import { DamageCalc } from '@features/teambuilder/calc/damage-calc';
import { DOWN, LEFT, RIGHT, UP, arrow, menuCard } from './tb-draw';

const FULL_NAMES: Record<StatId, string> = { hp: 'HP', atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' };
const DEFAULT_NATURE = 'Serious';
/** The natures' grid as the games' charts lay it out: a row per stat raised, a column per stat lowered. */
const GRID_STATS: readonly StatId[] = ['atk', 'def', 'spa', 'spd', 'spe'];
const NEUTRAL_NATURES: Partial<Record<StatId, string>> = { atk: 'Hardy', def: 'Docile', spa: 'Bashful', spd: 'Quirky', spe: 'Serious' };
const NATURE_GRID: readonly { name: string; neutral: boolean; row: number; column: number }[] = GRID_STATS.flatMap((plus, row) =>
  GRID_STATS.map((minus, column) => ({
    name: (row === column ? NEUTRAL_NATURES[plus] : NATURES.find((n) => n.plus === plus && n.minus === minus)?.name) ?? '',
    neutral: row === column,
    row,
    column,
  })),
);
const HEADER_H = 66;
const ROW_H = 71;
/** The card's room over and under its rows. */
const PAD = 5;
const NATURE_W = 450;
const NATURE_ID = 'stat-nature';
const CELL_PREFIX = 'nature-';
const FORME_ID = 'stat-forme';
const FORME_W = 120;
/** What a Pokémon that changes forme in battle does, beside its forme chip. */
const SWITCHING_NOTES: Readonly<Record<string, string>> = {
  aegislash: "Stance Change: Blade to attack, Shield with King's Shield",
  palafin: 'Zero to Hero: Hero once it switches out',
};

function rowId(stat: StatId): string {
  return `stat-${stat}`;
}

function cellId(name: string): string {
  return CELL_PREFIX + name;
}

/** What the tab shows and changes. */
export interface StatsModel {
  set: PokemonSet;
  /** The battling form's base stats (a Mega's when it holds its stone); unknown species have none. */
  baseStats: StatTable | undefined;
  /** A line about the form it battles as ("Mega Evolves into…"), or ''. */
  note: string;
  /** For a Pokémon of more than one forme: their short names, the one shown, and showing another. */
  formes?: { labels: readonly string[]; index: number; show: (index: number) => void };
  points: (spread: StatSpread) => void;
  nature: (name: string) => void;
}

/**
 * The Stats tab, Pokémon Champions style, beside the compact card: a card with a row per stat (the
 * stat at level 50, tinted by the nature, and a gauge of its 32 points) under one with the points
 * spent and the nature. The focused row is edited as it is: left/right move a point at a time (held,
 * faster and faster), kept at once; A fills it as far as the 66 in all allow, or empties it when full.
 * ZL undoes everything changed since the tab opened. A on the nature opens the natures' grid in a
 * modal (A picks, B keeps it as it was), showing what the focused one would change.
 */
export class StatsView {
  private choosingNature = false;
  /** The spread when the tab opened, for undoing; null until the first frame shows it. */
  private initial: StatSpread | null = null;
  /** The model of the last frame, for the controller's buttons. */
  private model: StatsModel | null = null;

  constructor(private readonly focus: CanvasFocus) {}

  /** Whether the natures are open (they keep the d-pad and B). */
  get isOpen(): boolean {
    return this.choosingNature;
  }

  /** The nature focused in the grid, for the legend. */
  get focusedNature(): string {
    const id = this.focus.focused ?? '';
    return id.startsWith(CELL_PREFIX) ? id.slice(CELL_PREFIX.length) : '';
  }

  get currentNature(): string {
    return this.natureName();
  }

  /** What A does on the focused row ("Max", "Empty"), or '' when it's not on a row. */
  get rowAction(): string {
    const stat = this.focusedStat();
    if (!stat) return '';
    return this.isFilled(stat) ? 'Empty' : 'Max';
  }

  /** Whether the points differ from when the tab opened (ZL undoes them). */
  get canUndo(): boolean {
    return !!this.initial && STAT_IDS.some((stat) => pointsOf(this.initial!, stat) !== pointsOf(this.spread(), stat));
  }

  /** Another slot, or the tab shown again: the natures closed, and what's undone starts over. */
  reset(): void {
    this.choosingNature = false;
    this.initial = null;
  }

  focusFirst(): void {
    this.reset();
    this.focus.focus(rowId('hp'));
  }

  /** B: leaves the nature as it was. */
  back(): void {
    if (this.choosingNature) this.closeNatures();
  }

  /** ZL: the points as they were when the tab opened. */
  undo(): boolean {
    if (!this.canUndo) return false;
    this.model?.points({ ...this.initial! });
    return true;
  }

  /** Home/End on a row: no points, or as many as allowed. */
  jump(to: 'first' | 'last'): boolean {
    const stat = this.focusedStat();
    if (!stat) return false;
    this.setPoints(stat, to === 'first' ? 0 : MAX_STAT_POINTS);
    return true;
  }

  draw(ctx: UiContext, area: Box, model: StatsModel): void {
    this.model = model;
    this.initial ??= { ...(model.set.evs ?? {}) };
    const used = totalStatPoints(this.spread());
    const header = { x: area.x, y: area.y, w: area.w, h: HEADER_H };
    menuCard(ctx, header);
    this.drawPointsTotal(ctx, header, used);
    this.drawNatureButton(ctx, { x: header.x + header.w - NATURE_W - 6, y: header.y + 6, w: NATURE_W, h: header.h - 12 });
    const height = STAT_IDS.length * ROW_H + PAD * 2;
    const rows = { x: area.x, y: area.y + area.h - height, w: area.w, h: height };
    menuCard(ctx, rows);
    STAT_IDS.forEach((stat, i) => {
      const y = rows.y + PAD + i * ROW_H;
      if (i) ctx.renderer.rect(rows.x + 20, y, rows.w - 40, 1, { fill: ctx.palette.rim });
      this.drawRow(ctx, { x: rows.x + PAD, y, w: rows.w - PAD * 2, h: ROW_H }, stat);
    });
    if (this.choosingNature) this.drawNatures(ctx);
  }

  private drawRow(ctx: UiContext, box: Box, stat: StatId): void {
    const p = ctx.palette;
    const model = this.model!;
    const wasFocused = this.focusedStat() === stat;
    const focused = ctx.focus.control({
      id: rowId(stat),
      ...box,
      // A: full or empty. A tap on a row that hadn't the focus only focuses it (its arrows show), so it doesn't jump.
      accept: () => (ctx.focus.clicking && !wasFocused ? undefined : this.setPoints(stat, this.isFilled(stat) ? 0 : MAX_STAT_POINTS)),
      move: (direction) => {
        if (direction !== 'left' && direction !== 'right') return false;
        this.setPoints(stat, pointsOf(this.spread(), stat) + (direction === 'right' ? 1 : -1));
        return true;
      },
    });
    // A click on its arrows (web) focuses them: the row still counts as focused.
    const active = focused || this.focusedStat() === stat;
    const release = pressIn(ctx, rowId(stat), box);
    if (active) {
      ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.select, radius: 14 });
      menuFocus(ctx, box, 14);
    }
    const points = pointsOf(this.spread(), stat);
    const base = model.baseStats?.[stat] ?? 0;
    const total = model.baseStats ? calcStat(stat, base, points, this.natureName()) : 0;
    const cy = box.y + box.h / 2;
    label(ctx, FULL_NAMES[stat], box.x + 18, box.y + 25, { size: 22 }, p.ink, { maxWidth: 130 });
    label(ctx, `Base ${base}`, box.x + 18, box.y + 51, { size: 17 }, p.muted, { fast: true }); // fits: a number
    const nature = NATURES.find((n) => n.name === this.natureName());
    const tint = !nature?.plus || !nature.minus ? null : nature.plus === stat ? p.accentText : nature.minus === stat ? p.lowered : null;
    if (tint) arrow(ctx, tint === p.accentText ? UP : DOWN, box.x + 160, cy - 6, 3, tint);
    label(ctx, String(total), box.x + 262, cy, { size: 32, bold: true }, tint ?? p.ink, { align: 'right', fast: true }); // fits: a number
    const bar = { x: box.x + 316, y: cy - 14, w: 500, h: 28 };
    // The focused row shows its arrows (clickable on the web) and how far its points can go.
    if (active) {
      this.clickArrow(ctx, `${rowId(stat)}-less`, { x: bar.x - 34, y: cy - 16, w: 24, h: 32 }, LEFT, () => this.setPoints(stat, points - 1));
      this.clickArrow(ctx, `${rowId(stat)}-more`, { x: bar.x + bar.w + 10, y: cy - 16, w: 24, h: 32 }, RIGHT, () => this.setPoints(stat, points + 1));
    }
    this.gauge(ctx, bar, points, active ? this.reachable(stat) : 0);
    const maxW = label(ctx, '/32', box.x + box.w - 16, cy + 3, { size: 18 }, p.muted, { align: 'right' });
    label(ctx, String(points), box.x + box.w - 20 - maxW, cy, { size: 27, bold: true }, p.ink, { align: 'right', fast: true }); // fits: a number
    release();
  }

  /** The points spent of the 66, as a number and a bar, and under them its forme chip and the line about its forme. */
  private drawPointsTotal(ctx: UiContext, box: Box, used: number): void {
    const p = ctx.palette;
    const note = this.model?.note;
    const formes = this.model?.formes;
    const cy = box.y + (note || formes ? 24 : box.h / 2);
    let x = box.x + 23;
    x += label(ctx, 'Stat points', x, cy, { size: 20 }, p.muted) + 14;
    x += label(ctx, String(used), x, cy, { size: 27, bold: true }, p.ink, { fast: true }); // fits: a number
    x += label(ctx, ` / ${MAX_TOTAL_STAT_POINTS}`, x, cy + 3, { size: 20 }, p.muted) + 18;
    const end = box.x + box.w - NATURE_W - 22;
    const barW = Math.min(180, end - x);
    ctx.renderer.rect(x, cy - 6, barW, 12, { fill: p.segmentFree, radius: 6 });
    if (used) ctx.renderer.rect(x, cy - 6, Math.max(12, (barW * Math.min(used, MAX_TOTAL_STAT_POINTS)) / MAX_TOTAL_STAT_POINTS), 12, { fill: p.accent, radius: 6 });
    // The chip ends the line, over the rows: up from them reaches it, right from it the nature.
    const noteEnd = formes ? end - FORME_W - 12 : end;
    if (formes) this.drawFormeChip(ctx, { x: end - FORME_W, y: box.y + 36, w: FORME_W, h: 27 }, formes);
    if (note) label(ctx, note, box.x + 23, box.y + 49, { size: 16 }, p.muted, { maxWidth: noteEnd - box.x - 23, minSize: 13 });
  }

  /** ◀ Mega Y ▶: the forme whose stats are shown; A or a tap shows the next (a tap on an arrow, the one before or after). */
  private drawFormeChip(ctx: UiContext, box: Box, formes: NonNullable<StatsModel['formes']>): void {
    const p = ctx.palette;
    const count = formes.labels.length;
    const step = (by: 1 | -1) => formes.show((formes.index + by + count) % count);
    const focused = ctx.focus.control({ id: FORME_ID, ...box, accept: () => step(1) });
    ctx.focus.control({ id: `${FORME_ID}-less`, x: box.x - 4, y: box.y - 4, w: 28, h: box.h + 8, skip: true, keepFocus: true, accept: () => step(-1) });
    ctx.focus.control({ id: `${FORME_ID}-more`, x: box.x + box.w - 24, y: box.y - 4, w: 28, h: box.h + 8, skip: true, keepFocus: true, accept: () => step(1) });
    pressed(ctx, [FORME_ID, `${FORME_ID}-less`, `${FORME_ID}-more`], box, () => {
      ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: focused ? p.select : p.panel, stroke: focused ? p.accent : p.rim, border: focused ? 2 : 1, radius: box.h / 2 });
      if (focused) menuFocus(ctx, box, box.h / 2);
      const cy = box.y + box.h / 2;
      arrow(ctx, LEFT, box.x + 8, cy - 6, 2, p.accentText);
      arrow(ctx, RIGHT, box.x + box.w - 15, cy - 6, 2, p.accentText);
      label(ctx, formes.labels[formes.index] ?? '', box.x + box.w / 2, cy, { size: 15, bold: true }, p.ink, { align: 'center', maxWidth: box.w - 34, fast: true });
    });
  }

  /** The 32 points as segments: spent, still reachable (on the focused row), or out of reach. */
  private gauge(ctx: UiContext, box: Box, points: number, reachable: number): void {
    const p = ctx.palette;
    const gap = 3;
    const size = (box.w - gap * (MAX_STAT_POINTS - 1)) / MAX_STAT_POINTS;
    const free = withAlpha(p.segmentFree, reachable ? 0.15 : 0.4);
    for (let i = 0; i < MAX_STAT_POINTS; i++) {
      const color = i < points ? p.accent : i < reachable ? p.segmentFree : free;
      ctx.renderer.rect(box.x + i * (size + gap), box.y, size, box.h, { fill: color, radius: 4 });
    }
  }

  /** The nature and what it changes, at the header's right; A opens the grid. */
  private drawNatureButton(ctx: UiContext, box: Box): void {
    const p = ctx.palette;
    const focused = ctx.focus.control({ id: NATURE_ID, ...box, accept: () => this.openNatures() });
    const release = pressIn(ctx, NATURE_ID, box);
    ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: focused ? p.select : p.input, stroke: p.rim, border: 2, radius: 14 });
    const name = this.natureName();
    const nature = NATURES.find((n) => n.name === name);
    const cy = box.y + box.h / 2;
    let x = box.x + 18;
    x += label(ctx, 'Nature', x, cy, { size: 18 }, p.muted) + 14;
    x += label(ctx, name, x, cy, { size: 23, bold: true }, p.ink) + 18; // fits: a nature's name
    if (nature?.plus && nature.minus) {
      for (const [mask, stat, color] of [[UP, nature.plus, p.accentText], [DOWN, nature.minus, p.lowered]] as const) {
        arrow(ctx, mask, x, cy - 4, 2, color);
        x += 20;
        x += label(ctx, FULL_NAMES[stat], x, cy, { size: 18 }, color, { maxWidth: box.x + box.w - 12 - x }) + 14;
      }
    } else label(ctx, 'Neutral', x, cy, { size: 18 }, p.muted);
    if (focused) menuFocus(ctx, box, 14);
    release();
  }

  /** The natures' grid in a modal; beside it, the stats the focused one would leave. B (or its button, for a finger) keeps it. */
  private drawNatures(ctx: UiContext): void {
    const p = ctx.palette;
    const box = { x: 110, y: 84, w: 1060, h: 574 };
    menuModal(ctx, box, undefined, 0.75);
    const left = box.x + 32;
    const gridW = 690;
    label(ctx, 'Nature', left, box.y + 38, { size: 30, bold: true }, p.ink);
    drawKeyButton(ctx, 'stat-keep-nature', { x: left + gridW - 124, y: box.y + 16, w: 124, h: 44 }, 'B', 'Keep', () => this.closeNatures());

    const header = 74;
    const gap = 9;
    const top = box.y + 104;
    const cellW = (gridW - header - gap * (GRID_STATS.length - 1)) / GRID_STATS.length;
    const cellH = 80;
    GRID_STATS.forEach((stat, i) => {
      label(ctx, `▼ ${STAT_NAMES[stat]}`, left + header + i * (cellW + gap) + cellW / 2, top - 20, { size: 20 }, p.lowered, { align: 'center' }); // fits: a stat's short name
      label(ctx, `▲ ${STAT_NAMES[stat]}`, left, top + i * (cellH + gap) + cellH / 2, { size: 20 }, p.accentText); // fits: a stat's short name
    });
    const current = this.natureName();
    for (const cell of NATURE_GRID) {
      const cellBox = { x: left + header + cell.column * (cellW + gap), y: top + cell.row * (cellH + gap), w: cellW, h: cellH };
      const focused = ctx.focus.control({ id: cellId(cell.name), ...cellBox, accept: () => this.pickNature(cell.name) });
      const chosen = cell.name === current;
      // The neutral ones are outlined only: they can be picked, and change nothing.
      const fill = focused ? p.select : withAlpha(p.panel, cell.neutral ? 0 : 1);
      pressed(ctx, cellId(cell.name), cellBox, () => {
        ctx.renderer.rect(cellBox.x, cellBox.y, cellBox.w, cellBox.h, { fill, stroke: chosen ? p.accentText : cell.neutral ? p.segmentFree : p.rim, radius: 14, border: chosen || cell.neutral ? 2 : 1 });
        label(ctx, cell.name, cellBox.x + cellW / 2, cellBox.y + cellH / 2, { size: 22, bold: chosen }, cell.neutral && !chosen ? p.muted : p.ink, { align: 'center', maxWidth: cellW - 12 });
        if (focused) menuFocus(ctx, cellBox, 14);
      });
    }
    this.drawNatureStats(ctx, { x: left + gridW + 30, y: box.y + 24, w: box.w - gridW - 94, h: box.h - 48 });
  }

  /** Each stat with the focused nature, after what it is now where that changes. */
  private drawNatureStats(ctx: UiContext, box: Box): void {
    const p = ctx.palette;
    const base = this.model?.baseStats;
    const current = this.natureName();
    const name = this.focusedNature ?? current;
    const nature = NATURES.find((n) => n.name === name);
    const raised = nature?.minus ? nature.plus : undefined;
    const lowered = nature?.plus ? nature.minus : undefined;
    menuCard(ctx, box);
    const x = box.x + 24;
    const right = box.x + box.w - 24;
    label(ctx, name, x, box.y + 36, { size: 27, bold: true }, p.ink); // fits: a nature's name
    const note = name === current ? 'Current nature' : raised && lowered ? `▲ ${FULL_NAMES[raised]}  ▼ ${FULL_NAMES[lowered]}` : 'Neutral';
    label(ctx, note, x, box.y + 68, { size: 17 }, p.muted, { maxWidth: right - x });
    if (!base) return;
    STAT_IDS.forEach((stat, i) => {
      const y = box.y + 96 + i * 70;
      const points = pointsOf(this.spread(), stat);
      const from = calcStat(stat, base[stat], points, current);
      const to = calcStat(stat, base[stat], points, name);
      ctx.renderer.rect(x, y, right - x, 1, { fill: p.rim });
      label(ctx, FULL_NAMES[stat], x, y + 35, { size: 21 }, p.ink); // fits: a stat's name
      label(ctx, String(to), right, y + 35, { size: 25, bold: true }, stat === raised ? p.accentText : stat === lowered ? p.lowered : p.ink, { align: 'right', fast: true }); // fits: a number
      if (from !== to) label(ctx, `${from} →`, right - 58, y + 35, { size: 19 }, p.muted, { align: 'right', fast: true }); // fits: a number
    });
  }

  /** A click-only pixel arrow (a point less or more). */
  private clickArrow(ctx: UiContext, id: string, box: Box, rows: readonly string[], accept: () => void): void {
    // Drawn small, but a finger's size to tap (44 square round it).
    // The focus stays on the row, so the legend's ◀▶ go on working on it.
    const focused = ctx.focus.control({ id, x: box.x - (44 - box.w) / 2, y: box.y - (44 - box.h) / 2, w: 44, h: 44, accept, skip: true, keepFocus: true });
    pressed(ctx, id, box, () => arrow(ctx, rows, box.x + 4, box.y + 2, 4, focused ? ctx.palette.accentText : ctx.palette.ink));
  }

  /** The stat whose row has the focus (or whose arrow was clicked), or null. */
  private focusedStat(): StatId | null {
    const id = this.focus.focused ?? '';
    return STAT_IDS.find((stat) => id === rowId(stat) || id.startsWith(`${rowId(stat)}-`)) ?? null;
  }

  /** The most the stat can have: 32, or what the 66 in all leave it. */
  private reachable(stat: StatId): number {
    const spread = this.spread();
    return Math.min(MAX_STAT_POINTS, pointsOf(spread, stat) + MAX_TOTAL_STAT_POINTS - totalStatPoints(spread));
  }

  /** Whether the stat has all it can have (A then empties it), and that's something. */
  private isFilled(stat: StatId): boolean {
    const points = pointsOf(this.spread(), stat);
    return points > 0 && points >= this.reachable(stat);
  }

  private spread(): StatSpread {
    return this.model?.set.evs ?? {};
  }

  private natureName(): string {
    return this.model?.set.nature || DEFAULT_NATURE;
  }

  /** The stat's points, kept within 0–32 and the 66 in all, kept at once. */
  private setPoints(stat: StatId, value: number): void {
    if (!this.model || !Number.isFinite(value)) return;
    const spread = this.spread();
    const points = Math.max(0, Math.min(value, this.reachable(stat)));
    if (points !== pointsOf(spread, stat)) this.model.points({ ...spread, [stat]: points });
  }

  private openNatures(): void {
    this.choosingNature = true;
    this.focus.focus(cellId(this.natureName()));
  }

  private pickNature(name: string): void {
    this.closeNatures();
    if (name !== this.model?.set.nature) this.model?.nature(name);
  }

  private closeNatures(): void {
    this.choosingNature = false;
    this.focus.focus(NATURE_ID);
  }
}

function pointsOf(spread: StatSpread, stat: StatId): number {
  const value = spread[stat];
  return Number.isFinite(value) ? (value as number) : 0;
}

/**
 * The Stats tab's model for a Pokémon of more than one forme (Mega, Aegislash's Blade and Shield…):
 * the forme shown (the one chosen on its chip, shared with the Calcs tab's `side`, or the one it
 * battles in by default), its stats and a line about it. Null for a Pokémon of one forme.
 */
export function formeStats(
  calc: DamageCalc,
  state: CalcState,
  set: PokemonSet,
  side: 'yours' | 'rival',
  format: string,
  megaNote: string,
): Pick<StatsModel, 'baseStats' | 'note' | 'formes'> | null {
  const formes = calc.formes(set);
  const shown = calc.forme(set, null, state.forme(side));
  if (formes.length < 2 || !shown) return null;
  const switching = SWITCHING_NOTES[formes[0].name.toLowerCase().split('-')[0]];
  const holdsStone = !!megaNote;
  const note =
    switching ??
    (shown.mega ? (holdsStone && megaNote.includes(shown.name) ? megaNote : `${shown.ability} · needs its own Mega Stone`) : holdsStone ? 'Before Mega Evolving' : '');
  return {
    baseStats: shown.baseStats,
    note,
    formes: { labels: formes.map((forme) => forme.label), index: formes.findIndex((forme) => forme.name === shown.name), show: (index) => state.setForme(side, format, formes[index].name) },
  };
}
