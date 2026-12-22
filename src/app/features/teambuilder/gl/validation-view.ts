import { computed, inject } from '@angular/core';
import { ChampionsDex, DexSpecies } from '@core/dex/champions-dex';
import { Rgba, rgba, withAlpha } from '@core/gl/gl-renderer';
import { STAGE_H, STAGE_W } from '@core/gl/gl-stage';
import { ImagePriority } from '@core/gl/sprite-bitmaps';
import { ListRow, ListView, UiContext, arrowButton, label } from '@core/gl/ui/retro-kit';
import { drawChip, drawKeyButton, menuFocus, menuPanel } from '@core/gl/ui/menu-kit';
import { Team } from '@features/teambuilder/models/team';
import { TeamValidation } from '@features/teambuilder/state/team-validation';
import { WHITE, WrapCache, arrow, entrance } from './tb-draw';
import { shortFormat } from './team-grid-view';

/** The box: as tall as the answer needs, its list from LIST_TOP. */
const BOX = { x: 200, w: 880 };
const PAD = 36;
const LIST_TOP = 170;
const ROW_H = 72;
const ROW_GAP = 8;
const ROWS = 4;
/** A valid team's mark, green in every theme (an accent can be red, as a rejected team's is). */
const VALID_FILL: Rgba = rgba('#1e7b3c');
/** Its check as pixel art: the console's font has none. */
const CHECK = ['.......xx', '......xxx', 'xx...xxx.', 'xxx.xxx..', '.xxxxx...', '..xxx....', '...x.....'];
/** A reason's text, the largest of these that shows it whole in its row. */
const REASON_STYLES = [
  { style: { size: 19 }, lineH: 25, lines: 2 },
  { style: { size: 17 }, lineH: 21, lines: 3 },
  { style: { size: 15 }, lineH: 17, lines: 4 },
];
export const VALIDATION_BACK_ID = 'validation-back';

/**
 * What the Showdown server said of a team (TeamValidationPanel on the canvas), as a modal over the
 * team: checking, valid, or rejected with its reasons, a page of them at a time (the d-pad walks them
 * and moves the list past the first or last one shown). It fades and rises in; Close (or B) returns.
 */
export class ValidationView {
  private readonly validation = inject(TeamValidation);
  private readonly dex = inject(ChampionsDex);
  private readonly list = new ListView('problem', ROW_H, ROWS, ROW_GAP, false);
  private readonly wraps = new WrapCache();
  /** When it opened (on the next frame drawn after validate()). */
  private openedAt: number | null = null;

  private readonly status = computed(() => this.validation.result()?.status ?? 'checking');
  private readonly message = computed(() => {
    const result = this.validation.result();
    return !result || result.status === 'checking' ? 'Checking with the Showdown server…' : result.message;
  });
  private readonly problems = computed(() => this.validation.result()?.problems ?? []);

  /** Starts checking a team; the list starts at its top. */
  validate(team: Team): void {
    this.list.start = 0;
    this.openedAt = null;
    this.validation.validate(team);
  }

  draw(ctx: UiContext, team: Team, close: () => void, title = 'Validate'): void {
    const p = ctx.palette;
    this.openedAt ??= ctx.now;
    const shown = entrance(ctx.now, this.openedAt, 0, 220);
    ctx.renderer.rect(0, 0, STAGE_W, STAGE_H, { fill: withAlpha(p.bg, 0.72 * shown) });
    ctx.focus.trap();
    const problems = this.problems();
    const rows = Math.min(ROWS, problems.length);
    const h = LIST_TOP + rows * (ROW_H + ROW_GAP) + 72;
    const box = { ...BOX, h, y: (STAGE_H - h) / 2 + (1 - shown) * 16 };
    menuPanel(ctx, box);

    const x = box.x + PAD;
    const right = box.x + box.w - PAD;
    const format = shortFormat(team.format);
    const chipX = right - ctx.text.measure(format, { size: 16, bold: true }) - 24;
    label(ctx, title, x, box.y + 44, { size: 30, bold: true }, p.ink, { maxWidth: chipX - 20 - x });
    drawChip(ctx, { text: format, tone: 'muted' }, chipX, box.y + 44, 1, 32);
    this.drawVerdict(ctx, team, problems.length, x, box.y, right);

    if (rows > 0) {
      this.list.draw(ctx, x, box.y + LIST_TOP, right - x, problems.length, (row) => this.drawProblem(ctx, row, problems[row.index], team), () => undefined);
    }
    const footY = box.y + h - 62;
    if (problems.length > ROWS) {
      const page = (by: 1 | -1) => this.list.page(by, problems.length, ctx.focus);
      arrowButton(ctx, 'validation-up', { x, y: footY, w: 72, h: 44 }, '▲', this.list.canPage(-1, problems.length), () => page(-1));
      arrowButton(ctx, 'validation-down', { x: x + 82, y: footY, w: 72, h: 44 }, '▼', this.list.canPage(1, problems.length), () => page(1));
      label(ctx, this.list.range(problems.length), x + 172, footY + 22, { size: 17 }, p.muted); // fits: a counter
    }
    // On the d-pad's path too: with no problems it's the only control.
    drawKeyButton(ctx, VALIDATION_BACK_ID, { x: right - 136, y: footY, w: 136, h: 44 }, 'B', 'Close', close, false);
  }

  /** The verdict's mark, what the server said, and the team with how many problems it has. */
  private drawVerdict(ctx: UiContext, team: Team, problems: number, x: number, top: number, right: number): void {
    const p = ctx.palette;
    const status = this.status();
    const checking = status === 'checking';
    const valid = status === 'valid';
    ctx.renderer.rect(x, top + 88, 60, 60, { fill: checking ? p.rim : valid ? VALID_FILL : p.danger, radius: 30 });
    if (valid) arrow(ctx, CHECK, x + 12, top + 104, 4, WHITE);
    else label(ctx, checking ? '…' : '!', x + 30, top + 118, { size: 32, bold: true }, checking ? p.ink : p.contrast, { align: 'center' });
    const left = x + 78;
    const style = { size: 22, bold: true };
    const lines = Math.max(1, this.wraps.get(ctx, this.message(), style, right - left, 2).length);
    const textTop = top + 118 - (lines * 27 + 24) / 2;
    this.wraps.draw(ctx, this.message(), left, textTop, right - left, 27, style, p.ink, 2);
    const count = problems === 0 ? '' : problems === 1 ? ' · 1 problem' : ` · ${problems} problems`;
    label(ctx, team.name + count, left, textTop + lines * 27 + 12, { size: 18 }, p.muted, { maxWidth: right - left });
  }

  /** A problem's row, with the Pokémon it's about when it names one. */
  private drawProblem(ctx: UiContext, row: ListRow, problem: string, team: Team): void {
    const p = ctx.palette;
    const { box, focused } = row;
    ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: focused ? p.select : p.panel, stroke: p.rim, radius: 14, border: 1 });
    const species = this.speciesIn(problem, team);
    const sprite = species ? ctx.images.sprite(species.sprite, false, ImagePriority.Screen) : null;
    if (sprite) ctx.renderer.rect(box.x + 12, box.y + 4, 64, 64, { fill: WHITE, texture: sprite });
    const left = box.x + (species ? 90 : 20);
    const width = box.x + box.w - 16 - left;
    // As large as shows all of it, in the middle of the row.
    const fits = (option: (typeof REASON_STYLES)[number]): boolean => this.wraps.get(ctx, problem, option.style, width, option.lines + 1).length <= option.lines;
    const { style, lineH, lines } = REASON_STYLES.find(fits) ?? REASON_STYLES[REASON_STYLES.length - 1];
    const used = Math.max(1, this.wraps.get(ctx, problem, style, width, lines).length);
    this.wraps.draw(ctx, problem, left, box.y + (box.h - used * lineH) / 2, width, lineH, style, p.ink, lines);
    if (focused) menuFocus(ctx, box, 14);
  }

  /** The team's Pokémon a problem names, by nickname or species (the longest name first: Mewtwo isn't Mew). */
  private speciesIn(problem: string, team: Team): DexSpecies | undefined {
    const named = team.sets
      .flatMap((set) => [set.name, set.species].map((name) => ({ name, species: set.species })))
      .filter(({ name }) => name && problem.includes(name))
      .sort((a, b) => b.name.length - a.name.length)[0];
    return named && this.dex.species(named.species);
  }
}
