import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CanvasFocus, focusInput } from '@core/gl/canvas-ui';
import { Rgba } from '@core/gl/gl-renderer';
import { GlStage, StageFrame } from '@core/gl/gl-stage';
import { STAGE } from '@core/gl/stage-size';
import { ChampionsDex } from '@core/dex/champions-dex';
import { GlTheme } from '@core/gl/ui/gl-theme';
import { drawSprite } from '@core/gl/ui/menu-kit';
import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { PlaySelection } from '@features/play/state/play-selection';
import { Team } from '@features/teambuilder/models/team';
import { TeamStore } from '@features/teambuilder/state/team-store';
import { formatLabel } from '@shared/data/formats';
import { spriteId } from '@shared/utils/sprite-id';
import { Scroller } from '../ui/scroller';
import { MobileTab, TabBar, tabBarHeight } from '../ui/tab-bar';
import { tap } from '../ui/touch';

const MARGIN = 14;
const CARD_H = 104;
const CARD_GAP = 10;
const SLOT = 48;
const CHIP_H = 40;
const WHITE: Rgba = [1, 1, 1, 1];

interface Chip {
  format: string | null;
  text: string;
}

/** A format's name without its generation's tag ("[Gen 9 Champions] VGC 2026 Reg M-D" → "VGC 2026 Reg M-D"). */
export function shortFormat(format: string): string {
  return formatLabel(format).replace(/^\[[^\]]*\]\s*/, '');
}

/**
 * The Teams tab (mockup "Teambuilder con pestañas"): the player's teams as cards (name, format,
 * their six), filtered by format with chips along the top, scrolled with a finger; New team floats
 * over the tab bar. A card opens its team.
 */
@Component({
  selector: 'app-mobile-teams-scene',
  template: '',
})
export class MobileTeamsScene {
  private readonly router = inject(Router);
  private readonly stage = inject(GlStage);
  private readonly theme = inject(GlTheme);
  private readonly store = inject(TeamStore);
  private readonly dex = inject(ChampionsDex);
  private readonly selection = inject(PlaySelection);

  private readonly focus = new CanvasFocus();
  private readonly tabBar = new TabBar();
  private readonly scroller = new Scroller();
  /** The format shown, or null for every team. */
  private readonly filter = signal<string | null>(null);

  /** All, then each format the teams are in, the most used first. */
  private readonly chips = computed((): Chip[] => {
    const teams = this.store.teams();
    const counts = new Map<string, number>();
    for (const team of teams) counts.set(team.format, (counts.get(team.format) ?? 0) + 1);
    const formats = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    return [{ format: null, text: `All · ${teams.length}` }, ...formats.map(([format, count]) => ({ format, text: `${shortFormat(format)} · ${count}` }))];
  });

  private readonly shown = computed(() => {
    const filter = this.filter();
    return this.store.teams().filter((team) => filter === null || team.format === filter);
  });

  constructor() {
    const hide = this.stage.show({
      draw: (frame) => this.draw(frame),
      input: (action) => focusInput(this.focus, action) ?? false,
      click: (x, y) => tap(this.focus, x, y),
      hover: (x, y) => this.focus.hover(x, y),
      drag: (_dx, dy, ended) => this.scroller.drag(dy, ended),
    });
    inject(DestroyRef).onDestroy(() => {
      hide();
      this.stage.whenReady((resources) => this.tabBar.dispose(resources));
    });
  }

  private draw(frame: StageFrame): void {
    const p = this.theme.palette();
    const ctx: UiContext = { ...frame, focus: this.focus, palette: p };
    const { renderer } = frame;
    renderer.begin(frame.now / 1000, p.bg, p.rim);
    this.focus.begin();
    const headerBottom = this.drawHeader(ctx);
    const chipsBottom = this.drawChips(ctx, headerBottom + 12);
    const list = { x: 0, y: chipsBottom + 12, w: STAGE.w, h: STAGE.h - tabBarHeight() - chipsBottom - 12 };
    this.drawList(ctx, list, frame.dt);
    this.drawNewTeam(ctx);
    this.tabBar.draw(ctx, 'teams', (tab) => this.go(tab));
    this.focus.end();
    renderer.end();
  }

  private go(tab: MobileTab): void {
    void this.router.navigateByUrl(`/${tab}`);
  }

  private drawHeader(ctx: UiContext): number {
    const p = ctx.palette;
    const top = STAGE.insetTop + 12;
    const bottom = top + 56;
    ctx.renderer.rect(0, 0, STAGE.w, bottom, { fill: p.bar });
    ctx.renderer.rect(0, bottom - 2, STAGE.w, 2, { fill: p.outline });
    label(ctx, 'Teambuilder', 16, top + 27, { size: 20, bold: true }, p.ink); // fits: the screen's fixed title
    return bottom;
  }

  /** The format chips, as many as fit on one line. Returns their bottom. */
  private drawChips(ctx: UiContext, top: number): number {
    const p = ctx.palette;
    const style = { size: 14, bold: false };
    let x = MARGIN;
    for (const chip of this.chips()) {
      const on = chip.format === this.filter();
      const w = Math.min(STAGE.w - MARGIN * 2, ctx.text.measure(chip.text, { ...style, bold: on }) + 30);
      if (x + w > STAGE.w - MARGIN) break;
      const box = { x, y: top, w, h: CHIP_H };
      const id = `chip-${chip.format ?? 'all'}`;
      const focused = ctx.focus.control({ id, ...box, accept: () => this.setFilter(chip.format) });
      pressed(ctx, id, box, () => {
        ctx.renderer.rect(box.x, box.y, box.w, box.h, {
          fill: on ? p.accent : p.panel,
          stroke: focused ? p.focus : on ? p.accentHover : p.outline,
          border: focused ? 3 : 2,
          radius: CHIP_H / 2,
        });
        label(ctx, chip.text, box.x + box.w / 2, box.y + CHIP_H / 2, { ...style, bold: on }, on ? WHITE : p.ink, { align: 'center', maxWidth: box.w - 20 });
      });
      x += w + 8;
    }
    return top + CHIP_H;
  }

  private setFilter(format: string | null): void {
    this.filter.set(format);
    this.scroller.offset = 0;
  }

  /** The cards, in a window the finger scrolls; only the ones in view can be tapped. */
  private drawList(ctx: UiContext, list: Box, dt: number): void {
    const teams = this.shown();
    // Room under the last card for New team, which floats over the list's bottom.
    const content = teams.length * (CARD_H + CARD_GAP) + 76;
    this.scroller.step(dt, list.h, content);
    if (teams.length === 0) {
      const p = ctx.palette;
      label(ctx, this.filter() ? 'No teams in this format' : 'No teams yet', STAGE.w / 2, list.y + 80, { size: 18, bold: true }, p.ink, { align: 'center', maxWidth: STAGE.w - 40 });
      label(ctx, 'Tap New team to build one', STAGE.w / 2, list.y + 108, { size: 14 }, p.muted, { align: 'center', maxWidth: STAGE.w - 40 }); // fits: fixed, under 390
      return;
    }
    ctx.renderer.clip(list);
    teams.forEach((team, i) => {
      const y = list.y + i * (CARD_H + CARD_GAP) - this.scroller.offset;
      if (y + CARD_H < list.y || y > list.y + list.h) return;
      this.drawCard(ctx, team, { x: MARGIN, y, w: STAGE.w - MARGIN * 2, h: CARD_H }, list);
    });
    ctx.renderer.clip(null);
  }

  private drawCard(ctx: UiContext, team: Team, box: Box, list: Box): void {
    const p = ctx.palette;
    const id = `team-${team.id}`;
    // Only the part in the window can be tapped.
    const top = Math.max(box.y, list.y);
    const bottom = Math.min(box.y + box.h, list.y + list.h);
    const focused = ctx.focus.control({ id, x: box.x, y: top, w: box.w, h: bottom - top, accept: () => this.open(team) });
    pressed(ctx, id, box, () => {
      ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.panel, stroke: focused ? p.focus : p.outline, border: focused ? 3 : 2, radius: 12 });
      const format = shortFormat(team.format);
      const formatW = Math.min(150, ctx.text.measure(format, { size: 12 }));
      const name = `${team.favourite ? '★ ' : ''}${team.name || 'Untitled'}`;
      label(ctx, name, box.x + 14, box.y + 24, { size: 17, bold: true }, p.ink, { maxWidth: box.w - 28 - formatW - 12 });
      label(ctx, format, box.x + box.w - 14, box.y + 24, { size: 12 }, p.muted, { align: 'right', maxWidth: 150 });
      const gap = (box.w - 28 - SLOT * 6) / 5;
      for (let i = 0; i < 6; i++) {
        const x = box.x + 14 + i * (SLOT + gap);
        const y = box.y + 44;
        const set = team.sets[i];
        if (!set) {
          ctx.renderer.rect(x, y, SLOT, SLOT, { fill: [0, 0, 0, 0], stroke: p.outline, border: 2, radius: SLOT / 2 });
          continue;
        }
        ctx.renderer.rect(x, y, SLOT, SLOT, { fill: p.select, stroke: p.rim, border: 2, radius: SLOT / 2 });
        const sprite = this.dex.mega(set.species, set.item)?.sprite ?? spriteId(set.species);
        drawSprite(ctx, sprite, x - 8, y - 12, SLOT + 16, 1);
      }
    });
  }

  /** New team: a pill floating over the list's bottom right, above the tab bar. */
  private drawNewTeam(ctx: UiContext): void {
    const p = ctx.palette;
    const w = 150;
    const box = { x: STAGE.w - 18 - w, y: STAGE.h - tabBarHeight() - 16 - 56, w, h: 56 };
    const focused = ctx.focus.control({ id: 'new-team', ...box, accept: () => this.newTeam() });
    pressed(ctx, 'new-team', box, () => {
      ctx.renderer.rect(box.x, box.y + 4, box.w, box.h, { fill: p.accentHover, radius: 28 });
      ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.accent, stroke: focused ? p.focus : p.accentHover, border: focused ? 3 : 2, radius: 28 });
      ctx.renderer.rect(box.x + 24, box.y + 26, 16, 4, { fill: WHITE, radius: 1 });
      ctx.renderer.rect(box.x + 30, box.y + 20, 4, 16, { fill: WHITE, radius: 1 });
      label(ctx, 'New team', box.x + 50, box.y + 28, { size: 17, bold: true }, WHITE); // fits: fixed, in its 150
    });
  }

  /** A new empty team in the format shown (or the Battle page's), opened. */
  private newTeam(): void {
    const format = this.filter() ?? this.selection.format();
    const id = this.store.create(this.store.nextUntitledName(), format, []);
    void this.router.navigateByUrl(`/teams/${id}`);
  }

  private open(team: Team): void {
    void this.router.navigateByUrl(`/teams/${team.id}`);
  }
}
