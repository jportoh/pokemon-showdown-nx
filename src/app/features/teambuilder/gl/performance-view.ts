import { inject } from '@angular/core';
import { ChampionsDex } from '@core/dex/champions-dex';
import { CanvasFocus } from '@core/gl/canvas-ui';
import { Rgba, rgba, withAlpha } from '@core/gl/gl-renderer';
import { STAGE_W } from '@core/gl/gl-stage';
import { drawSprite } from '@core/gl/ui/menu-kit';
import { Box, ListRow, ListView, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import type { Team } from '@features/teambuilder/models/team';
import { Standout, standouts } from '@features/tracking/data/standouts';
import { FEW_BATTLES, Matchup, PokemonStats, RATE_BATTLES, Tally, TeamStats, fewBattles, hasRate, total, winRate } from '@features/tracking/data/team-stats';
import type { BattleOutcome } from '@features/tracking/models/tracking';
import { TeamPerformance } from '@features/tracking/state/team-performance';
import { conditionColor, namedCondition } from '@features/battle/state/field-conditions';
import { EDIT_BODY_BOTTOM, EDIT_BODY_Y, EDIT_RIGHT, EDIT_X, WHITE, entrance, fadeIn, menuCard, tabStrip, typeRgba } from './tb-draw';
import { TrackingStore } from '@features/tracking/state/tracking-store';
import { percent, resultFill, score } from './performance-marks';
import { VersionsView } from './versions-view';
import { battleCount } from './tracking-chip';

export type PerformanceTab = 'overview' | 'pokemon' | 'matchups' | 'versions';

const TABS: readonly { tab: PerformanceTab; text: string }[] = [
  { tab: 'overview', text: 'Overview' },
  { tab: 'pokemon', text: 'Pokémon' },
  { tab: 'matchups', text: 'Matchups' },
  { tab: 'versions', text: 'Versions' },
];

const RESULT_LETTER: Readonly<Record<BattleOutcome, string>> = { win: 'W', loss: 'L', tie: 'T' };

const BODY_H = EDIT_BODY_BOTTOM - EDIT_BODY_Y;
const PAD = 24;
const ROW_H = 78;

const shareOf = (part: number, whole: number): number => (whole === 0 ? 0 : part / whole);

/**
 * A tracked team's performance, in tabs that go from the answer to the detail: how it's doing and
 * what stands out, what each Pokémon does, what it wins and loses against, and its versions. A rate always comes with
 * how many battles are behind it.
 */
export class PerformanceView {
  private readonly dex = inject(ChampionsDex);
  private readonly performance = inject(TeamPerformance);
  tab: PerformanceTab = 'overview';
  /** Only the battles of the version the team is now. */
  private onlyVersion = false;
  private hardestFirst = false;
  private enteredAt: number | null = null;
  private slot = 0;
  /** The tab was just opened: the focus goes to its first control, once what it has is known. */
  private entering = true;
  /** What stands out and the matchups in order, kept while the statistics are the same ones. */
  private readonly facts = new WeakMap<TeamStats, Standout[]>();
  private readonly hardest = new WeakMap<readonly Matchup[], Matchup[]>();
  private readonly rivals = new ListView('perf-rival', 58, 7, 8);
  private readonly conditions = new ListView('perf-condition', 58, 7, 8);

  private readonly tracking = inject(TrackingStore);
  readonly versions: VersionsView;

  constructor(private readonly focus: CanvasFocus) {
    this.versions = new VersionsView(focus);
  }

  open(): void {
    this.tab = 'overview';
    this.onlyVersion = false;
    this.slot = 0;
    this.show('overview');
  }

  show(tab: PerformanceTab): void {
    this.tab = tab;
    this.enteredAt = null;
    this.entering = tab === 'overview';
    if (tab === 'versions') return this.versions.open();
    this.focus.focus(tab === 'overview' ? 'perf-standout-0' : tab === 'pokemon' ? `perf-pokemon-${this.slot}` : 'perf-rival-0');
  }

  /** L/R. */
  step(by: 1 | -1): void {
    if (this.versions.isAsking) return;
    const next = TABS[TABS.findIndex(({ tab }) => tab === this.tab) + by];
    if (next) this.show(next.tab);
  }

  /** X: the versions are all there on their own tab. */
  pressVersion(): boolean {
    if (this.tab === 'versions') return false;
    this.onlyVersion = !this.onlyVersion;
    this.rivals.start = this.conditions.start = 0;
    return true;
  }

  /** Y, on the matchups. */
  pressOrder(): boolean {
    if (this.tab !== 'matchups') return false;
    this.hardestFirst = !this.hardestFirst;
    this.rivals.start = this.conditions.start = 0;
    this.focus.focus('perf-rival-0');
    return true;
  }

  get isOnlyVersion(): boolean {
    return this.onlyVersion;
  }

  get isHardestFirst(): boolean {
    return this.hardestFirst;
  }

  draw(ctx: UiContext, team: Team, version: number): void {
    this.enteredAt ??= ctx.now;
    const tabsRight = tabStrip(ctx, TABS.map(({ tab, text }) => ({ id: `perf-tab-${tab}`, text, on: tab === this.tab, accept: () => this.show(tab) })), true);
    if (this.tab === 'versions') {
      const history = this.tracking.history(team.id);
      if (!history?.versions.length) return this.drawMessage(ctx, 'No versions yet', 'The first one is made when you play with this team.');
      return this.versions.draw(ctx, team, history);
    }
    const { stats, loaded } = this.performance.of(team, this.onlyVersion ? version : undefined);
    if (!stats) return this.drawMessage(ctx, 'Reading its battles…', percent(loaded));
    if (stats.battles === 0) return this.drawMessage(ctx, 'No battles yet', 'Play with this team: its results, its Pokémon and its matchups show here.');
    if (this.entering) {
      this.entering = false;
      if (this.standouts(stats).length === 0) this.focus.focus('perf-team-0');
    }
    if (stats.battles < FEW_BATTLES) this.drawEarly(ctx, tabsRight + 16, stats.battles);
    if (this.tab === 'overview') this.drawOverview(ctx, stats);
    else if (this.tab === 'pokemon') this.drawPokemon(ctx, stats);
    else this.drawMatchups(ctx, stats);
    fadeIn(ctx, { x: 0, y: EDIT_BODY_Y, w: STAGE_W, h: BODY_H }, entrance(ctx.now, this.enteredAt, 0, 200));
  }

  /** Beside the tabs while there are few battles: what the page says is worth little yet. */
  private drawEarly(ctx: UiContext, x: number, battles: number): void {
    const p = ctx.palette;
    const box = { x, y: EDIT_BODY_Y - 58, w: EDIT_RIGHT - x, h: 36 };
    const cy = box.y + box.h / 2;
    ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.panel, stroke: p.danger, border: 2, radius: 18 });
    ctx.renderer.rect(box.x + 10, cy - 13, 26, 26, { fill: p.danger, radius: 13 });
    label(ctx, '!', box.x + 23, cy, { size: 17, bold: true }, p.contrast, { align: 'center' }); // fits: a mark
    label(ctx, `Only ${battleCount(battles)}: too few to rely on yet`, box.x + 46, cy, { size: 17 }, p.ink, { maxWidth: box.w - 60, minSize: 14 });
  }

  // ---------------------------------------------------------------- overview

  private drawOverview(ctx: UiContext, stats: TeamStats): void {
    const card = { x: EDIT_X, y: EDIT_BODY_Y, w: 380, h: BODY_H };
    this.drawResults(ctx, card, stats);
    const x = card.x + card.w + 20;
    const w = EDIT_RIGHT - x;
    this.drawStandouts(ctx, { x, y: card.y, w, h: 276 }, stats);
    this.drawTeam(ctx, { x, y: card.y + 292, w, h: BODY_H - 292 }, stats);
  }

  /** How it's doing: the win rate with its results, the latest ones, and the challenges apart. */
  private drawResults(ctx: UiContext, card: Box, stats: TeamStats): void {
    const p = ctx.palette;
    menuCard(ctx, card);
    const x = card.x + PAD;
    const w = card.w - PAD * 2;
    const rate = winRate(stats.record);
    label(ctx, 'Win rate', x, card.y + 34, { size: 20, bold: true }, p.muted); // fits: a heading
    label(ctx, rate === null ? '–' : percent(rate), x, card.y + 100, { size: 84, bold: true }, p.ink); // fits: a percentage
    const count = total(stats.record);
    if (count > 0 && fewBattles(stats.record)) label(ctx, `Only ${battleCount(count)}: it can still change a lot`, x, card.y + 160, { size: 17 }, p.muted, { maxWidth: w });
    else label(ctx, count === 0 ? 'No ladder battles yet' : `in ${battleCount(count)}`, x, card.y + 160, { size: 19 }, p.muted, { maxWidth: w });
    this.splitBar(ctx, { x, y: card.y + 184, w, h: 14 }, stats.record);
    const { wins, losses, ties } = stats.record;
    label(ctx, `${wins} won`, x, card.y + 220, { size: 19, bold: true }, p.ink, { maxWidth: 120 });
    if (ties > 0) label(ctx, `${ties} tied`, x + w / 2, card.y + 220, { size: 19 }, p.ink, { align: 'center', maxWidth: 90 });
    label(ctx, `${losses} lost`, x + w, card.y + 220, { size: 19, bold: true }, p.ink, { align: 'right', maxWidth: 120 });

    label(ctx, `Last ${stats.recent.length}`, x, card.y + 270, { size: 18, bold: true }, p.muted); // fits: a heading
    label(ctx, 'latest on the right', x + w, card.y + 270, { size: 15 }, p.muted, { align: 'right', maxWidth: 180 });
    const step = w / 10;
    stats.recent.forEach((outcome, i) => {
      // Lost sits lower: the run reads without the colours.
      const y = card.y + 290 + (outcome === 'win' ? 0 : 14);
      ctx.renderer.rect(x + i * step, y, step - 5, 34, { fill: resultFill(ctx, outcome), radius: 8 });
      label(ctx, RESULT_LETTER[outcome], x + i * step + (step - 5) / 2, y + 17, { size: 16, bold: true }, p.contrast, { align: 'center' }); // fits: a letter
    });

    ctx.renderer.rect(x, card.y + 366, w, 1, { fill: p.rim });
    label(ctx, 'Friend challenges', x, card.y + 398, { size: 18, bold: true }, p.muted, { maxWidth: w - 90 });
    label(ctx, total(stats.challenges) === 0 ? 'none' : score(stats.challenges), x + w, card.y + 398, { size: 20, bold: true }, p.ink, { align: 'right', maxWidth: 90 });
    label(ctx, 'Not in the win rate or the matchups;', x, card.y + 430, { size: 15 }, p.muted, { maxWidth: w });
    label(ctx, 'they count for how the team is used.', x, card.y + 450, { size: 15 }, p.muted, { maxWidth: w });
  }

  /** What stands out, in words: up to four facts, each opening what it's about. */
  private drawStandouts(ctx: UiContext, area: Box, stats: TeamStats): void {
    const p = ctx.palette;
    label(ctx, 'What stands out', area.x + 4, area.y + 14, { size: 20, bold: true }, p.ink); // fits: a heading
    const found = this.standouts(stats);
    const top = area.y + 34;
    if (found.length === 0) {
      const box = { x: area.x, y: top, w: area.w, h: area.h - 34 };
      menuCard(ctx, box);
      const early = stats.battles < RATE_BATTLES;
      label(ctx, early ? 'Too early to tell' : 'Nothing out of the ordinary', box.x + box.w / 2, box.y + box.h / 2 - 16, { size: 24, bold: true }, p.ink, { align: 'center', maxWidth: box.w - 40 });
      const text = early ? `After ${RATE_BATTLES} battles, what works and what is hardly used shows here.` : 'It uses all it has, and no matchup is far from its win rate.';
      label(ctx, text, box.x + box.w / 2, box.y + box.h / 2 + 18, { size: 18 }, p.muted, { align: 'center', maxWidth: box.w - 40 });
      return;
    }
    const w = (area.w - 16) / 2;
    const h = (area.h - 34 - 14) / 2;
    found.forEach((fact, i) => {
      const box = { x: area.x + (i % 2) * (w + 16), y: top + Math.floor(i / 2) * (h + 14), w: i % 2 === 0 && i === found.length - 1 ? area.w : w, h };
      const { title, text, sprite, disc } = this.describe(fact, stats);
      const id = `perf-standout-${i}`;
      const focused = ctx.focus.control({ id, ...box, accept: () => this.openFact(fact, stats) });
      pressed(ctx, id, box, () => {
        menuCard(ctx, box, focused);
        const mid = box.y + box.h / 2;
        const tone = fact.kind === 'best' ? resultFill(ctx, 'win') : fact.kind === 'worst' ? resultFill(ctx, 'loss') : p.outline;
        ctx.renderer.rect(box.x + 14, mid - 38, 76, 76, { fill: withAlpha(p.hero, 0.45), radius: 16 });
        if (sprite) drawSprite(ctx, sprite, box.x + 14, mid - 40, 76, 1);
        else if (disc) this.conditionMark(ctx, disc, box.x + 52, mid, 25);
        ctx.renderer.rect(box.x + 14, mid + 34, 76, 6, { fill: tone, radius: 3 });
        label(ctx, title, box.x + 106, mid - 15, { size: 20, bold: true }, p.ink, { maxWidth: box.w - 122, minSize: 15 });
        label(ctx, text, box.x + 106, mid + 15, { size: 17 }, p.muted, { maxWidth: box.w - 122, minSize: 14 });
      });
    });
  }

  private standouts(stats: TeamStats): Standout[] {
    let found = this.facts.get(stats);
    if (!found) this.facts.set(stats, (found = standouts(stats)));
    return found;
  }

  private describe(fact: Standout, stats: TeamStats): { title: string; text: string; sprite?: string; disc?: string } {
    if (fact.kind === 'move') {
      const { pokemon, move } = fact;
      return { title: `${move.move} is hardly used`, text: `${pokemon.species}: in ${move.battles} of ${move.chances} battles`, sprite: this.spriteOf(pokemon.species) };
    }
    if (fact.kind === 'benched') {
      const { species, brought, battles } = fact.pokemon;
      return { title: `${species} rarely comes`, text: `Brought to ${brought} of ${battles} battles`, sprite: this.spriteOf(species) };
    }
    const { name, record } = fact.matchup;
    const usual = percent(winRate(stats.record) ?? 0);
    return {
      title: fact.kind === 'worst' ? `Struggles against ${name}` : `Does best against ${name}`,
      text: `Won ${record.wins} of ${total(record)} (usually ${usual})`,
      ...(fact.isCondition ? { disc: name } : { sprite: this.spriteOf(name) }),
    };
  }

  private openFact(fact: Standout, stats: TeamStats): void {
    if (fact.kind === 'move' || fact.kind === 'benched') {
      this.slot = Math.max(0, stats.pokemon.indexOf(fact.pokemon));
      return this.show('pokemon');
    }
    this.show('matchups');
    const list = fact.isCondition ? this.conditions : this.rivals;
    const rows = this.ordered(fact.isCondition ? stats.conditions : stats.rivals);
    const index = rows.indexOf(fact.matchup);
    list.reveal(index, rows.length);
    this.focus.focus(`${list.id}-${index}`);
  }

  /** The six and how often each is brought; each opens its own numbers. */
  private drawTeam(ctx: UiContext, area: Box, stats: TeamStats): void {
    const p = ctx.palette;
    label(ctx, 'How often each is brought', area.x + 4, area.y + 14, { size: 20, bold: true }, p.ink); // fits: a heading
    const gap = 10;
    const w = (area.w - gap * 5) / 6;
    stats.pokemon.forEach((pokemon, i) => {
      const box = { x: area.x + i * (w + gap), y: area.y + 34, w, h: area.h - 34 };
      const id = `perf-team-${i}`;
      const open = (): void => {
        this.slot = i;
        this.show('pokemon');
      };
      const focused = ctx.focus.control({ id, ...box, accept: open });
      pressed(ctx, id, box, () => {
        menuCard(ctx, box, focused);
        const cx = box.x + box.w / 2;
        drawSprite(ctx, this.spriteOf(pokemon.species), cx - 40, box.y + 4, 80, 1);
        label(ctx, pokemon.species, cx, box.y + 96, { size: 16, bold: true }, p.ink, { align: 'center', maxWidth: box.w - 14 });
        const share = shareOf(pokemon.brought, pokemon.battles);
        label(ctx, pokemon.battles === 0 ? 'new' : percent(share), cx, box.y + 124, { size: 24, bold: true }, p.ink, { align: 'center' }); // fits: a percentage
        this.meter(ctx, { x: box.x + 14, y: box.y + box.h - 28, w: box.w - 28, h: 10 }, share);
      });
    });
  }

  // ---------------------------------------------------------------- Pokémon

  private drawPokemon(ctx: UiContext, stats: TeamStats): void {
    const p = ctx.palette;
    const w = 520;
    // A version can have fewer Pokémon than the team now.
    this.slot = Math.max(0, Math.min(this.slot, stats.pokemon.length - 1));
    const gap = (BODY_H - ROW_H * 6) / 5;
    stats.pokemon.forEach((pokemon, i) => {
      const box = { x: EDIT_X, y: EDIT_BODY_Y + i * (ROW_H + gap), w, h: ROW_H };
      const id = `perf-pokemon-${i}`;
      const focused = ctx.focus.control({ id, ...box, accept: () => (this.slot = i) });
      if (focused) this.slot = i;
      pressed(ctx, id, box, () => {
        const on = this.slot === i;
        ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: on ? p.select : p.panel, stroke: on ? p.accentText : p.rim, border: on ? 3 : 1, radius: 16 });
        drawSprite(ctx, this.spriteOf(pokemon.species), box.x + 10, box.y + 2, 72, 1);
        label(ctx, pokemon.species, box.x + 94, box.y + 26, { size: 21, bold: true }, p.ink, { maxWidth: 250 });
        const share = shareOf(pokemon.brought, pokemon.battles);
        this.meter(ctx, { x: box.x + 94, y: box.y + 48, w: 250, h: 12 }, share);
        label(ctx, pokemon.battles === 0 ? 'new' : percent(share), box.x + 416, box.y + 30, { size: 24, bold: true }, p.ink, { align: 'right' }); // fits: a percentage
        label(ctx, 'brought', box.x + 416, box.y + 55, { size: 15 }, p.muted, { align: 'right' }); // fits: a caption
        label(ctx, this.wonWith(pokemon.record), box.x + 502, box.y + 30, { size: 24, bold: true }, p.ink, { align: 'right' }); // fits: a percentage
        label(ctx, 'won', box.x + 502, box.y + 55, { size: 15 }, p.muted, { align: 'right' }); // fits: a caption
      });
    });
    const shown = stats.pokemon[this.slot];
    if (shown) this.drawDetail(ctx, { x: EDIT_X + w + 20, y: EDIT_BODY_Y, w: EDIT_RIGHT - EDIT_X - w - 20, h: BODY_H }, shown);
  }

  /** The win rate with a Pokémon, or just the score while there are too few battles for one. */
  private wonWith(record: Tally): string {
    if (total(record) === 0) return '–';
    return hasRate(record) ? percent(winRate(record) ?? 0) : score(record);
  }

  /** A Pokémon's own numbers: brought, led and won with it, and how many of its battles each move is used in. */
  private drawDetail(ctx: UiContext, card: Box, pokemon: PokemonStats): void {
    const p = ctx.palette;
    menuCard(ctx, card);
    const x = card.x + PAD;
    const w = card.w - PAD * 2;
    drawSprite(ctx, this.spriteOf(pokemon.species), x - 8, card.y + 8, 88, 1);
    label(ctx, pokemon.species, x + 92, card.y + 42, { size: 28, bold: true }, p.ink, { maxWidth: w - 92 });
    label(ctx, `In the team for ${battleCount(pokemon.battles)}`, x + 92, card.y + 72, { size: 17 }, p.muted, { maxWidth: w - 92 });
    const tiles = [
      { name: 'Brought', value: percent(shareOf(pokemon.brought, pokemon.battles)), text: `${pokemon.brought} of ${pokemon.battles}` },
      { name: 'Led', value: percent(shareOf(pokemon.led, pokemon.battles)), text: `${pokemon.led} of ${pokemon.battles}` },
      { name: 'Won with it', value: this.wonWith(pokemon.record), text: hasRate(pokemon.record) ? `${score(pokemon.record)} on ladder` : 'few ladder battles' },
    ];
    const tileW = (w - 24) / 3;
    tiles.forEach((tile, i) => {
      const tx = x + i * (tileW + 12);
      ctx.renderer.rect(tx, card.y + 104, tileW, 112, { fill: withAlpha(p.hero, 0.35), radius: 14 });
      label(ctx, tile.name, tx + 16, card.y + 126, { size: 17 }, p.ink, { maxWidth: tileW - 32 });
      label(ctx, tile.value, tx + 16, card.y + 161, { size: 34, bold: true }, p.ink); // fits: a percentage
      label(ctx, tile.text, tx + 16, card.y + 196, { size: 16 }, p.ink, { maxWidth: tileW - 32 });
    });
    label(ctx, 'Moves', x, card.y + 248, { size: 20, bold: true }, p.ink); // fits: a heading
    label(ctx, 'battles used in, of those it came out with it', x + w, card.y + 248, { size: 16 }, p.muted, { align: 'right', maxWidth: w - 100 });
    pokemon.moves.forEach((move, i) => {
      const y = card.y + 272 + i * 58;
      const type = this.dex.move(move.move)?.type;
      ctx.renderer.rect(x, y + 6, 6, 36, { fill: (type && typeRgba(type)) || p.rim, radius: 3 });
      label(ctx, move.move, x + 18, y + 14, { size: 19, bold: true }, p.ink, { maxWidth: 260 });
      const text = move.chances === 0 ? 'not seen yet' : `${move.battles} of ${move.chances}`;
      label(ctx, text, x + w - 74, y + 14, { size: 17 }, p.muted, { align: 'right', maxWidth: 150 });
      if (move.chances > 0) label(ctx, percent(move.battles / move.chances), x + w, y + 14, { size: 20, bold: true }, p.ink, { align: 'right' }); // fits: a percentage
      this.meter(ctx, { x: x + 18, y: y + 32, w: w - 18, h: 10 }, shareOf(move.battles, move.chances));
    });
  }

  // ---------------------------------------------------------------- matchups

  private drawMatchups(ctx: UiContext, stats: TeamStats): void {
    const w = (EDIT_RIGHT - EDIT_X - 20) / 2;
    const columns = [
      { list: this.rivals, title: 'Their Pokémon', note: 'in their team, brought or not', rows: this.ordered(stats.rivals), x: EDIT_X },
      { list: this.conditions, title: 'What they set up', note: 'weather, terrain, Trick Room, Tailwind', rows: this.ordered(stats.conditions), x: EDIT_X + w + 20 },
    ];
    columns.forEach(({ list, title, note, rows, x }, column) => {
      const p = ctx.palette;
      label(ctx, title, x + 4, EDIT_BODY_Y + 14, { size: 20, bold: true }, p.ink, { maxWidth: 200 });
      // The range leaves room for the list's ▲.
      const long = rows.length > list.visible;
      label(ctx, long ? list.range(rows.length) : note, x + w - (long ? 36 : 4), EDIT_BODY_Y + 14, { size: 16 }, p.muted, { align: 'right', maxWidth: w - 252 });
      if (rows.length === 0) label(ctx, 'None met yet', x + w / 2, EDIT_BODY_Y + 120, { size: 20 }, p.muted, { align: 'center', maxWidth: w - 40 });
      list.draw(ctx, x, EDIT_BODY_Y + 36, w, rows.length, (row) => this.drawMatchup(ctx, row, rows[row.index], column === 1), () => undefined, (_, direction) => {
        const other = columns[1 - column];
        if ((direction === 'right') !== (column === 0) || (direction !== 'left' && direction !== 'right') || other.rows.length === 0) return false;
        ctx.focus.focus(`${other.list.id}-${other.list.start}`);
        return true;
      });
    });
  }

  private drawMatchup(ctx: UiContext, { box, focused }: ListRow, matchup: Matchup, isCondition: boolean): void {
    const p = ctx.palette;
    const cy = box.y + box.h / 2;
    ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: focused ? p.select : p.panel, stroke: focused ? p.accentText : p.rim, border: focused ? 3 : 1, radius: 14 });
    if (isCondition) this.conditionMark(ctx, matchup.name, box.x + 36, cy, 19);
    else drawSprite(ctx, this.spriteOf(matchup.name), box.x + 8, cy - 29, 56, 1);
    label(ctx, matchup.name, box.x + 72, cy, { size: 19, bold: true }, p.ink, { maxWidth: 190 });
    this.splitBar(ctx, { x: box.x + 272, y: cy - 6, w: 150, h: 12 }, matchup.record);
    label(ctx, score(matchup.record), box.x + 498, cy, { size: 19, bold: true }, p.ink, { align: 'right', maxWidth: 70 });
    const few = !hasRate(matchup.record);
    label(ctx, few ? 'few' : percent(winRate(matchup.record) ?? 0), box.x + box.w - 18, cy, { size: few ? 16 : 20, bold: !few }, few ? p.muted : p.ink, { align: 'right', maxWidth: 70 });
  }

  /** The most met first, or the lowest win rate first, with the ones met too few times to tell at the end. */
  private ordered(rows: readonly Matchup[]): readonly Matchup[] {
    if (!this.hardestFirst) return rows;
    const known = this.hardest.get(rows);
    if (known) return known;
    const few = ({ record }: Matchup): number => (hasRate(record) ? 0 : 1);
    const rate = ({ record }: Matchup): number => winRate(record) ?? 0;
    const sorted = [...rows].sort((a, b) => few(a) - few(b) || rate(a) - rate(b));
    this.hardest.set(rows, sorted);
    return sorted;
  }

  // ---------------------------------------------------------------- marks

  /** A share filled from the left, in a blue every theme has: the accent is red in some, as what's lost. */
  private meter(ctx: UiContext, box: Box, share: number): void {
    const p = ctx.palette;
    ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.segmentFree, radius: box.h / 2 });
    if (share > 0) ctx.renderer.rect(box.x, box.y, Math.max(box.h, box.w * share), box.h, { fill: p.lowered, radius: box.h / 2 });
  }

  /** Won from the left and lost from the right, with ties between, a gap apart. */
  private splitBar(ctx: UiContext, box: Box, record: Tally): void {
    const played = total(record);
    if (played === 0) return ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: ctx.palette.segmentFree, radius: box.h / 2 });
    const parts = [
      { count: record.wins, fill: resultFill(ctx, 'win') },
      { count: record.ties, fill: resultFill(ctx, 'tie') },
      { count: record.losses, fill: resultFill(ctx, 'loss') },
    ].filter(({ count }) => count > 0);
    const room = box.w - 3 * (parts.length - 1);
    let x = box.x;
    for (const { count, fill } of parts) {
      const w = (room * count) / played;
      ctx.renderer.rect(x, box.y, w, box.h, { fill, radius: 4 });
      x += w + 3;
    }
  }

  /** A condition as a disc in the battle's colour for it, with its initials. */
  private conditionMark(ctx: UiContext, name: string, cx: number, cy: number, r: number): void {
    ctx.renderer.rect(cx - r, cy - r, r * 2, r * 2, { fill: conditionFill(name), radius: r });
    const initials = name.split(' ').map((word) => word[0]).join('');
    label(ctx, initials, cx, cy, { size: Math.round(r * 0.8), bold: true }, WHITE, { align: 'center' }); // fits: one or two letters
  }

  private spriteOf(species: string): string {
    return this.dex.species(species)?.sprite ?? '';
  }

  private drawMessage(ctx: UiContext, title: string, text: string): void {
    const p = ctx.palette;
    const box = { x: EDIT_X, y: EDIT_BODY_Y, w: EDIT_RIGHT - EDIT_X, h: BODY_H };
    menuCard(ctx, box);
    label(ctx, title, STAGE_W / 2, box.y + box.h / 2 - 18, { size: 28, bold: true }, p.ink, { align: 'center', maxWidth: box.w - 80 });
    label(ctx, text, STAGE_W / 2, box.y + box.h / 2 + 20, { size: 19 }, p.muted, { align: 'center', maxWidth: box.w - 80 });
  }
}

/** The weathers go by name here; the battle's colours by ID. */
const WEATHER_IDS: Readonly<Record<string, string>> = { Sun: 'SunnyDay', Rain: 'RainDance', Snow: 'Snowscape', 'Harsh sun': 'DesolateLand', 'Heavy rain': 'PrimordialSea', 'Strong winds': 'DeltaStream' };
const CONDITION_FILLS = new Map<string, Rgba>();
function conditionFill(name: string): Rgba {
  let fill = CONDITION_FILLS.get(name);
  if (!fill) CONDITION_FILLS.set(name, (fill = rgba(conditionColor(namedCondition(WEATHER_IDS[name] ?? name, 0)))));
  return fill;
}
