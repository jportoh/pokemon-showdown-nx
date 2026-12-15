import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CanvasFocus, focusInput } from '@core/gl/canvas-ui';
import { GlStage, StageFrame } from '@core/gl/gl-stage';
import { STAGE } from '@core/gl/stage-size';
import { ChampionsDex } from '@core/dex/champions-dex';
import { speciesInfo } from '@core/dex/species';
import { GlTheme } from '@core/gl/ui/gl-theme';
import { drawSprite } from '@core/gl/ui/menu-kit';
import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { PlaySelection } from '@features/play/state/play-selection';
import { Team } from '@features/teambuilder/models/team';
import { TeamStore } from '@features/teambuilder/state/team-store';
import { formatLabel } from '@shared/data/formats';
import { spriteId } from '@shared/utils/sprite-id';
import { VIVID, typeTint } from '../ui/phone-theme';
import { Scroller } from '../ui/scroller';
import { MobileTab, TabBar, tabBarHeight } from '../ui/tab-bar';
import { tap } from '../ui/touch';
import { RAISED_DEPTH, card, chip, ctaStyle, gradientHeader, raised } from '../ui/vivid';

const MARGIN = 14;
const CARD_H = 112;
const CARD_GAP = 14;
const SLOT = 46;
const CHIP_H = 40 + RAISED_DEPTH;

interface Chip {
  format: string | null;
  text: string;
}

/** A format's name without its generation's tag ("[Gen 9 Champions] VGC 2026 Reg M-D" → "VGC 2026 Reg M-D"). */
export function shortFormat(format: string): string {
  return formatLabel(format).replace(/^\[[^\]]*\]\s*/, '');
}

/**
 * The Teams tab (mockup "Teambuilder con pestañas", in the Juego móvil look): the player's teams as
 * cards (name, format, their six on their types' colours), filtered by format with chips along the top, scrolled with a finger; New team floats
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
    renderer.beginPlain(p.bg);
    this.focus.begin();
    const headerBottom = this.drawHeader(ctx);
    const chipsBottom = this.drawChips(ctx, headerBottom + 12);
    const list = { x: 0, y: chipsBottom + 8, w: STAGE.w, h: STAGE.h - tabBarHeight() - chipsBottom - 8 };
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
    const count = this.store.teams().length;
    return gradientHeader(ctx, 'Teams', `${count} ${count === 1 ? 'team' : 'teams'}`, false);
  }

  /** The format chips, as many as fit on one line. Returns their bottom. */
  private drawChips(ctx: UiContext, top: number): number {
    const style = { size: 14, bold: true };
    let x = MARGIN;
    for (const one of this.chips()) {
      const w = Math.min(STAGE.w - MARGIN * 2, ctx.text.measure(one.text, style) + 30);
      if (x + w > STAGE.w - MARGIN) break;
      chip(ctx, `chip-${one.format ?? 'all'}`, { x, y: top, w, h: CHIP_H }, one.text, one.format === this.filter(), true, () => this.setFilter(one.format));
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
    const content = teams.length * (CARD_H + CARD_GAP) + 96;
    this.scroller.step(dt, list.h, content);
    if (teams.length === 0) {
      const p = ctx.palette;
      label(ctx, this.filter() ? 'No teams in this format' : 'No teams yet', STAGE.w / 2, list.y + 80, { size: 18, bold: true }, p.ink, { align: 'center', maxWidth: STAGE.w - 40 });
      label(ctx, 'Tap New team to build one', STAGE.w / 2, list.y + 108, { size: 14 }, p.muted, { align: 'center', maxWidth: STAGE.w - 40 }); // fits: fixed, under 390
      return;
    }
    ctx.renderer.clip(list);
    teams.forEach((team, i) => {
      const y = list.y + 6 + i * (CARD_H + CARD_GAP) - this.scroller.offset;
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
      card(ctx, box, 20);
      if (focused) ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: [0, 0, 0, 0], stroke: p.focus, border: 3, radius: 20 });
      const format = shortFormat(team.format);
      const formatStyle = { size: 12, bold: true };
      const formatW = Math.min(150, ctx.text.measure(format, formatStyle)) + 20;
      const name = `${team.favourite ? '★ ' : ''}${team.name || 'Untitled'}`;
      label(ctx, name, box.x + 16, box.y + 26, { size: 18, bold: true }, p.ink, { maxWidth: box.w - 32 - formatW - 10 });
      const pill = { x: box.x + box.w - 14 - formatW, y: box.y + 14, w: formatW, h: 24 };
      ctx.renderer.rect(pill.x, pill.y, pill.w, pill.h, { fill: p.select, radius: 12 });
      label(ctx, format, pill.x + pill.w / 2, pill.y + 12, formatStyle, p.accentText, { align: 'center', maxWidth: 150 });
      const gap = (box.w - 32 - SLOT * 6) / 5;
      for (let i = 0; i < 6; i++) {
        const x = box.x + 16 + i * (SLOT + gap);
        const y = box.y + 52;
        const set = team.sets[i];
        if (!set) {
          ctx.renderer.rect(x, y, SLOT, SLOT, { fill: p.button, stroke: p.rim, border: 2, radius: SLOT / 2 });
          continue;
        }
        const mega = this.dex.mega(set.species, set.item);
        const types = mega?.types ?? this.dex.species(set.species)?.types ?? speciesInfo(set.species)?.types ?? [];
        ctx.renderer.rect(x, y, SLOT, SLOT, { fill: typeTint(types[0] ?? 'normal'), radius: SLOT / 2 });
        drawSprite(ctx, mega?.sprite ?? spriteId(set.species), x - 8, y - 12, SLOT + 16, 1);
      }
    });
  }

  /** New team: a pill floating over the list's bottom right, above the tab bar. */
  private drawNewTeam(ctx: UiContext): void {
    const w = 164;
    const box = { x: STAGE.w - 18 - w, y: STAGE.h - tabBarHeight() - 18 - 61, w, h: 61 };
    ctx.renderer.rect(box.x, box.y + 8, box.w, box.h, { fill: VIVID.cardShadow, radius: 28, softness: 16 });
    raised(ctx, 'new-team', box, '+  New team', { ...ctaStyle(18), radius: 28 }, true, () => this.newTeam());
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
