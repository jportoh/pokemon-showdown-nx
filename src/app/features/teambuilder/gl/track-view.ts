import { computed, inject } from '@angular/core';
import { ChampionsDex } from '@core/dex/champions-dex';
import { Rgba, rgba, withAlpha } from '@core/gl/gl-renderer';
import { STAGE_H, STAGE_W } from '@core/gl/gl-stage';
import { ImagePriority } from '@core/gl/sprite-bitmaps';
import { ACCEPT_FILL, HOLD_FILL, HoldAction } from '@core/gl/ui/hold-action';
import { drawKeyButton, menuPanel } from '@core/gl/ui/menu-kit';
import { Box, UiContext, label } from '@core/gl/ui/retro-kit';
import { ROLE_KEYS } from '@core/input/console-keys';
import { KeyboardNavigation } from '@core/input/keyboard-navigation';
import { Team } from '@features/teambuilder/models/team';
import { TeamValidation } from '@features/teambuilder/state/team-validation';
import type { TrackingSummary } from '@features/tracking/models/tracking';
import { WHITE, entrance, shortcutButton } from './tb-draw';
import { shortFormat } from './team-grid-view';
import { battleCount, trackingChart } from './tracking-chip';

export const TRACK_CANCEL_ID = 'track-cancel';
/** The team valid, green in every theme (as in Validate). */
const VALID_INK: Rgba = rgba('#1e7b3c');

/** What tracking a team means, before agreeing to it; the last one can't be undone. */
const FACTS: readonly { title: string; text: string }[] = [
  { title: 'Every battle counts from now on', text: 'Its result, the Pokémon you bring and the moves they use.' },
  { title: 'Changes make versions', text: 'Edit the team freely: a new version starts when you play it.' },
  { title: "Tracking can't be turned off", text: 'It ends only if you delete the team, and its history goes with it.' },
];
const FACT_H = 72;
const FACT_STEP = 80;

/**
 * The two questions tracking asks, as modals over the team, each confirmed by holding its button:
 * tracking a team (it can't be turned off, and the team has to be valid: the server is asked as it
 * opens, and + does nothing until it says so), and deleting a tracked one (its history goes too).
 */
export class TrackView {
  private readonly dex = inject(ChampionsDex);
  private readonly validation = inject(TeamValidation);
  private readonly navigation = inject(KeyboardNavigation);
  private readonly trackHold = new HoldAction(this.navigation, ROLE_KEYS.trackTeam.button);
  private readonly deleteHold = new HoldAction(this.navigation, 'buttonZR');
  /** When it opened (on the next frame drawn after open…()). */
  private openedAt: number | null = null;

  private readonly status = computed(() => this.validation.result()?.status ?? 'checking');

  /** Asks to track a team: the server starts checking it. */
  openTrack(team: Team): void {
    this.reset();
    this.validation.validate(team);
  }

  /** Asks to delete a tracked team. */
  openDelete(): void {
    this.reset();
  }

  /** The server turned the team down, or couldn't be asked: Validate shows why. */
  refused(): boolean {
    return this.status() === 'invalid' || this.status() === 'error';
  }

  pressTrack(): void {
    if (this.status() === 'valid') this.trackHold.press();
  }

  pressDelete(): void {
    this.deleteHold.press();
  }

  /** Every frame it's shown: true on the one its button fills up. */
  stepTrack(now: number, shown: boolean): boolean {
    return this.trackHold.step(now, shown && this.status() === 'valid');
  }

  stepDelete(now: number, shown: boolean): boolean {
    return this.deleteHold.step(now, shown);
  }

  drawTrack(ctx: UiContext, team: Team, close: () => void): void {
    const p = ctx.palette;
    const box = this.drawModal(ctx, team, 540, 'Track this team?', close);
    const valid = this.status() === 'valid';
    const right = box.x + box.w;
    const verdict = valid ? `Valid for ${shortFormat(team.format)}` : 'Checking it with Showdown…';
    label(ctx, verdict, right, box.y + 84, { size: 18, bold: true }, valid ? this.validInk(ctx) : p.muted, { align: 'right', maxWidth: 320 });
    FACTS.forEach((fact, i) => {
      const y = box.y + 206 + i * FACT_STEP;
      const warning = i === FACTS.length - 1;
      ctx.renderer.rect(box.x, y, box.w, FACT_H, { fill: p.panel, stroke: warning ? p.danger : p.rim, border: warning ? 2 : 1, radius: 14 });
      ctx.renderer.rect(box.x + 16, y + 18, 36, 36, { fill: warning ? p.danger : p.accent, radius: 18 });
      const cy = y + FACT_H / 2;
      if (warning) label(ctx, '!', box.x + 34, cy, { size: 22, bold: true }, p.contrast, { align: 'center' }); // fits: a mark
      else if (i === 0) trackingChart(ctx, box.x + 23, cy, 2, WHITE);
      else label(ctx, 'v2', box.x + 34, cy, { size: 16, bold: true }, WHITE, { align: 'center' }); // fits: a mark
      label(ctx, fact.title, box.x + 68, y + 24, { size: 19, bold: true }, p.ink, { maxWidth: box.w - 84 });
      label(ctx, fact.text, box.x + 68, y + 50, { size: 16 }, p.muted, { maxWidth: box.w - 84 });
    });
    shortcutButton(ctx, 'track-hold', this.holdBox(box), ROLE_KEYS.trackTeam.label, valid ? 'Hold to track' : 'Checking…', {
      size: 19,
      primary: true,
      disabled: !valid,
      accept: () => this.pressTrack(),
      held: { progress: this.trackHold.progress, color: ACCEPT_FILL },
    });
  }

  drawDelete(ctx: UiContext, team: Team, tracked: TrackingSummary, close: () => void): void {
    const p = ctx.palette;
    const box = this.drawModal(ctx, team, 372, 'Delete this team and its history?', close);
    const { battles, versions } = tracked;
    const lost = `${versions} version${versions === 1 ? '' : 's'} and ${battleCount(battles)} will be lost for good.`;
    label(ctx, battles === 0 ? "It's being tracked, with no battles yet." : lost, box.x, box.y + 226, { size: 21, bold: true }, p.danger, { maxWidth: box.w });
    label(ctx, "The replays saved on Showdown aren't deleted.", box.x, box.y + 258, { size: 18 }, p.muted, { maxWidth: box.w });
    shortcutButton(ctx, 'track-hold', this.holdBox(box), 'ZR', 'Hold to delete', {
      size: 19,
      accept: () => this.pressDelete(),
      held: { progress: this.deleteHold.progress, color: HOLD_FILL },
    });
  }

  private reset(): void {
    this.openedAt = null;
    this.trackHold.reset();
    this.deleteHold.reset();
  }

  /** The verdict's green, or the theme's ink where that green doesn't read (dark panels). */
  private validInk(ctx: UiContext): Rgba {
    const [r, g, b] = ctx.palette.panel;
    return r + g + b > 1.5 ? VALID_INK : ctx.palette.ink;
  }

  /** The page dimmed, the box, its question, the team (name and Pokémon) and Cancel; returns the box inside its margins. */
  private drawModal(ctx: UiContext, team: Team, h: number, title: string, close: () => void): Box {
    const p = ctx.palette;
    this.openedAt ??= ctx.now;
    const shown = entrance(ctx.now, this.openedAt, 0, 220);
    ctx.renderer.rect(0, 0, STAGE_W, STAGE_H, { fill: withAlpha(p.bg, 0.72 * shown) });
    ctx.focus.trap();
    const outer = { x: 250, y: (STAGE_H - h) / 2 + (1 - shown) * 16, w: 780, h };
    menuPanel(ctx, outer);
    const box = { x: outer.x + 36, y: outer.y, w: outer.w - 72, h };
    label(ctx, title, box.x, box.y + 46, { size: 30, bold: true }, p.ink, { maxWidth: box.w });
    label(ctx, team.name, box.x, box.y + 84, { size: 19 }, p.muted, { maxWidth: 340 });
    team.sets.forEach((set, i) => {
      const form = this.dex.mega(set.species, set.item) ?? this.dex.species(set.species);
      const sprite = form ? ctx.images.sprite(form.sprite, false, ImagePriority.Screen) : null;
      const x = box.x + i * 118;
      ctx.renderer.rect(x + 22, box.y + 176, 74, 10, { fill: [0, 0, 0, 0.14], radius: 5, softness: 5 });
      if (sprite) ctx.renderer.rect(x + 14, box.y + 96, 90, 90, { fill: WHITE, texture: sprite });
    });
    // On the d-pad's path: the buttons that confirm are held, never landed on.
    drawKeyButton(ctx, TRACK_CANCEL_ID, { x: box.x, y: box.y + h - 66, w: 150, h: 46 }, 'B', 'Cancel', close, false);
    return box;
  }

  private holdBox(box: Box): Box {
    return { x: box.x + box.w - 250, y: box.y + box.h - 66, w: 250, h: 46 };
  }
}
