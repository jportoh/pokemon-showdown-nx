import { Component, DestroyRef, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { CanvasFocus, focusInput } from '@core/gl/canvas-ui';
import { Rgba, rgba } from '@core/gl/gl-renderer';
import { GlStage, StageFrame } from '@core/gl/gl-stage';
import { STAGE } from '@core/gl/stage-size';
import { GlTheme } from '@core/gl/ui/gl-theme';
import { drawSprite } from '@core/gl/ui/menu-kit';
import { Box, UiContext, button, label, pressed } from '@core/gl/ui/retro-kit';
import { ServerStats } from '@features/connection/server-stats';
import { ShowdownLogin } from '@features/connection/showdown-login';
import { HomeSummary } from '@features/home/state/home-summary';
import { PlaySelection } from '@features/play/state/play-selection';
import { TeamStore } from '@features/teambuilder/state/team-store';
import { avatarUrl } from '@features/trainer-card/data/avatar-url';
import { TEAM_PLAY_FORMATS } from '@shared/data/formats';
import { groupDigits } from '@shared/utils/group-digits';
import { MobileTab, TabBar, tabBarHeight } from '../ui/tab-bar';
import { tap } from '../ui/touch';

const MARGIN = 14;
/** Quick battle's Pokémon while there's no team yet (the console home's too). */
const NO_TEAM = ['garchomp', 'incineroar'];
const ART_SIZE = 84;
const WHITE: Rgba = [1, 1, 1, 1];
/** The connection dot's colours: named, on the way, no name. */
const DOT_ONLINE = rgba('#16804a');
const DOT_PENDING = rgba('#d9a400');
const DOT_ERROR = rgba('#a4231b');

/**
 * The phone's home (mockup Home B): who's playing in the header, a quick battle (the Battle page's
 * format, and Find a match), the default team, and two live counts, over the tab bar. Offline, the
 * header offers to connect as a guest.
 */
@Component({
  selector: 'app-mobile-home-scene',
  template: '',
})
export class MobileHomeScene {
  private readonly router = inject(Router);
  private readonly stage = inject(GlStage);
  private readonly theme = inject(GlTheme);
  private readonly login = inject(ShowdownLogin);
  private readonly stats = inject(ServerStats);
  private readonly selection = inject(PlaySelection);
  private readonly summary = inject(HomeSummary);
  private readonly teamStore = inject(TeamStore);

  private readonly focus = new CanvasFocus();
  private readonly tabBar = new TabBar();

  /** The header's status line and dot. */
  private readonly status = computed((): { text: string; dot: Rgba | null } => {
    const login = this.login.state();
    if (login.mode === null) return { text: 'Offline', dot: null };
    // Why in full is long for a phone's header (a browser can't reach the login server, say).
    if (login.status === 'unavailable') return { text: "Couldn't get a name", dot: DOT_ERROR };
    if (login.status !== 'named') return { text: 'Connecting…', dot: DOT_PENDING };
    const counts = this.stats.counts();
    return { text: counts ? `Online · ${groupDigits(counts.users)} users` : 'Online', dot: DOT_ONLINE };
  });

  constructor() {
    const hide = this.stage.show({
      draw: (frame) => this.draw(frame),
      input: (action) => focusInput(this.focus, action) ?? false,
      click: (x, y) => tap(this.focus, x, y),
      hover: (x, y) => this.focus.hover(x, y),
    });
    const stopStats = this.stats.watch();
    inject(DestroyRef).onDestroy(() => {
      hide();
      stopStats();
      this.stage.whenReady((resources) => this.tabBar.dispose(resources));
    });
  }

  private draw(frame: StageFrame): void {
    const p = this.theme.palette();
    const ctx: UiContext = { ...frame, focus: this.focus, palette: p };
    // The console's animated backdrop: slow bands of the theme's rim over its background.
    frame.renderer.begin(frame.now / 1000, p.bg, p.rim);
    this.focus.begin();
    let y = this.drawHeader(ctx);
    y = this.drawQuickBattle(ctx, y + 16);
    y = this.drawTeam(ctx, y + 14);
    this.drawCounts(ctx, y + 14);
    this.tabBar.draw(ctx, '', (tab) => this.go(tab));
    this.focus.end();
    frame.renderer.end();
  }

  private go(tab: MobileTab): void {
    void this.router.navigateByUrl(`/${tab}`);
  }

  /** The player: avatar, name, connection; a Connect button while offline. Returns its bottom. */
  private drawHeader(ctx: UiContext): number {
    const p = ctx.palette;
    const { renderer } = ctx;
    const top = STAGE.insetTop + 12;
    const bottom = top + 64;
    renderer.rect(0, 0, STAGE.w, bottom, { fill: p.hero });
    renderer.rect(0, bottom - 2, STAGE.w, 2, { fill: p.outline });
    const login = this.login.state();
    // The avatar in a round frame.
    const avatarBox = { x: 16, y: top + 6, w: 48, h: 48 };
    renderer.rect(avatarBox.x, avatarBox.y, avatarBox.w, avatarBox.h, { fill: p.panel, stroke: p.outline, border: 2, radius: 24 });
    const avatar = ctx.images.pixelArt(avatarUrl(login.mode === null ? '' : login.avatar));
    if (avatar) renderer.rect(avatarBox.x + 4, avatarBox.y + 2, 40, 40, { fill: WHITE, texture: avatar });

    const connectW = 96;
    const textX = avatarBox.x + avatarBox.w + 12;
    const textRight = login.mode === null ? STAGE.w - 16 - connectW - 8 : STAGE.w - 16;
    const name = login.mode === null || !login.name ? 'Trainer' : login.name;
    label(ctx, name, textX, top + 20, { size: 18, bold: true }, p.ink, { maxWidth: textRight - textX });
    const status = this.status();
    let statusX = textX;
    if (status.dot) {
      renderer.rect(statusX, top + 39, 8, 8, { fill: status.dot, radius: 4 });
      statusX += 14;
    }
    label(ctx, status.text, statusX, top + 43, { size: 12 }, p.ink, { maxWidth: textRight - statusX });
    if (login.mode === null) {
      button(ctx, 'connect', { x: STAGE.w - 16 - connectW, y: top + 10, w: connectW, h: 44 }, 'Connect', {
        primary: true,
        size: 15,
        accept: () => this.login.connectAsGuest(),
      });
    }
    return bottom;
  }

  /** The Battle page's format (a tap turns to the next one) and Find a match. Returns its bottom. */
  private drawQuickBattle(ctx: UiContext, top: number): number {
    const p = ctx.palette;
    const card = { x: MARGIN, y: top, w: STAGE.w - MARGIN * 2, h: 176 };
    panel(ctx, card);
    const inner = card.w - 32;
    label(ctx, 'QUICK BATTLE', card.x + 16, card.y + 24, { size: 12, bold: true }, p.muted);
    // The team's first two (or two stand-ins) peek over the card's top, behind the format.
    const art = this.summary.team()?.sprites.slice(0, 2) ?? NO_TEAM;
    art.forEach((sprite, i) => drawSprite(ctx, sprite, card.x + card.w - 12 - ART_SIZE * (art.length - i) + (art.length - 1 - i) * 28, card.y - 26, ART_SIZE, 1, i === 0));

    const formatBox = { x: card.x + 16, y: card.y + 40, w: inner, h: 48 };
    const format = this.selection.playFormat();
    const focused = ctx.focus.control({ id: 'format', ...formatBox, accept: () => this.nextFormat() });
    pressed(ctx, 'format', formatBox, () => {
      ctx.renderer.rect(formatBox.x, formatBox.y, formatBox.w, formatBox.h, { fill: p.button, stroke: focused ? p.focus : p.outline, border: focused ? 3 : 2, radius: 8 });
      const change = 'Change ▸';
      const changeW = ctx.text.measure(change, { size: 13 });
      label(ctx, format.label, formatBox.x + 12, formatBox.y + 24, { size: 16, bold: true }, p.ink, { maxWidth: formatBox.w - changeW - 36 });
      label(ctx, change, formatBox.x + formatBox.w - 12, formatBox.y + 24, { size: 13 }, p.muted, { align: 'right' }); // fits: a short fixed word
    });

    const challenger = this.summary.challenger();
    button(ctx, 'find', { x: card.x + 16, y: card.y + 104, w: inner, h: 56 }, challenger ? `${challenger} wants to battle!` : 'Find a match', {
      primary: true,
      size: 20,
      accept: () => this.go('play'),
    });
    return card.y + card.h;
  }

  /** The Battle page's team: its name and its Pokémon. Returns its bottom. */
  private drawTeam(ctx: UiContext, top: number): number {
    const p = ctx.palette;
    const card = { x: MARGIN, y: top, w: STAGE.w - MARGIN * 2, h: 120 };
    const team = this.summary.team();
    const focused = ctx.focus.control({ id: 'team', ...card, accept: () => this.go('teams') });
    pressed(ctx, 'team', card, () => {
      panel(ctx, card, focused);
      label(ctx, 'TEAM', card.x + 16, card.y + 22, { size: 12, bold: true }, p.muted);
      const teams = this.summary.teambuilder();
      label(ctx, teams, card.x + card.w - 16, card.y + 22, { size: 12 }, p.muted, { align: 'right' }); // fits: "12 teams"
      if (!team) {
        label(ctx, 'No team for this format yet', card.x + 16, card.y + 62, { size: 16, bold: true }, p.ink, { maxWidth: card.w - 32 });
        label(ctx, 'Tap to build one', card.x + 16, card.y + 88, { size: 13 }, p.muted, { maxWidth: card.w - 32 });
        return;
      }
      label(ctx, team.name, card.x + 16, card.y + 46, { size: 17, bold: true }, p.ink, { maxWidth: card.w - 32 });
      const size = 48;
      const gap = (card.w - 32 - size * 6) / 5;
      team.sprites.forEach((sprite, i) => drawSprite(ctx, sprite, card.x + 16 + i * (size + gap), card.y + 62, size, 1));
    });
    return card.y + card.h;
  }

  /** Battles on now (Live) and the teams built (Teams). */
  private drawCounts(ctx: UiContext, top: number): void {
    const free = STAGE.h - tabBarHeight() - 14 - top;
    if (free < 64) return;
    const counts = this.stats.counts();
    const w = (STAGE.w - MARGIN * 2 - 10) / 2;
    const tiles: { id: string; value: string; text: string; tab: MobileTab }[] = [
      { id: 'count-live', value: counts ? groupDigits(counts.battles) : '—', text: 'battles to watch', tab: 'live' },
      { id: 'count-teams', value: String(this.teamStore.teams().length), text: 'teams built', tab: 'teams' },
    ];
    tiles.forEach((tile, i) => {
      const box = { x: MARGIN + i * (w + 10), y: top, w, h: 72 };
      const focused = ctx.focus.control({ id: tile.id, ...box, accept: () => this.go(tile.tab) });
      pressed(ctx, tile.id, box, () => {
        panel(ctx, box, focused);
        label(ctx, tile.value, box.x + 14, box.y + 26, { size: 24, bold: true }, ctx.palette.ink, { maxWidth: box.w - 28 });
        label(ctx, tile.text, box.x + 14, box.y + 52, { size: 13 }, ctx.palette.muted, { maxWidth: box.w - 28 });
      });
    });
  }

  private nextFormat(): void {
    const current = TEAM_PLAY_FORMATS.findIndex((f) => f.id === this.selection.format());
    const next = TEAM_PLAY_FORMATS[(current + 1) % TEAM_PLAY_FORMATS.length];
    if (next) this.selection.format.set(next.id);
  }
}

/** A card: the panel colour, outlined (in the focus colour while focused). */
function panel(ctx: UiContext, box: Box, focused = false): void {
  const p = ctx.palette;
  ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.panel, stroke: focused ? p.focus : p.outline, border: focused ? 3 : 2, radius: 12 });
}
