import { Component, DestroyRef, Service, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CanvasFocus, focusInput } from '@core/gl/canvas-ui';
import { rgba } from '@core/gl/gl-renderer';
import { GlStage, StageFrame } from '@core/gl/gl-stage';
import { STAGE } from '@core/gl/stage-size';
import { GlTheme } from '@core/gl/ui/gl-theme';
import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { ReplaySummary } from '@features/battle/models/battle';
import { ReplayBattleConnection } from '@features/battle/replay/replay-battle-connection';
import { BattleSession } from '@features/battle/state/battle-session';
import { BattleStore } from '@features/battle/state/battle-store';
import { ShowdownConnection } from '@features/connection/showdown-connection';
import { ShowdownLogin } from '@features/connection/showdown-login';
import { LiveBattle, LiveBattles } from '@features/live/state/live-battles';
import { ReplayApi } from '@features/replays/data/replay-api';
import { HIGH_RATING, errorText, timeAgo } from '@features/replays/data/replay-rows';
import { PLAYABLE_FORMATS, PlayableFormat } from '@shared/data/formats';
import { FormatChips, POPULAR_FORMATS } from '../play/format-chips';
import { FormatSheet } from '../play/format-sheet';
import { VIVID } from '../ui/phone-theme';
import { Scroller } from '../ui/scroller';
import { MobileTab, TabBar, tabBarHeight } from '../ui/tab-bar';
import { tap } from '../ui/touch';
import { RAISED_DEPTH, card, chip, ctaStyle, gradientHeader, raised } from '../ui/vivid';

const MARGIN = 14;
const ROW_H = 78;
const ROW_GAP = 10;
const AMBER = rgba('#b35c00');

/** Battles being played now, or the saved ones. */
type Mode = 'live' | 'replays';

/** What the Live tab showed last: it opens the same way after a battle watched from it. */
@Service()
export class MobileLiveState {
  readonly mode = signal<Mode>('live');
  readonly formatId = signal(POPULAR_FORMATS[0]?.id ?? 'gen9randombattle');
  /** The latest replays found, by format. */
  readonly replays = new Map<string, ReplaySummary[]>();
}

/** One row of the list: a battle to join or a replay to load. */
interface Row {
  id: string;
  p1: string;
  p2: string;
  rating: number | null;
  detail: string;
  open: () => void;
}

/**
 * The Live tab: battles on Showdown to watch, in a format picked with the chips (or All formats).
 * "Live now" lists the ones being played (the server's room list, the best rated first) and "Replays"
 * the latest saved ones (the replay server). A tap opens it on the battle screen, as a spectator or
 * as a replay with its playback controls; leaving it comes back here.
 */
@Component({
  selector: 'app-mobile-live-scene',
  template: '',
})
export class MobileLiveScene {
  private readonly router = inject(Router);
  private readonly stage = inject(GlStage);
  private readonly theme = inject(GlTheme);
  private readonly state = inject(MobileLiveState);
  private readonly connection = inject(ShowdownConnection);
  private readonly login = inject(ShowdownLogin);
  private readonly live = inject(LiveBattles);
  private readonly api = inject(ReplayApi);
  private readonly session = inject(BattleSession);
  private readonly store = inject(BattleStore);

  private readonly focus = new CanvasFocus();
  private readonly tabBar = new TabBar();
  private readonly scroller = new Scroller();
  private readonly formatChips = new FormatChips();
  private readonly formatSheet = new FormatSheet();
  private readonly sheetOpen = signal(false);
  private list: Box = { x: 0, y: 0, w: 0, h: 0 };
  private dragging: 'chips' | 'list' | 'sheet' | null = null;

  private readonly format = computed((): PlayableFormat => {
    const id = this.state.formatId();
    return PLAYABLE_FORMATS.find((format) => format.id === id) ?? POPULAR_FORMATS[0];
  });
  private readonly connected = computed(() => this.connection.state().status === 'connected');
  /** The replays shown, the search they come from, and how it went. */
  private readonly replays = signal<ReplaySummary[] | null>(null);
  private readonly replayStatus = signal<'loading' | 'ready' | 'error'>('loading');
  private readonly replayError = signal('');
  /** The replay being downloaded, opened when it arrives. */
  private readonly opening = signal<string | null>(null);
  /** The replay that couldn't be downloaded last (its row says so). */
  private readonly failed = signal<string | null>(null);
  private replaySearch = 0;

  private readonly rows = computed((): Row[] => {
    if (this.state.mode() === 'live') {
      if (this.live.format() !== this.format().id) return [];
      return this.live.battles().map((battle) => ({
        id: battle.roomId,
        p1: battle.p1,
        p2: battle.p2,
        rating: battle.rating,
        detail: battle.tournament ? 'Tournament' : battle.rating ? 'Rated' : 'Unrated',
        open: () => this.watch(battle),
      }));
    }
    const now = Date.now() / 1000;
    return (this.replays() ?? []).map((replay) => ({
      id: replay.id,
      p1: replay.players[0],
      p2: replay.players[1],
      rating: replay.rating ?? null,
      detail: this.opening() === replay.id ? 'Loading…' : this.failed() === replay.id ? "Couldn't load it · tap to retry" : timeAgo(now - replay.uploadtime),
      open: () => void this.openReplay(replay),
    }));
  });

  constructor() {
    // The list for the format and mode, asked again whenever they change (live ones once connected).
    effect(() => {
      const format = this.format().id;
      if (this.state.mode() === 'live') {
        if (this.connected()) this.live.load(format);
      } else {
        void this.searchReplays(format);
      }
    });
    const hide = this.stage.show({
      draw: (frame) => this.draw(frame),
      input: (action) => (action === 'back' && this.sheetOpen() ? (this.sheetOpen.set(false), true) : (focusInput(this.focus, action) ?? false)),
      click: (x, y) => tap(this.focus, x, y),
      hover: (x, y) => this.focus.hover(x, y),
      drag: (dx, dy, ended, x, y) => this.drag(dx, dy, ended, x, y),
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
    const rows = this.rows();
    const mode = this.state.mode();
    const count = mode === 'live' ? `${rows.length} live` : `${rows.length} replays`;
    const headerBottom = gradientHeader(ctx, 'Live', this.loading() ? undefined : count, mode === 'live');
    const modesBottom = this.drawModes(ctx, headerBottom + 12);
    const chipsBottom = this.formatChips.draw(ctx, modesBottom + 16, frame.dt, this.format(), (format) => this.setFormat(format), () => this.openSheet());
    this.list = { x: 0, y: chipsBottom + 10, w: STAGE.w, h: STAGE.h - tabBarHeight() - chipsBottom - 10 };
    this.drawList(ctx, rows, frame.dt);
    this.tabBar.draw(ctx, 'live', (tab) => this.go(tab));
    if (this.sheetOpen()) this.formatSheet.draw(ctx, this.format().id, frame.dt, (format) => this.pickFormat(format), () => this.sheetOpen.set(false));
    this.focus.end();
    renderer.end();
  }

  private loading(): boolean {
    if (this.state.mode() === 'replays') return this.replayStatus() === 'loading';
    return !this.connected() || this.live.loading() || this.live.format() !== this.format().id;
  }

  /** Live now | Replays, as two halves of one switch, and Refresh. */
  private drawModes(ctx: UiContext, top: number): number {
    const refreshW = 96;
    const h = 44 + RAISED_DEPTH;
    const w = (STAGE.w - MARGIN * 2 - refreshW - 16) / 2;
    const mode = this.state.mode();
    chip(ctx, 'mode-live', { x: MARGIN, y: top, w, h }, 'Live now', mode === 'live', true, () => this.setMode('live'));
    chip(ctx, 'mode-replays', { x: MARGIN + w + 8, y: top, w, h }, 'Replays', mode === 'replays', true, () => this.setMode('replays'));
    chip(ctx, 'refresh', { x: STAGE.w - MARGIN - refreshW, y: top, w: refreshW, h }, 'Refresh', false, !this.loading(), () => this.refresh());
    return top + h;
  }

  /** The battles as cards, in a window the finger scrolls; or why there are none. */
  private drawList(ctx: UiContext, rows: Row[], dt: number): void {
    const p = ctx.palette;
    const list = this.list;
    this.scroller.step(dt, list.h, rows.length * (ROW_H + ROW_GAP) + 16);
    const message = this.emptyMessage(rows);
    if (message) {
      label(ctx, message[0], STAGE.w / 2, list.y + 70, { size: 18, bold: true }, p.ink, { align: 'center', maxWidth: STAGE.w - 40 });
      if (message[1]) label(ctx, message[1], STAGE.w / 2, list.y + 98, { size: 14 }, p.muted, { align: 'center', maxWidth: STAGE.w - 40 });
      // Offline: watching live needs the connection (as a guest is enough).
      if (this.state.mode() === 'live' && this.connection.state().status === 'offline') {
        raised(ctx, 'connect', { x: STAGE.w / 2 - 90, y: list.y + 128, w: 180, h: 56 }, 'Connect', ctaStyle(18), true, () => this.login.connectAsGuest());
      }
      return;
    }
    ctx.renderer.clip(list);
    rows.forEach((row, i) => {
      const y = list.y + 6 + i * (ROW_H + ROW_GAP) - this.scroller.offset;
      if (y + ROW_H < list.y || y > list.y + list.h) return;
      this.drawRow(ctx, row, { x: MARGIN, y, w: STAGE.w - MARGIN * 2, h: ROW_H });
    });
    ctx.renderer.clip(null);
  }

  /** What the list says instead of rows: [title, line] while loading, after a failure or with none. */
  private emptyMessage(rows: Row[]): [string, string] | null {
    if (rows.length > 0) return null;
    if (this.state.mode() === 'live') {
      if (this.connection.state().status === 'offline') return ['Not connected', 'Connect to watch the battles being played'];
      if (!this.connected()) return ['Connecting to Showdown…', ''];
      if (this.loading()) return ['Looking for battles…', ''];
      return ['No battles right now', 'Try another format, or the replays'];
    }
    if (this.replayStatus() === 'loading') return ['Loading replays…', ''];
    if (this.replayStatus() === 'error') return ["Couldn't load the replays", this.replayError()];
    return ['No replays yet', 'Try another format'];
  }

  /** A battle's card: the players, its rating (amber from 1500) and a detail; the play mark on the right. */
  private drawRow(ctx: UiContext, row: Row, box: Box): void {
    const p = ctx.palette;
    const id = `row-${row.id}`;
    const top = Math.max(box.y, this.list.y);
    const bottom = Math.min(box.y + box.h, this.list.y + this.list.h);
    const focused = ctx.focus.control({ id, x: box.x, y: top, w: box.w, h: bottom - top, accept: () => this.opening() === null && row.open() });
    pressed(ctx, id, box, () => {
      card(ctx, box, 18);
      if (focused) ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: [0, 0, 0, 0], stroke: p.focus, border: 3, radius: 18 });
      const textW = box.w - 32 - 56;
      const nameStyle = { size: 16, bold: true };
      label(ctx, row.p1, box.x + 16, box.y + 24, nameStyle, p.ink, { maxWidth: textW });
      label(ctx, `vs ${row.p2}`, box.x + 16, box.y + 46, { size: 14, bold: true }, p.muted, { maxWidth: textW });
      let x = box.x + 16;
      if (row.rating) {
        const text = `★ ${row.rating}`;
        const w = ctx.text.measure(text, { size: 11, bold: true }) + 16;
        const high = row.rating >= HIGH_RATING;
        ctx.renderer.rect(x, box.y + 58, w, 16, { fill: high ? rgba('#fff0d6') : p.select, radius: 8 });
        label(ctx, text, x + w / 2, box.y + 66, { size: 11, bold: true }, high ? AMBER : p.accentText, { align: 'center' }); // fits: measured
        x += w + 8;
      }
      label(ctx, row.detail, x, box.y + 66, { size: 12 }, p.muted, { maxWidth: box.x + 16 + textW - x });
      // The play mark: a triangle in a circle.
      const cx = box.x + box.w - 36;
      const cy = box.y + box.h / 2;
      ctx.renderer.circle(cx, cy, 20, this.state.mode() === 'live' ? VIVID.liveRed : p.accent);
      for (let i = 0; i < 8; i++) {
        const h = 16 - i * 2;
        ctx.renderer.rect(cx - 5 + i * 1.6, cy - h / 2, 1.8, h, { fill: VIVID.white });
      }
    });
  }

  private go(tab: MobileTab): void {
    void this.router.navigateByUrl(`/${tab}`);
  }

  private setMode(mode: Mode): void {
    this.state.mode.set(mode);
    this.scroller.offset = 0;
  }

  private setFormat(format: PlayableFormat): void {
    this.state.formatId.set(format.id);
    this.scroller.offset = 0;
  }

  private pickFormat(format: PlayableFormat): void {
    this.setFormat(format);
    this.formatChips.reset();
    this.sheetOpen.set(false);
  }

  private openSheet(): void {
    this.formatSheet.reset();
    this.sheetOpen.set(true);
  }

  private refresh(): void {
    const format = this.format().id;
    if (this.state.mode() === 'live') this.live.load(format);
    else {
      this.state.replays.delete(format);
      void this.searchReplays(format);
    }
  }

  /** The format's latest replays: the ones found before at once, else from the replay server. */
  private async searchReplays(format: string): Promise<void> {
    const search = ++this.replaySearch;
    const known = this.state.replays.get(format);
    if (known) {
      this.replays.set(known);
      this.replayStatus.set('ready');
      return;
    }
    this.replays.set(null);
    this.replayStatus.set('loading');
    try {
      const replays = await this.api.search(format);
      if (search !== this.replaySearch) return;
      this.state.replays.set(format, replays);
      this.replays.set(replays);
      this.replayStatus.set('ready');
    } catch (error) {
      if (search !== this.replaySearch) return;
      this.replayError.set(errorText(error));
      this.replayStatus.set('error');
    }
  }

  private watch(battle: LiveBattle): void {
    this.session.requestSpectate(battle.roomId);
    void this.router.navigateByUrl('/battle');
  }

  private async openReplay(summary: ReplaySummary): Promise<void> {
    this.opening.set(summary.id);
    this.failed.set(null);
    try {
      const replay = await this.api.load(summary.id);
      this.store.start(new ReplayBattleConnection({ ...summary, ...replay, backTo: '/live' }));
      await this.router.navigateByUrl('/battle');
    } catch {
      this.failed.set(summary.id);
    }
    this.opening.set(null);
  }

  private drag(dx: number, dy: number, ended: boolean, x: number, y: number): void {
    if (!this.dragging) {
      const startY = y - dy;
      this.dragging = this.sheetOpen() ? 'sheet' : this.formatChips.holds(startY) ? 'chips' : 'list';
    }
    if (this.dragging === 'sheet') this.formatSheet.drag(dy, ended);
    else if (this.dragging === 'chips') this.formatChips.drag(dx, ended);
    else this.scroller.drag(dy, ended);
    if (ended) this.dragging = null;
  }
}
