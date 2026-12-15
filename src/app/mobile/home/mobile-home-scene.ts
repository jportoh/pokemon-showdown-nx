import { Component, DestroyRef, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { CanvasFocus, focusInput } from '@core/gl/canvas-ui';
import { Rgba, rgba } from '@core/gl/gl-renderer';
import { GlStage, StageFrame } from '@core/gl/gl-stage';
import { STAGE } from '@core/gl/stage-size';
import { GlTheme } from '@core/gl/ui/gl-theme';
import { drawSprite } from '@core/gl/ui/menu-kit';
import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { ChampionsDex } from '@core/dex/champions-dex';
import { speciesInfo } from '@core/dex/species';
import { ServerStats } from '@features/connection/server-stats';
import { ShowdownLogin } from '@features/connection/showdown-login';
import { HomeSummary } from '@features/home/state/home-summary';
import { PlaySelection } from '@features/play/state/play-selection';
import { TeamStore } from '@features/teambuilder/state/team-store';
import { avatarUrl } from '@features/trainer-card/data/avatar-url';
import { PLAYABLE_FORMATS, TEAM_PLAY_FORMATS } from '@shared/data/formats';
import { spriteId } from '@shared/utils/sprite-id';
import { formatTile } from '../play/format-sheet';
import { MobileLobbyState } from '../play/lobby-scene';
import { VIVID, typeTint } from '../ui/phone-theme';
import { card, ctaStyle, gradientBand, raised, sectionLabel } from '../ui/vivid';
import { groupDigits } from '@shared/utils/group-digits';
import { MobileTab, TabBar, tabBarHeight } from '../ui/tab-bar';
import { tap } from '../ui/touch';

const MARGIN = 14;
/** Quick battle's Pokémon while there's no team yet (the console home's too). */
const NO_TEAM = ['garchomp', 'incineroar'];
const ART_SIZE = 84;
/** The connection dot's colours: named, on the way, no name. */
const DOT_ONLINE = rgba('#7dff9a');
const DOT_PENDING = rgba('#ffd43b');
const DOT_ERROR = rgba('#ff8a80');
/** The random formats offered as one-tap tiles. */
const QUICK_RANDOM = ['gen9randombattle', 'gen9championsrandombattle', 'gen3randombattle'];

/**
 * The phone's home (mockup Home B, in the Juego móvil look): who's playing in the gradient header, a
 * quick battle (the Battle page's format, and Find a match), the default team on its types' colours,
 * random formats a tap away, and two live counts, over the tab bar. Offline, the header offers to
 * connect as a guest.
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
  private readonly dex = inject(ChampionsDex);
  private readonly lobby = inject(MobileLobbyState);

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
    frame.renderer.beginPlain(p.bg);
    this.focus.begin();
    let y = this.drawHeader(ctx);
    y = this.drawQuickBattle(ctx, y + 34);
    y = this.drawTeam(ctx, y + 14);
    y = this.drawRandom(ctx, y + 16);
    this.drawCounts(ctx, y + 14);
    this.tabBar.draw(ctx, '', (tab) => this.go(tab));
    this.focus.end();
    frame.renderer.end();
  }

  private go(tab: MobileTab): void {
    void this.router.navigateByUrl(`/${tab}`);
  }

  /** The player on the gradient: avatar, name, connection; Connect while offline. Returns its bottom. */
  private drawHeader(ctx: UiContext): number {
    const p = ctx.palette;
    const { renderer } = ctx;
    const top = STAGE.insetTop + 14;
    const bottom = gradientBand(ctx, top + 76);
    const login = this.login.state();
    const avatarBox = { x: 16, y: top + 6, w: 56, h: 56 };
    renderer.rect(avatarBox.x, avatarBox.y, avatarBox.w, avatarBox.h, { fill: p.panel, radius: 28 });
    const avatar = ctx.images.pixelArt(avatarUrl(login.mode === null ? '' : login.avatar));
    if (avatar) renderer.rect(avatarBox.x + 6, avatarBox.y + 4, 44, 44, { fill: VIVID.white, texture: avatar });

    const connectW = 104;
    const textX = avatarBox.x + avatarBox.w + 12;
    const textRight = login.mode === null ? STAGE.w - 16 - connectW - 8 : STAGE.w - 16;
    const name = login.mode === null || !login.name ? 'Trainer' : login.name;
    label(ctx, name, textX, top + 22, { size: 22, bold: true }, VIVID.white, { maxWidth: textRight - textX });
    const status = this.status();
    let statusX = textX;
    if (status.dot) {
      renderer.circle(statusX + 4, top + 47, 4, status.dot);
      statusX += 14;
    }
    label(ctx, status.text, statusX, top + 47, { size: 13 }, VIVID.white, { maxWidth: textRight - statusX });
    if (login.mode === null) {
      raised(ctx, 'connect', { x: STAGE.w - 16 - connectW, y: top + 12, w: connectW, h: 49 }, 'Connect', { fill: p.panel, shadow: VIVID.accentShadow, ink: p.accentText, size: 16, radius: 16 }, true, () => this.login.connectAsGuest());
    }
    return bottom;
  }

  /** The Battle page's format (a tap turns to the next one) and Find a match. Returns its bottom. */
  private drawQuickBattle(ctx: UiContext, top: number): number {
    const p = ctx.palette;
    const box = { x: MARGIN, y: top, w: STAGE.w - MARGIN * 2, h: 180 };
    card(ctx, box);
    const inner = box.w - 32;
    sectionLabel(ctx, 'Quick battle', box.x + 16, box.y + 24, 160);
    // The team's first two (or two stand-ins) peek over the card's top.
    const art = this.summary.team()?.sprites.slice(0, 2) ?? NO_TEAM;
    art.forEach((sprite, i) => drawSprite(ctx, sprite, box.x + box.w - 12 - ART_SIZE * (art.length - i) + (art.length - 1 - i) * 28, box.y - 34, ART_SIZE, 1, i === 0));

    const formatBox = { x: box.x + 16, y: box.y + 42, w: inner, h: 50 };
    const format = this.selection.playFormat();
    const focused = ctx.focus.control({ id: 'format', ...formatBox, accept: () => this.nextFormat() });
    pressed(ctx, 'format', formatBox, () => {
      ctx.renderer.rect(formatBox.x, formatBox.y, formatBox.w, formatBox.h, { fill: p.button, stroke: focused ? p.focus : undefined, border: focused ? 3 : 0, radius: 16 });
      const change = 'Change ›';
      const changeW = ctx.text.measure(change, { size: 14, bold: true });
      label(ctx, format.label, formatBox.x + 14, formatBox.y + 25, { size: 17, bold: true }, p.ink, { maxWidth: formatBox.w - changeW - 40 });
      label(ctx, change, formatBox.x + formatBox.w - 14, formatBox.y + 25, { size: 14, bold: true }, p.accentText, { align: 'right' }); // fits: a short fixed word
    });

    const challenger = this.summary.challenger();
    raised(ctx, 'find', { x: box.x + 16, y: box.y + 106, w: inner, h: 60 }, challenger ? `${challenger} wants to battle!` : 'Find a match', ctaStyle(20), true, () => this.go('play'));
    return box.y + box.h;
  }

  /** The Battle page's team: its name and its Pokémon, each on its type's colour. Returns its bottom. */
  private drawTeam(ctx: UiContext, top: number): number {
    const p = ctx.palette;
    const box = { x: MARGIN, y: top, w: STAGE.w - MARGIN * 2, h: 128 };
    const team = this.selection.team();
    const focused = ctx.focus.control({ id: 'team', ...box, accept: () => this.go('teams') });
    pressed(ctx, 'team', box, () => {
      card(ctx, box);
      if (focused) ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: [0, 0, 0, 0], stroke: p.focus, border: 3, radius: 22 });
      sectionLabel(ctx, 'Your team', box.x + 16, box.y + 22, 160);
      label(ctx, this.summary.teambuilder(), box.x + box.w - 16, box.y + 22, { size: 13, bold: true }, p.accentText, { align: 'right' }); // fits: "12 teams"
      if (!team || team.sets.length === 0) {
        label(ctx, 'No team for this format yet', box.x + 16, box.y + 62, { size: 17, bold: true }, p.ink, { maxWidth: box.w - 32 });
        label(ctx, 'Tap to build one', box.x + 16, box.y + 88, { size: 14 }, p.muted, { maxWidth: box.w - 32 });
        return;
      }
      label(ctx, `${team.favourite ? '★ ' : ''}${team.name}`, box.x + 16, box.y + 46, { size: 18, bold: true }, p.ink, { maxWidth: box.w - 32 });
      const size = 46;
      const gap = (box.w - 32 - size * 6) / 5;
      team.sets.slice(0, 6).forEach((set, i) => {
        const x = box.x + 16 + i * (size + gap);
        const y = box.y + 66;
        const mega = this.dex.mega(set.species, set.item);
        const types = mega?.types ?? this.dex.species(set.species)?.types ?? speciesInfo(set.species)?.types ?? [];
        ctx.renderer.rect(x, y, size, size, { fill: typeTint(types[0] ?? 'normal'), radius: size / 2 });
        drawSprite(ctx, mega?.sprite ?? spriteId(set.species), x - 8, y - 12, size + 16, 1);
      });
    });
    return box.y + box.h;
  }

  /** Random formats as coloured tiles: a tap picks one on the Battle tab. Returns their bottom. */
  private drawRandom(ctx: UiContext, top: number): number {
    sectionLabel(ctx, 'Jump into a random battle', MARGIN, top + 8, STAGE.w - MARGIN * 2);
    const y = top + 22;
    const gap = 10;
    const w = (STAGE.w - MARGIN * 2 - gap * 2) / 3;
    QUICK_RANDOM.forEach((id, i) => {
      const format = PLAYABLE_FORMATS.find((f) => f.id === id);
      const tile = formatTile(id);
      if (!format || !tile) return;
      const box = { x: MARGIN + i * (w + gap), y, w, h: 64 };
      const tileId = `random-${id}`;
      const focused = ctx.focus.control({ id: tileId, ...box, accept: () => this.playRandom(id) });
      pressed(ctx, tileId, box, () => {
        // A white card with the format's colour only in its badge: the screen keeps one loud button (Find a match).
        card(ctx, box, 16);
        if (focused) ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: [0, 0, 0, 0], stroke: ctx.palette.focus, border: 3, radius: 16 });
        const badge = { x: box.x + 10, y: box.y + (box.h - 40) / 2, w: 40, h: 40 };
        ctx.renderer.rect(badge.x, badge.y, badge.w, badge.h, { fill: tile.colour, radius: 12 });
        label(ctx, tile.glyph, badge.x + 20, badge.y + 20, { size: 20, bold: true }, VIVID.white, { align: 'center' }); // fits: one character
        label(ctx, format.short ?? format.label, badge.x + badge.w + 8, box.y + box.h / 2, { size: 13, bold: true }, ctx.palette.ink, { maxWidth: box.w - badge.w - 26 });
      });
    });
    return y + 64;
  }

  private playRandom(id: string): void {
    this.lobby.random.set(true);
    this.selection.randomFormat.set(id);
    this.go('play');
  }

  /** Battles on now (Live) and the teams built (Teams), on white cards. */
  private drawCounts(ctx: UiContext, top: number): void {
    const free = STAGE.h - tabBarHeight() - 14 - top;
    if (free < 72) return;
    const counts = this.stats.counts();
    const w = (STAGE.w - MARGIN * 2 - 10) / 2;
    const tiles: { id: string; value: string; text: string; tab: MobileTab; from: Rgba; to: Rgba }[] = [
      { id: 'count-live', value: counts ? groupDigits(counts.battles) : '—', text: 'battles to watch', tab: 'live', from: VIVID.headerTo, to: rgba('#1864ab') },
      { id: 'count-teams', value: String(this.teamStore.teams().length), text: 'teams built', tab: 'teams', from: VIVID.headerFrom, to: rgba('#6741d9') },
    ];
    // As tall as the room left (up to a point), so the screen ends on them and not on a gap.
    const h = Math.min(130, free);
    tiles.forEach((tile, i) => {
      const box: Box = { x: MARGIN + i * (w + 10), y: top, w, h };
      const focused = ctx.focus.control({ id: tile.id, ...box, accept: () => this.go(tile.tab) });
      pressed(ctx, tile.id, box, () => {
        card(ctx, box, 20);
        if (focused) ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: [0, 0, 0, 0], stroke: ctx.palette.focus, border: 3, radius: 20 });
        // A thin bar of colour along the top: the only colour on the card.
        ctx.renderer.rect(box.x + 16, box.y + 14, 36, 6, { fill: tile.from, fillEnd: tile.to, radius: 3 });
        label(ctx, tile.value, box.x + 16, box.y + box.h / 2 - 4, { size: 30, bold: true }, ctx.palette.ink, { maxWidth: box.w - 32 });
        label(ctx, tile.text, box.x + 16, box.y + box.h / 2 + 26, { size: 14, bold: true }, ctx.palette.muted, { maxWidth: box.w - 32 });
      });
    });
  }

  private nextFormat(): void {
    const current = TEAM_PLAY_FORMATS.findIndex((f) => f.id === this.selection.format());
    const next = TEAM_PLAY_FORMATS[(current + 1) % TEAM_PLAY_FORMATS.length];
    if (next) this.selection.format.set(next.id);
  }
}

