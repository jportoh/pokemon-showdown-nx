import { inject } from '@angular/core';
import { ChampionsDex } from '@core/dex/champions-dex';
import { CanvasFocus } from '@core/gl/canvas-ui';
import { withAlpha } from '@core/gl/gl-renderer';
import { STAGE_H, STAGE_W } from '@core/gl/gl-stage';
import { HOLD_FILL, HoldAction } from '@core/gl/ui/hold-action';
import { drawKeyButton, drawSprite, menuPanel } from '@core/gl/ui/menu-kit';
import { Box, ListRow, ListView, UiContext, label } from '@core/gl/ui/retro-kit';
import { ROLE_KEYS } from '@core/input/console-keys';
import { KeyboardNavigation } from '@core/input/keyboard-navigation';
import type { PokemonSet, Team } from '@features/teambuilder/models/team';
import { TeamStore } from '@features/teambuilder/state/team-store';
import { restoreVersion } from '@features/tracking/data/restore-version';
import { Tally, fewBattles, results, total } from '@features/tracking/data/team-stats';
import { findVersion } from '@features/tracking/data/team-version';
import { Change, PokemonChange, nearestVersion, versionChanges } from '@features/tracking/data/version-changes';
import type { TrackedTeam } from '@features/tracking/models/tracking';
import { timeAgo } from '@features/replays/data/replay-rows';
import { percent, resultFill, score } from './performance-marks';
import { EDIT_BODY_BOTTOM, EDIT_BODY_Y, EDIT_RIGHT, EDIT_X, RIGHT, WHITE, arrow, entrance, menuCard, shortcutButton } from './tb-draw';
import { battleCount } from './tracking-chip';

const LIST_W = 480;
const CANCEL_ID = 'version-cancel';
const LINE_H = 44;
const WHAT: Readonly<Record<Change['what'], string>> = { item: 'Item', ability: 'Ability', nature: 'Nature', move: 'Move', stats: 'Stats' };

/** A version as its row and its card show it. */
interface Row {
  /** null: the team as it is now, with changes no version has. */
  number: number | null;
  sets: readonly PokemonSet[];
  at: number | null;
  battles: number;
  /** On the ladder. */
  record: Tally;
  /** The team is like this now. */
  inUse: boolean;
  /** From the version before it; null in the first one. */
  before: { number: number; changes: PokemonChange[] } | null;
}

/**
 * The versions a tracked team has been played in, the newest first, each with its results and what it
 * changed; + takes the team back to the one shown, after a question that says what changes in it.
 * Going back loses nothing that was played. Changes not played yet are in no version, so losing them
 * is said, and that + is held.
 */
export class VersionsView {
  private readonly dex = inject(ChampionsDex);
  private readonly teams = inject(TeamStore);
  private readonly hold = new HoldAction(inject(KeyboardNavigation), ROLE_KEYS.trackTeam.button);
  private readonly list = new ListView('perf-version', 78, 5, 9);
  private shown = 0;
  /** The rows, and what they were worked out from: neither changes from frame to frame. */
  private rows: Row[] = [];
  private from: { history: TrackedTeam; sets: readonly PokemonSet[] } | null = null;
  /** The question open: the version to go back to and what that changes. */
  private question: { row: Row; changes: PokemonChange[]; unplayed: boolean; at: number | null } | null = null;

  constructor(private readonly focus: CanvasFocus) {}

  open(): void {
    this.question = null;
    this.shown = 0;
    this.list.start = 0;
    this.focus.focus('perf-version-0');
  }

  get isAsking(): boolean {
    return this.question !== null;
  }

  /** Whether the version shown isn't the team as it is now, so there's something to go back to. */
  get canGoBack(): boolean {
    const row = this.rows[this.shown];
    return !!row && !row.inUse;
  }

  /** +: asks, or agrees to what was asked. */
  press(team: Team): void {
    if (this.question?.unplayed) return this.hold.press();
    if (this.question) return this.goBack(team);
    if (!this.canGoBack) return;
    const row = this.rows[this.shown];
    this.hold.reset();
    this.question = { row, changes: versionChanges(team.sets, row.sets), unplayed: this.rows[0].number === null, at: null };
    this.focus.focus(CANCEL_ID);
  }

  /** B: closes the question; false when there's none. */
  cancel(): boolean {
    if (!this.question) return false;
    this.question = null;
    this.focus.focus(`perf-version-${this.shown}`);
    return true;
  }

  private goBack(team: Team): void {
    if (!this.question) return;
    const { number, sets } = this.question.row;
    this.question = null;
    const restored = restoreVersion(team.sets, sets);
    this.teams.setSets(team.id, restored);
    // The row of the changes not played yet is gone: the focus stays on the version.
    if (this.from) this.update({ ...team, sets: restored }, this.from.history);
    this.shown = Math.max(0, this.rows.findIndex((row) => row.number === number));
    this.list.reveal(this.shown, this.rows.length);
    this.focus.focus(`perf-version-${this.shown}`);
  }

  draw(ctx: UiContext, team: Team, history: TrackedTeam): void {
    if (this.hold.step(ctx.now, this.question?.unplayed === true)) {
      this.goBack(team);
      team = this.teams.team(team.id) ?? team;
    }
    this.update(team, history);
    const p = ctx.palette;
    this.shown = Math.min(this.shown, this.rows.length - 1);
    label(ctx, 'Newest first', EDIT_X + 4, EDIT_BODY_Y + 14, { size: 20, bold: true }, p.ink, { maxWidth: 240 });
    if (this.rows.length > this.list.visible) label(ctx, this.list.range(this.rows.length), EDIT_X + LIST_W - 36, EDIT_BODY_Y + 14, { size: 16 }, p.muted, { align: 'right', maxWidth: 160 });
    const show = (index: number): void => {
      this.shown = index;
    };
    this.list.draw(ctx, EDIT_X, EDIT_BODY_Y + 36, LIST_W, this.rows.length, (row) => this.drawRow(ctx, row), show);
    this.drawDetail(ctx, team);
    if (this.question) this.drawQuestion(ctx, team);
  }

  private update(team: Team, history: TrackedTeam): void {
    if (this.from?.history === history && this.from.sets === team.sets) return;
    this.from = { history, sets: team.sets };
    const { versions, battles } = history;
    const inUse = findVersion(versions, team.sets);
    const edited = inUse ? undefined : nearestVersion(versions, team.sets);
    const rows = versions.map(({ number, sets, at }, i): Row => {
      const played = battles.filter((battle) => battle.started && battle.version === number);
      const before = versions[i - 1];
      return {
        number, sets, at,
        battles: played.length,
        record: results(played.filter(({ kind }) => kind !== 'challenge')),
        inUse: number === inUse?.number,
        before: before ? { number: before.number, changes: versionChanges(before.sets, sets) } : null,
      };
    });
    if (edited) {
      rows.push({ number: null, sets: team.sets, at: null, battles: 0, record: results([]), inUse: true, before: { number: edited.number, changes: versionChanges(edited.sets, team.sets) } });
    }
    this.rows = rows.reverse();
  }

  private drawRow(ctx: UiContext, { box, index, focused }: ListRow): void {
    const p = ctx.palette;
    if (focused) this.shown = index;
    const row = this.rows[index];
    const on = this.shown === index;
    ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: on ? p.select : p.panel, stroke: on ? p.accentText : p.rim, border: on ? 3 : 1, radius: 16 });
    const cy = box.y + box.h / 2;
    ctx.renderer.rect(box.x + 14, cy - 24, 58, 48, { fill: row.inUse ? p.accent : withAlpha(p.hero, 0.6), radius: 12 });
    label(ctx, row.number === null ? 'new' : `v${row.number}`, box.x + 43, cy, { size: row.number === null ? 18 : 22, bold: true }, row.inUse ? WHITE : p.ink, { align: 'center', maxWidth: 52 });
    const x = box.x + 88;
    const width = label(ctx, title(row), x, cy - 13, { size: 21, bold: true }, p.ink, { maxWidth: 180 });
    if (row.inUse) {
      ctx.renderer.rect(x + width + 10, cy - 25, 66, 24, { fill: p.accent, radius: 12 });
      label(ctx, 'In use', x + width + 43, cy - 13, { size: 14, bold: true }, WHITE, { align: 'center', maxWidth: 58 });
    }
    label(ctx, row.number === null ? 'A new version when you play it' : battleCount(row.battles), x, cy + 15, { size: 17 }, p.muted, { maxWidth: 270 });
    if (row.number === null) return;
    // Under 10 battles the score says it all (fewBattles).
    const few = fewBattles(row.record);
    const right = box.x + box.w - 18;
    label(ctx, total(row.record) === 0 ? '–' : few ? score(row.record) : percent(row.record.wins / total(row.record)), right, cy - 12, { size: 25, bold: true }, p.ink, { align: 'right', maxWidth: 110 });
    label(ctx, total(row.record) === 0 ? 'no ladder' : few ? 'won–lost' : score(row.record), right, cy + 16, { size: 16 }, p.muted, { align: 'right', maxWidth: 110 });
  }

  /** The version shown: its Pokémon, what it changed, and the way back to it. */
  private drawDetail(ctx: UiContext, team: Team): void {
    const p = ctx.palette;
    const row = this.rows[this.shown];
    if (!row) return;
    const left = EDIT_X + LIST_W + 20;
    const card = { x: left, y: EDIT_BODY_Y, w: EDIT_RIGHT - left, h: EDIT_BODY_BOTTOM - EDIT_BODY_Y };
    menuCard(ctx, card);
    const x = card.x + 24;
    const w = card.w - 48;
    label(ctx, title(row), x, card.y + 36, { size: 28, bold: true }, p.ink, { maxWidth: w / 2 });
    if (row.at !== null) label(ctx, `first played ${timeAgo((Date.now() - row.at) / 1000)}`, x + w, card.y + 38, { size: 17 }, p.muted, { align: 'right', maxWidth: w / 2 - 20 });
    row.sets.forEach((set, i) => drawSprite(ctx, this.spriteOf(set.species), x - 6 + i * (w / 6), card.y + 60, 92, 1));
    label(ctx, row.before ? `What changed from version ${row.before.number}` : 'The first version played', x, card.y + 180, { size: 20, bold: true }, p.ink, { maxWidth: w });
    if (row.before) this.drawChanges(ctx, row.before.changes, { x, y: card.y + 204, w, h: 0 }, 5);
    const bottom = card.y + card.h - 43;
    if (row.inUse) {
      label(ctx, 'This is the team as it is now.', x, bottom, { size: 18 }, p.muted, { maxWidth: w });
      return;
    }
    const box = { x: x + w - 300, y: bottom - 23, w: 300, h: 46 };
    shortcutButton(ctx, 'version-back', box, ROLE_KEYS.trackTeam.label, `Go back to version ${row.number}`, { size: 18, primary: true, accept: () => this.press(team) });
  }

  private drawChanges(ctx: UiContext, changes: readonly PokemonChange[], area: Box, max: number): void {
    const p = ctx.palette;
    const { x, w } = area;
    const lines = changes.flatMap((pokemon): { pokemon: PokemonChange; change: Change | null; first: boolean }[] =>
      pokemon.kind === 'changed' ? pokemon.changes.map((change, i) => ({ pokemon, change, first: i === 0 })) : [{ pokemon, change: null, first: true }],
    );
    lines.slice(0, max).forEach(({ pokemon, change, first }, i) => {
      const y = area.y + i * LINE_H;
      const cy = y + LINE_H / 2;
      if (first) {
        if (i > 0) ctx.renderer.rect(x, y, w, 1, { fill: p.rim });
        drawSprite(ctx, this.spriteOf(pokemon.species), x - 4, cy - 22, 44, 1);
        label(ctx, pokemon.species, x + 46, cy, { size: 18, bold: true }, p.ink, { maxWidth: 134 });
      }
      if (!change) {
        const added = pokemon.kind === 'added';
        ctx.renderer.rect(x + 190, cy - 13, 88, 26, { fill: resultFill(ctx, added ? 'win' : 'loss'), radius: 13 });
        label(ctx, added ? 'Added' : 'Removed', x + 234, cy, { size: 15, bold: true }, p.contrast, { align: 'center', maxWidth: 74 });
        return;
      }
      label(ctx, WHAT[change.what], x + 190, cy, { size: 15 }, p.muted, { maxWidth: 54 });
      const room = w - 250;
      const width = label(ctx, change.from || 'none', x + 250, cy, { size: 17 }, p.muted, { maxWidth: room / 2 - 16, minSize: 13 });
      arrow(ctx, RIGHT, x + 250 + width + 10, cy - 7, 2, p.accentText);
      label(ctx, change.to || 'none', x + 250 + width + 28, cy, { size: 18, bold: true }, p.ink, { maxWidth: room - width - 30, minSize: 13 });
    });
    if (lines.length > max) label(ctx, `and ${lines.length - max} more`, x + 46, area.y + max * LINE_H + 14, { size: 16 }, p.muted, { maxWidth: 200 });
  }

  private drawQuestion(ctx: UiContext, team: Team): void {
    const question = this.question;
    if (!question) return;
    const p = ctx.palette;
    question.at ??= ctx.now;
    const shown = entrance(ctx.now, question.at, 0, 220);
    ctx.renderer.rect(0, 0, STAGE_W, STAGE_H, { fill: withAlpha(p.bg, 0.72 * shown) });
    ctx.focus.trap();
    const box = { x: 250, y: 120 + (1 - shown) * 16, w: 780, h: 480 };
    menuPanel(ctx, box);
    const { row, changes, unplayed } = question;
    const x = box.x + 36;
    const w = box.w - 72;
    label(ctx, `Go back to version ${row.number}?`, x, box.y + 46, { size: 30, bold: true }, p.ink, { maxWidth: w });
    label(ctx, 'This changes in your team:', x, box.y + 86, { size: 19 }, p.muted, { maxWidth: w });
    this.drawChanges(ctx, changes, { x, y: box.y + 106, w, h: 0 }, 4);
    const y = box.y + 330;
    ctx.renderer.rect(x, y, w, 60, { fill: p.panel, stroke: unplayed ? p.danger : p.rim, border: unplayed ? 2 : 1, radius: 14 });
    const text = unplayed ? "Your last changes haven't been played: no version has them, so they'll be lost." : 'No battles or versions are lost: you can come back to the one in use now.';
    label(ctx, text, x + 18, y + 30, { size: 18, bold: unplayed }, unplayed ? p.danger : p.ink, { maxWidth: w - 36 });
    const by = box.y + box.h - 66;
    drawKeyButton(ctx, CANCEL_ID, { x, y: by, w: 150, h: 46 }, 'B', 'Cancel', () => this.cancel(), false);
    shortcutButton(ctx, 'version-accept', { x: x + w - 250, y: by, w: 250, h: 46 }, ROLE_KEYS.trackTeam.label, unplayed ? 'Hold to go back' : 'Go back', {
      size: 19,
      primary: !unplayed,
      accept: () => this.press(team),
      held: { progress: this.hold.progress, color: HOLD_FILL },
    });
  }

  private spriteOf(species: string): string {
    return this.dex.species(species)?.sprite ?? '';
  }
}

const title = (row: Row): string => (row.number === null ? 'Your changes' : `Version ${row.number}`);
