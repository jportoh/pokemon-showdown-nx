import { Component, DestroyRef, Service, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ChampionsDex } from '@core/dex/champions-dex';
import { speciesInfo } from '@core/dex/species';
import { CanvasFocus, focusInput } from '@core/gl/canvas-ui';
import { GlStage, StageFrame } from '@core/gl/gl-stage';
import { STAGE } from '@core/gl/stage-size';
import { GlTheme } from '@core/gl/ui/gl-theme';
import { drawSprite } from '@core/gl/ui/menu-kit';
import { Box, UiContext, label, paragraph, pressed } from '@core/gl/ui/retro-kit';
import { BattleSession } from '@features/battle/state/battle-session';
import { BattleRooms } from '@features/connection/battle-rooms';
import { ServerStats } from '@features/connection/server-stats';
import { Challenge, ShowdownChallenges } from '@features/connection/showdown-challenges';
import { ShowdownConnection } from '@features/connection/showdown-connection';
import { ShowdownLogin } from '@features/connection/showdown-login';
import { ShowdownSearch } from '@features/connection/showdown-search';
import { PlaySelection } from '@features/play/state/play-selection';
import { packTeam } from '@features/teambuilder/data/packed-team';
import { inGridOrder } from '@features/teambuilder/gl/team-grid-view';
import { Team } from '@features/teambuilder/models/team';
import { TeamStore } from '@features/teambuilder/state/team-store';
import { PLAYABLE_FORMATS, PlayableFormat } from '@shared/data/formats';
import { groupDigits } from '@shared/utils/group-digits';
import { spriteId } from '@shared/utils/sprite-id';
import { toId } from '@shared/utils/to-id';
import { DeviceKeyboard } from '../ui/device-keyboard';
import { VIVID, typeTint } from '../ui/phone-theme';
import { PickerSheet, SheetSpec } from '../ui/picker-sheet';
import { Scroller } from '../ui/scroller';
import { MobileTab, TabBar, tabBarHeight } from '../ui/tab-bar';
import { tap } from '../ui/touch';
import { RAISED_DEPTH, card, chip, ctaStyle, gradientHeader, plainStyle, pokeBall, raised, sectionLabel, typePill, typePillWidth } from '../ui/vivid';
import { FormatSheet, formatTile } from './format-sheet';

const MARGIN = 14;
const CHIP_H = 40;
/** The chips over the team: the most played formats (the rest are behind All formats). */
const POPULAR: readonly PlayableFormat[] = ['gen9championsvgc2026regmd', 'gen9randombattle', 'gen3randombattle', 'gen9championsbssregmd'].flatMap(
  (id) => PLAYABLE_FORMATS.find((format) => format.id === id) ?? [],
);
const MAX_NAME_LENGTH = 18;

/** Which of the Battle page's two formats the phone's lobby shows: the team one or the random one. */
@Service()
export class MobileLobbyState {
  readonly random = signal(false);
}

/** The sheet open over the lobby. */
type Sheet = 'formats' | 'team' | 'challenge' | 'incoming' | null;

/**
 * The Battle tab (mockup "Battle lobby with tabs"): the formats as chips a finger slides along, the
 * team for the format with its six, and at the foot Find a match (a ladder search; tap again to
 * cancel), Challenge a user (by name, typed with the device's keyboard) and Edit team. A challenge
 * that arrives rises as a sheet: accept it with a team for its format, decline it, or leave it for
 * later. A battle that starts opens /battle (App does it).
 */
@Component({
  selector: 'app-mobile-lobby-scene',
  template: '',
})
export class MobileLobbyScene {
  private readonly router = inject(Router);
  private readonly stage = inject(GlStage);
  private readonly theme = inject(GlTheme);
  private readonly dex = inject(ChampionsDex);
  private readonly store = inject(TeamStore);
  private readonly selection = inject(PlaySelection);
  private readonly state = inject(MobileLobbyState);
  private readonly login = inject(ShowdownLogin);
  private readonly connection = inject(ShowdownConnection);
  private readonly search = inject(ShowdownSearch);
  private readonly challenges = inject(ShowdownChallenges);
  private readonly rooms = inject(BattleRooms);
  private readonly session = inject(BattleSession);
  private readonly stats = inject(ServerStats);

  private readonly focus = new CanvasFocus();
  private readonly tabBar = new TabBar();
  private readonly chipScroll = new Scroller();
  private readonly sheetView = new PickerSheet();
  private readonly formatSheet = new FormatSheet();
  private readonly sheet = signal<Sheet>(null);
  /** The name typed in the challenge sheet. */
  private readonly rival = signal('');
  private readonly typing = signal(false);
  /** Challenges left for later (by the challenger's ID): no sheet for them until asked for. */
  private readonly postponed = signal<readonly string[]>([]);
  /** The chips' row this frame, for a drag that starts on it. */
  private chipRow: Box = { x: 0, y: 0, w: 0, h: 0 };
  private dragging: 'chips' | 'sheet' | null = null;
  private searchSince = 0;

  private readonly format = computed(() => (this.state.random() ? this.selection.randomPlayFormat() : this.selection.playFormat()));
  private readonly team = computed(() => (this.format().randomTeams ? null : this.selection.team()));
  private readonly online = computed(() => this.login.state().status === 'named' && this.connection.state().status === 'connected');
  private readonly searching = computed(() => this.search.searching() !== null);
  private readonly hasTeam = computed(() => this.format().randomTeams || this.team() !== null);

  private readonly unanswered = computed(() => this.challenges.incoming().filter((c) => !this.postponed().includes(c.fromId)));
  /** The challenge on show: the one accepted while its battle opens, else the next unanswered. */
  private readonly incoming = computed(() => this.challenges.accepted() ?? this.unanswered()[0] ?? null);

  /** Under Find a match: what it does now, or what it's waiting for. */
  private readonly status = computed(() => {
    if (this.session.active()) return 'Your battle is open';
    if (this.rooms.joining()) return 'Opponent found! Opening the battle…';
    if (this.search.cancelling()) return 'Cancelling the search…';
    if (this.searching()) return 'Tap to stop searching';
    const login = this.login.state();
    if (login.mode === null) return 'Connect from Home first';
    if (login.status === 'unavailable') return "Couldn't get a name on Showdown";
    if (!this.online()) return 'Connecting to Showdown…';
    const problem = this.search.error() ?? this.challenges.error();
    if (problem) return problem;
    if (!this.hasTeam()) return 'Build a team for this format first';
    const outgoing = this.challenges.outgoing();
    if (outgoing) return `Waiting for ${outgoing.to} to accept…`;
    return this.format().randomTeams ? 'Ladder · random teams' : `Ladder · with ${this.team()?.name}`;
  });

  constructor() {
    const hide = this.stage.show({
      draw: (frame) => this.draw(frame),
      input: (action) => (action === 'back' && this.sheet() ? (this.closeSheet(), true) : (focusInput(this.focus, action) ?? false)),
      click: (x, y) => tap(this.focus, x, y),
      hover: (x, y) => this.focus.hover(x, y),
      drag: (dx, dy, ended, x, y) => this.drag(dx, dy, ended, x, y),
    });
    const stopStats = this.stats.watch();
    // A challenge that arrives rises as a sheet, over whatever else isn't being typed.
    effect(() => {
      if (this.incoming() && this.sheet() !== 'incoming' && !this.typing() && !this.formatSheet.typing()) this.openSheet('incoming');
      if (!this.incoming() && this.sheet() === 'incoming') this.sheet.set(null);
    });
    inject(DestroyRef).onDestroy(() => {
      hide();
      stopStats();
      if (DeviceKeyboard.open) DeviceKeyboard.stop();
      this.stage.whenReady((resources) => this.tabBar.dispose(resources));
    });
  }

  // ---------------------------------------------------------------- drawing

  private draw(frame: StageFrame): void {
    const p = this.theme.palette();
    const ctx: UiContext = { ...frame, focus: this.focus, palette: p };
    const { renderer } = frame;
    renderer.beginPlain(p.bg);
    this.focus.begin();
    if (this.searching() && this.searchSince === 0) this.searchSince = frame.now;
    if (!this.searching()) this.searchSince = 0;

    const counts = this.stats.counts();
    const headerBottom = gradientHeader(ctx, 'Battle', counts ? `${groupDigits(counts.users)} on now` : undefined);
    const chipsBottom = this.drawChips(ctx, headerBottom + 12, frame.dt);
    label(ctx, this.format().rules, MARGIN, chipsBottom + 14, { size: 12 }, p.muted, { maxWidth: STAGE.w - MARGIN * 2 });
    const actionsTop = STAGE.h - tabBarHeight() - ACTIONS_H;
    this.drawTeam(ctx, { x: MARGIN, y: chipsBottom + 30, w: STAGE.w - MARGIN * 2, h: actionsTop - chipsBottom - 30 });
    this.drawActions(ctx, actionsTop, frame.now);
    this.tabBar.draw(ctx, 'play', (tab) => this.go(tab));
    if (this.sheet() === 'formats') {
      this.formatSheet.draw(ctx, this.format().id, frame.dt, (format) => this.pickFormat(format), () => this.closeSheet());
    } else {
      const sheet = this.sheetSpec();
      if (sheet) this.sheetView.draw(ctx, sheet, frame.dt);
    }
    this.focus.end();
    renderer.end();
  }

  private go(tab: MobileTab): void {
    void this.router.navigateByUrl(`/${tab}`);
  }

  /**
   * "Popular" with the link to every format, then the popular formats as chips in a row a finger slides
   * sideways (the one picked first, when it isn't one of them). Returns the row's bottom.
   */
  private drawChips(ctx: UiContext, top: number, dt: number): number {
    const p = ctx.palette;
    const locked = this.searching() || this.rooms.joining();
    sectionLabel(ctx, 'Popular', MARGIN, top + 14, 160);
    const allBox = { x: STAGE.w - MARGIN - 130, y: top - 6, w: 130 + 8, h: 40 };
    ctx.focus.control({ id: 'all-formats', ...allBox, accept: () => !locked && this.openSheet('formats') });
    pressed(ctx, 'all-formats', allBox, () => {
      const right = STAGE.w - MARGIN;
      label(ctx, 'All formats', right - 16, top + 14, { size: 14, bold: true }, locked ? p.muted : p.accentText, { align: 'right' }); // fits: fixed, in its 130
      // A chevron: two short arms meeting at the right.
      for (let i = 0; i <= 3; i++) {
        ctx.renderer.rect(right - 10 + i * 1.5, top + 14 - 6 + i * 1.5, 3, 3, { fill: locked ? p.muted : p.accentText, radius: 1 });
        ctx.renderer.rect(right - 10 + i * 1.5, top + 14 + 3 - i * 1.5, 3, 3, { fill: locked ? p.muted : p.accentText, radius: 1 });
      }
    });

    const rowTop = top + 32;
    const current = this.format();
    const formats = POPULAR.some((format) => format.id === current.id) ? POPULAR : [current, ...POPULAR];
    const style = { size: 14, bold: true };
    const widths = formats.map((format) => ctx.text.measure(chipName(format), style) + 34);
    const content = widths.reduce((sum, w) => sum + w + 8, MARGIN * 2 - 8);
    const h = CHIP_H + RAISED_DEPTH;
    this.chipRow = { x: 0, y: rowTop, w: STAGE.w, h };
    this.chipScroll.step(dt, STAGE.w, content);
    ctx.renderer.clip({ x: 0, y: rowTop - 4, w: STAGE.w, h: h + 8 });
    let x = MARGIN - this.chipScroll.offset;
    formats.forEach((format, i) => {
      const w = widths[i];
      const box = { x, y: rowTop, w, h };
      x += w + 8;
      if (box.x + w < 0 || box.x > STAGE.w) return;
      const left = Math.max(0, box.x);
      const visible = { ...box, x: left, w: Math.min(STAGE.w, box.x + w) - left };
      chip(ctx, `chip-${format.id}`, box, chipName(format), format.id === current.id, !locked, () => this.setFormat(format), visible);
    });
    ctx.renderer.clip(null);
    return rowTop + h;
  }

  private setFormat(format: PlayableFormat): void {
    this.state.random.set(format.randomTeams);
    if (format.randomTeams) this.selection.randomFormat.set(format.id);
    else this.selection.format.set(format.id);
  }

  private pickFormat(format: PlayableFormat): void {
    this.setFormat(format);
    this.chipScroll.offset = 0;
    this.closeSheet();
  }

  /** The team for the format, its six in two rows on the colour of their type; or what random formats do instead. */
  private drawTeam(ctx: UiContext, box: Box): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    const format = this.format();
    const team = this.team();
    card(ctx, box);
    if (format.randomTeams) {
      this.drawRandom(ctx, box, format);
      return;
    }
    const teams = this.selection.teams();
    const locked = this.searching() || this.rooms.joining();
    sectionLabel(ctx, 'Your team', box.x + 14, box.y + 22, 160);
    const changeBox = { x: box.x + box.w - 14 - 96, y: box.y + 14, w: 96, h: 40 };
    if (teams.length > 1 && !locked) {
      const focused = ctx.focus.control({ id: 'change-team', ...changeBox, accept: () => this.openSheet('team') });
      pressed(ctx, 'change-team', changeBox, () => {
        renderer.rect(changeBox.x, changeBox.y, changeBox.w, changeBox.h, { fill: p.select, stroke: focused ? p.focus : undefined, border: focused ? 3 : 0, radius: 14 });
        label(ctx, 'Change', changeBox.x + changeBox.w / 2, changeBox.y + 20, { size: 14, bold: true }, p.accentText, { align: 'center' }); // fits: fixed, in its 96
      });
    }
    const nameW = box.w - 28 - (teams.length > 1 ? 108 : 0);
    if (!team) {
      label(ctx, 'No team for this format', box.x + 14, box.y + 46, { size: 20, bold: true }, p.ink, { maxWidth: nameW });
      paragraph(ctx, 'Build one and it shows here, ready to search with.', box.x + 14, box.y + 70, box.w - 28, 20, { size: 14 }, p.muted, 2);
      const build = { x: box.x + 14, y: box.y + 124, w: box.w - 28, h: 57 };
      raised(ctx, 'build-team', build, '+ Build one', { fill: p.accent, shadow: VIVID.accentShadow, ink: VIVID.white, size: 18 }, true, () => this.buildTeam());
      return;
    }
    label(ctx, `${team.favourite ? '★ ' : ''}${team.name}`, box.x + 14, box.y + 46, { size: 20, bold: true }, p.ink, { maxWidth: nameW });
    const header = 68;
    const gap = 8;
    const sets = team.sets.slice(0, 6);
    const rows = Math.max(1, Math.ceil(sets.length / 3));
    const cellW = (box.w - 24 - gap * 2) / 3;
    const cellH = Math.min(190, (box.h - header - 12 - gap * (rows - 1)) / rows);
    sets.forEach((set, i) => {
      const cell = { x: box.x + 12 + (i % 3) * (cellW + gap), y: box.y + header + Math.floor(i / 3) * (cellH + gap), w: cellW, h: cellH };
      this.drawMon(ctx, cell, set.species, set.item);
    });
  }

  /** One Pokémon on its type's tint: sprite, name, type pills, item with its icon. */
  private drawMon(ctx: UiContext, cell: Box, species: string, item: string): void {
    const p = ctx.palette;
    const mega = this.dex.mega(species, item);
    const types = mega?.types ?? this.dex.species(species)?.types ?? speciesInfo(species)?.types ?? [];
    ctx.renderer.rect(cell.x, cell.y, cell.w, cell.h, { fill: typeTint(types[0] ?? 'normal'), radius: 16 });
    const bottom = cell.y + cell.h;
    const size = Math.max(32, Math.min(80, cell.h - 62));
    drawSprite(ctx, mega?.sprite ?? spriteId(species), cell.x + (cell.w - size) / 2, cell.y + (cell.h - 62 - size) / 2 + 2, size, 1);
    label(ctx, species, cell.x + cell.w / 2, bottom - 50, { size: 14, bold: true }, p.ink, { align: 'center', maxWidth: cell.w - 8 });
    const widths = types.map((type) => typePillWidth(ctx, type));
    let x = cell.x + (cell.w - widths.reduce((sum, w) => sum + w, 0) - (widths.length - 1) * 3) / 2;
    types.forEach((type, i) => {
      typePill(ctx, type, x, bottom - 31);
      x += widths[i] + 3;
    });
    const text = item || 'No item';
    const style = { size: 11 };
    const textW = Math.min(cell.w - 34, ctx.text.measure(text, style));
    const icon = item ? 22 : 0;
    const left = cell.x + (cell.w - textW - icon - (icon ? 2 : 0)) / 2;
    if (item) ctx.images.drawItem(item, left, bottom - 24, 22);
    label(ctx, text, left + icon + (icon ? 2 : 0), bottom - 13, style, VIVID.softInk, { maxWidth: cell.w - 34 });
  }

  /** A random format's card: its tile, its name and how it's played. */
  private drawRandom(ctx: UiContext, box: Box, format: PlayableFormat): void {
    const p = ctx.palette;
    sectionLabel(ctx, 'Random teams', box.x + 14, box.y + 22, 160);
    const tile = formatTile(format.id);
    const size = Math.min(120, box.h - 190);
    const cx = box.x + box.w / 2;
    const top = box.y + (box.h - size - 110) / 2 + 10;
    if (size > 40) {
      ctx.renderer.rect(cx - size / 2, top + 6, size, size, { fill: [0, 0, 0, 0.2], radius: 28 });
      ctx.renderer.rect(cx - size / 2, top, size, size, { fill: tile?.colour ?? p.accent, radius: 28 });
      if (tile) label(ctx, tile.glyph, cx, top + size / 2, { size: Math.round(size * 0.5), bold: true }, VIVID.white, { align: 'center' }); // fits: one character
      else pokeBall(ctx, cx, top + size / 2, size * 0.3, VIVID.ballRed, p.ink);
    }
    const textTop = top + Math.max(0, size) + 30;
    label(ctx, format.label, cx, textTop, { size: 20, bold: true }, p.ink, { align: 'center', maxWidth: box.w - 28 });
    label(ctx, format.detail, cx, textTop + 26, { size: 14 }, p.muted, { align: 'center', maxWidth: box.w - 28 });
    label(ctx, 'Showdown hands each player a team', cx, textTop + 50, { size: 13 }, p.muted, { align: 'center', maxWidth: box.w - 28 });
  }

  /** Find a match, the line saying what it does, then Challenge and Edit team. */
  private drawActions(ctx: UiContext, top: number, now: number): void {
    const p = ctx.palette;
    const find = { x: MARGIN, y: top + 14, w: STAGE.w - MARGIN * 2, h: 62 + RAISED_DEPTH };
    const enabled = this.session.active() || this.searching() || (this.online() && this.hasTeam());
    const title = this.session.active()
      ? 'Back to battle'
      : this.rooms.joining()
        ? 'Opponent found!'
        : this.searching()
          ? `Searching… ${clock(now - this.searchSince)}`
          : 'Find a match';
    const style = this.searching() || this.session.active() ? { fill: p.accent, shadow: VIVID.accentShadow, ink: VIVID.white, size: 22, radius: 20 } : ctaStyle();
    raised(ctx, 'find', find, title, style, enabled, () => this.find());
    label(ctx, this.status(), STAGE.w / 2, find.y + find.h + 14, { size: 12 }, p.muted, { align: 'center', maxWidth: STAGE.w - MARGIN * 2 });

    const rowY = find.y + find.h + 28;
    const half = (STAGE.w - MARGIN * 2 - 10) / 2;
    const outgoing = this.challenges.outgoing();
    const waiting = this.challenges.incoming().length - this.unanswered().length;
    const challengeText = outgoing ? 'Cancel challenge' : waiting > 0 ? `Challenges (${waiting})` : 'Challenge a user';
    const h = 50 + RAISED_DEPTH;
    raised(ctx, 'challenge', { x: MARGIN, y: rowY, w: half, h }, challengeText, plainStyle(ctx), this.online(), () => this.challengeAction());
    const team = this.team();
    raised(ctx, 'edit-team', { x: MARGIN + half + 10, y: rowY, w: half, h }, 'Edit team', plainStyle(ctx), team !== null, () => team && void this.router.navigateByUrl(`/teams/${team.id}`));
  }

  // ---------------------------------------------------------------- actions

  /** Searches the ladder with the team picked, cancels the search, or goes back to the open battle. */
  private find(): void {
    if (this.session.active()) {
      void this.router.navigateByUrl('/battle');
      return;
    }
    if (this.rooms.joining()) return;
    if (this.searching()) {
      this.search.cancel();
      return;
    }
    if (!this.online() || !this.hasTeam()) return;
    const team = this.team();
    this.search.search(this.format().id, team ? packTeam(team.sets) : null);
  }

  private challengeAction(): void {
    if (this.challenges.outgoing()) this.challenges.cancelChallenge();
    else if (this.challenges.incoming().length > this.unanswered().length) this.postponed.set([]);
    else this.openSheet('challenge');
  }

  /** A new team in the format shown, opened in the editor. */
  private buildTeam(): void {
    const format = this.format();
    const id = this.store.create(this.store.nextUntitledName(), format.teamFormat ?? format.id, []);
    void this.router.navigateByUrl(`/teams/${id}`);
  }

  private drag(dx: number, dy: number, ended: boolean, x: number, y: number): void {
    if (!this.dragging) {
      const startY = y - dy;
      const row = this.chipRow;
      this.dragging = this.sheet() ? 'sheet' : startY >= row.y && startY < row.y + row.h ? 'chips' : null;
    }
    if (this.dragging === 'sheet') {
      if (this.sheet() === 'formats') this.formatSheet.drag(dy, ended);
      else this.sheetView.drag(dy, ended);
    }
    // The chips slide sideways: the scroller's "down" is their "left".
    else if (this.dragging === 'chips') this.chipScroll.drag(dx, ended);
    if (ended) this.dragging = null;
  }

  // ---------------------------------------------------------------- sheets

  private openSheet(sheet: Exclude<Sheet, null>): void {
    if (DeviceKeyboard.open) DeviceKeyboard.stop();
    this.sheet.set(sheet);
    this.sheetView.reset();
    this.formatSheet.reset();
  }

  private closeSheet(): void {
    if (DeviceKeyboard.open) DeviceKeyboard.stop();
    // Closing a challenge without answering leaves it for later.
    const challenge = this.incoming();
    if (this.sheet() === 'incoming' && challenge && !this.challenges.accepted()) this.postponed.update((list) => [...list, challenge.fromId]);
    this.sheet.set(null);
  }

  private editRival(): void {
    this.typing.set(true);
    DeviceKeyboard.start({
      value: this.rival(),
      maxLength: MAX_NAME_LENGTH,
      enter: 'done',
      input: (value) => this.rival.set(value),
      submit: () => this.sendChallenge(),
      closed: () => this.typing.set(false),
    });
  }

  private sendChallenge(): void {
    const name = this.rival().trim();
    if (!toId(name) || !this.hasTeam()) return;
    const team = this.team();
    this.challenges.challenge(name, this.format().id, team ? packTeam(team.sets) : null);
    this.closeSheet();
  }

  private sheetSpec(): SheetSpec | null {
    const sheet = this.sheet();
    const none = { selectedId: '', filters: [], filter: 0, setFilter: () => undefined, close: () => this.closeSheet() };
    if (sheet === 'team') {
      return {
        ...none,
        subtitle: this.format().label,
        title: 'Choose a team',
        rows: this.selection.teams().map((team) => ({
          id: team.id,
          name: `${team.favourite ? '★ ' : ''}${team.name}`,
          detail: team.sets.map((set) => set.species).join(' · '),
        })),
        selectedId: this.team()?.id ?? '',
        pick: (id) => {
          this.selection.teamId.set(id);
          this.closeSheet();
        },
      };
    }
    if (sheet === 'challenge') {
      const ready = toId(this.rival()) !== '' && this.hasTeam();
      return {
        ...none,
        subtitle: this.format().label,
        title: 'Challenge a user',
        field: { value: this.rival(), placeholder: "Their Showdown name", typing: this.typing(), edit: () => this.editRival() },
        rows: [
          {
            id: 'send',
            name: 'Send challenge',
            detail: !this.hasTeam() ? 'Build a team for this format first' : this.format().randomTeams ? 'Random teams' : `With ${this.team()?.name}`,
            danger: false,
          },
        ],
        pick: () => ready && this.sendChallenge(),
      };
    }
    if (sheet === 'incoming') {
      const challenge = this.incoming();
      if (!challenge) return null;
      return { ...none, ...this.incomingSheet(challenge) };
    }
    return null;
  }

  /** A challenge: accept it (with which team, when it needs one), decline it, or leave it for later. */
  private incomingSheet(challenge: Challenge): Omit<SheetSpec, 'close' | 'selectedId' | 'filters' | 'filter' | 'setFilter'> {
    const format = PLAYABLE_FORMATS.find((f) => f.id === challenge.format);
    const formatName = format?.label ?? challenge.formatName;
    if (this.challenges.accepted()) {
      return { subtitle: formatName, title: `Battle with ${challenge.from}`, rows: [{ id: 'wait', name: 'Opening the battle…' }], pick: () => undefined };
    }
    const teams: Team[] = challenge.needsTeam
      ? inGridOrder(this.store.teams()).filter((team) => team.format === (format?.teamFormat ?? challenge.format) && team.sets.length > 0)
      : [];
    const accepts = challenge.needsTeam
      ? teams.map((team) => ({ id: `team:${team.id}`, name: `Accept with ${team.name}`, detail: team.sets.map((set) => set.species).join(' · ') }))
      : [{ id: 'accept', name: 'Accept', detail: 'Random teams' }];
    const rows = [
      ...accepts,
      ...(challenge.needsTeam && teams.length === 0 ? [{ id: 'none', name: 'No team for this format', detail: 'Build one in Teams to accept' }] : []),
      { id: 'later', name: 'Later' },
      { id: 'decline', name: 'Decline', danger: true },
    ];
    return {
      subtitle: formatName,
      title: `${challenge.from} challenges you`,
      rows,
      pick: (id) => {
        if (id === 'accept') this.challenges.accept(challenge);
        else if (id.startsWith('team:')) {
          const team = teams.find((t) => `team:${t.id}` === id);
          if (team) this.challenges.accept(challenge, packTeam(team.sets));
        } else if (id === 'decline') {
          this.challenges.reject(challenge);
          this.sheet.set(null);
        } else if (id === 'later') this.closeSheet();
      },
    };
  }
}

/** The action panel's height, over the tab bar. */
const ACTIONS_H = 180;

/** A format as its chip names it. */
function chipName(format: PlayableFormat): string {
  return format.label.replace(/^VGC 2026 /, 'VGC ').replace(/ Random Battle$/, ' Random');
}

/** m:ss. */
function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
