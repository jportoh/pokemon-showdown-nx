import { Component, DestroyRef, Service, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ChampionsDex } from '@core/dex/champions-dex';
import { CanvasFocus, focusInput } from '@core/gl/canvas-ui';
import { Rgba } from '@core/gl/gl-renderer';
import { GlStage, StageFrame } from '@core/gl/gl-stage';
import { STAGE } from '@core/gl/stage-size';
import { GlTheme } from '@core/gl/ui/gl-theme';
import { drawSprite } from '@core/gl/ui/menu-kit';
import { Box, UiContext, label, pressed } from '@core/gl/ui/retro-kit';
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
import { PLAYABLE_FORMATS, PlayableFormat, RANDOM_PLAY_FORMATS, TEAM_PLAY_FORMATS } from '@shared/data/formats';
import { groupDigits } from '@shared/utils/group-digits';
import { spriteId } from '@shared/utils/sprite-id';
import { toId } from '@shared/utils/to-id';
import { DeviceKeyboard } from '../ui/device-keyboard';
import { PickerSheet, SheetSpec } from '../ui/picker-sheet';
import { Scroller } from '../ui/scroller';
import { MobileTab, TabBar, tabBarHeight } from '../ui/tab-bar';
import { tap } from '../ui/touch';

const MARGIN = 14;
const CHIP_H = 40;
const WHITE: Rgba = [1, 1, 1, 1];
/** The phone's formats, the team ones first, as the chips list them. */
const FORMATS: readonly PlayableFormat[] = [...TEAM_PLAY_FORMATS, ...RANDOM_PLAY_FORMATS];
const MAX_NAME_LENGTH = 18;

/** Which of the Battle page's two formats the phone's lobby shows: the team one or the random one. */
@Service()
export class MobileLobbyState {
  readonly random = signal(false);
}

/** The sheet open over the lobby. */
type Sheet = 'team' | 'challenge' | 'incoming' | null;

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
      if (this.incoming() && this.sheet() !== 'incoming' && !this.typing()) this.openSheet('incoming');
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
    renderer.begin(frame.now / 1000, p.bg, p.rim);
    this.focus.begin();
    if (this.searching() && this.searchSince === 0) this.searchSince = frame.now;
    if (!this.searching()) this.searchSince = 0;

    const headerBottom = this.drawHeader(ctx);
    const chipsBottom = this.drawChips(ctx, headerBottom + 12, frame.dt);
    label(ctx, this.format().rules, MARGIN, chipsBottom + 16, { size: 12 }, p.muted, { maxWidth: STAGE.w - MARGIN * 2 });
    const actionsTop = STAGE.h - tabBarHeight() - ACTIONS_H;
    this.drawTeam(ctx, { x: MARGIN, y: chipsBottom + 32, w: STAGE.w - MARGIN * 2, h: actionsTop - chipsBottom - 44 });
    this.drawActions(ctx, actionsTop, frame.now);
    this.tabBar.draw(ctx, 'play', (tab) => this.go(tab));
    const sheet = this.sheetSpec();
    if (sheet) this.sheetView.draw(ctx, sheet, frame.dt);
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
    label(ctx, 'Battle', 16, top + 27, { size: 20, bold: true }, p.ink); // fits: the screen's fixed title
    const counts = this.stats.counts();
    if (counts) label(ctx, `${groupDigits(counts.users)} on now`, STAGE.w - 16, top + 27, { size: 13 }, p.muted, { align: 'right', maxWidth: 180 });
    return bottom;
  }

  /** Every format as a chip, in a row a finger slides sideways. Returns the row's bottom. */
  private drawChips(ctx: UiContext, top: number, dt: number): number {
    const p = ctx.palette;
    const locked = this.searching() || this.rooms.joining();
    const style = { size: 14, bold: true };
    const widths = FORMATS.map((format) => ctx.text.measure(format.label, style) + 32);
    const content = widths.reduce((sum, w) => sum + w + 8, MARGIN * 2 - 8);
    this.chipRow = { x: 0, y: top, w: STAGE.w, h: CHIP_H };
    this.chipScroll.step(dt, STAGE.w, content);
    ctx.renderer.clip({ x: 0, y: top - 4, w: STAGE.w, h: CHIP_H + 8 });
    let x = MARGIN - this.chipScroll.offset;
    FORMATS.forEach((format, i) => {
      const w = widths[i];
      const box = { x, y: top, w, h: CHIP_H };
      x += w + 8;
      if (box.x + w < 0 || box.x > STAGE.w) return;
      const on = format.id === this.format().id;
      const id = `chip-${format.id}`;
      const left = Math.max(0, box.x);
      const right = Math.min(STAGE.w, box.x + w);
      const focused = ctx.focus.control({ id, x: left, y: top, w: right - left, h: CHIP_H, accept: () => !locked && this.setFormat(format) });
      pressed(ctx, id, box, () => {
        ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: on ? p.accent : p.panel, stroke: focused ? p.focus : on ? p.accentHover : p.outline, border: focused ? 3 : 2, radius: CHIP_H / 2 });
        label(ctx, format.label, box.x + w / 2, top + CHIP_H / 2, { size: 14, bold: on }, on ? WHITE : locked ? p.muted : p.ink, { align: 'center' }); // fits: the chip is as wide as its label
      });
    });
    ctx.renderer.clip(null);
    return top + CHIP_H;
  }

  private setFormat(format: PlayableFormat): void {
    this.state.random.set(format.randomTeams);
    if (format.randomTeams) this.selection.randomFormat.set(format.id);
    else this.selection.format.set(format.id);
  }

  /** The team for the format, its six in two rows; or what random formats do instead. */
  private drawTeam(ctx: UiContext, box: Box): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    const format = this.format();
    const team = this.team();
    if (format.randomTeams) {
      const h = 120;
      renderer.rect(box.x, box.y, box.w, h, { fill: p.panel, stroke: p.outline, border: 2, radius: 12 });
      label(ctx, 'RANDOM TEAMS', box.x + 14, box.y + 24, { size: 12, bold: true }, p.muted); // fits: fixed heading
      label(ctx, 'Showdown hands each player a team', box.x + 14, box.y + 52, { size: 17, bold: true }, p.ink, { maxWidth: box.w - 28 });
      label(ctx, format.detail, box.x + 14, box.y + 80, { size: 13 }, p.muted, { maxWidth: box.w - 28 });
      return;
    }
    const teams = this.selection.teams();
    const header = 64;
    // As tall as its rows of Pokémon (one or two), and no taller than the room.
    const rows = team ? Math.max(1, Math.ceil(Math.min(6, team.sets.length) / 3)) : 0;
    const cellsH = team ? Math.min(rows * 106 + (rows - 1) * 8, box.h - header - 12) : 76;
    renderer.rect(box.x, box.y, box.w, header + cellsH + 12, { fill: p.panel, stroke: p.outline, border: 2, radius: 12 });
    label(ctx, 'TEAM', box.x + 14, box.y + 20, { size: 12, bold: true }, p.muted); // fits: fixed heading
    const locked = this.searching() || this.rooms.joining();
    const changeBox = { x: box.x + box.w - 12 - 96, y: box.y + 12, w: 96, h: 40 };
    if (teams.length > 1 && !locked) {
      const focused = ctx.focus.control({ id: 'change-team', ...changeBox, accept: () => this.openSheet('team') });
      pressed(ctx, 'change-team', changeBox, () => {
        renderer.rect(changeBox.x, changeBox.y, changeBox.w, changeBox.h, { fill: p.button, stroke: focused ? p.focus : p.outline, border: focused ? 3 : 2, radius: 8 });
        label(ctx, 'Change', changeBox.x + changeBox.w / 2, changeBox.y + 20, { size: 13, bold: true }, p.ink, { align: 'center' }); // fits: fixed, in its 96
      });
    }
    const nameW = box.w - 28 - (teams.length > 1 ? 108 : 0);
    if (!team) {
      label(ctx, 'No team for this format', box.x + 14, box.y + 44, { size: 18, bold: true }, p.ink, { maxWidth: nameW });
      const build = { x: box.x + 14, y: box.y + header + 8, w: box.w - 28, h: 52 };
      const focused = ctx.focus.control({ id: 'build-team', ...build, accept: () => this.buildTeam() });
      pressed(ctx, 'build-team', build, () => {
        renderer.rect(build.x, build.y, build.w, build.h, { fill: p.button, stroke: focused ? p.focus : p.outline, border: focused ? 3 : 2, radius: 10 });
        label(ctx, '+ Build one', build.x + build.w / 2, build.y + build.h / 2, { size: 16, bold: true }, p.accentText, { align: 'center' }); // fits: fixed, short
      });
      return;
    }
    label(ctx, `${team.favourite ? '★ ' : ''}${team.name}`, box.x + 14, box.y + 44, { size: 18, bold: true }, p.ink, { maxWidth: nameW });
    const gap = 8;
    const cellW = (box.w - 24 - gap * 2) / 3;
    const cellH = (cellsH - gap * (rows - 1)) / rows;
    team.sets.slice(0, 6).forEach((set, i) => {
      const cell = { x: box.x + 12 + (i % 3) * (cellW + gap), y: box.y + header + Math.floor(i / 3) * (cellH + gap), w: cellW, h: cellH };
      renderer.rect(cell.x, cell.y, cell.w, cell.h, { fill: p.select, stroke: p.rim, border: 2, radius: 10 });
      const size = Math.min(64, cellH - 40);
      drawSprite(ctx, this.dex.mega(set.species, set.item)?.sprite ?? spriteId(set.species), cell.x + (cell.w - size) / 2, cell.y + 2, size, 1);
      label(ctx, set.species, cell.x + cell.w / 2, cell.y + cell.h - 30, { size: 13, bold: true }, p.ink, { align: 'center', maxWidth: cell.w - 8 });
      label(ctx, set.item || 'No item', cell.x + cell.w / 2, cell.y + cell.h - 13, { size: 11 }, p.muted, { align: 'center', maxWidth: cell.w - 8 });
    });
  }

  /** Find a match, the line saying what it does, then Challenge and Edit team. */
  private drawActions(ctx: UiContext, top: number, now: number): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    renderer.rect(0, top, STAGE.w, ACTIONS_H, { fill: p.bar });
    renderer.rect(0, top, STAGE.w, 2, { fill: p.outline });
    const find = { x: MARGIN, y: top + 12, w: STAGE.w - MARGIN * 2, h: 60 };
    const enabled = this.session.active() || this.searching() || (this.online() && this.hasTeam());
    const title = this.session.active()
      ? 'Back to battle'
      : this.rooms.joining()
        ? 'Opponent found!'
        : this.searching()
          ? `Searching… ${clock(now - this.searchSince)}`
          : 'Find a match';
    const findFocused = ctx.focus.control({ id: 'find', ...find, accept: () => this.find() });
    pressed(ctx, 'find', find, () => {
      const fill = enabled ? (this.searching() ? p.accentHover : p.accent) : p.button;
      renderer.rect(find.x, find.y + 4, find.w, find.h, { fill: enabled ? p.accentHover : p.rim, radius: 12 });
      renderer.rect(find.x, find.y, find.w, find.h, { fill, stroke: findFocused ? p.focus : enabled ? p.accentHover : p.rim, border: findFocused ? 3 : 2, radius: 12 });
      label(ctx, title, find.x + find.w / 2, find.y + find.h / 2, { size: 20, bold: enabled }, enabled ? WHITE : p.muted, { align: 'center', maxWidth: find.w - 24 });
    });
    label(ctx, this.status(), STAGE.w / 2, find.y + find.h + 16, { size: 12 }, p.muted, { align: 'center', maxWidth: STAGE.w - MARGIN * 2 });

    const rowY = find.y + find.h + 30;
    const half = (STAGE.w - MARGIN * 2 - 10) / 2;
    const outgoing = this.challenges.outgoing();
    const waiting = this.challenges.incoming().length - this.unanswered().length;
    const challengeText = outgoing ? 'Cancel challenge' : waiting > 0 ? `Challenges (${waiting})` : 'Challenge a user';
    this.secondary(ctx, 'challenge', { x: MARGIN, y: rowY, w: half, h: 48 }, challengeText, this.online(), () => this.challengeAction());
    const team = this.team();
    this.secondary(ctx, 'edit-team', { x: MARGIN + half + 10, y: rowY, w: half, h: 48 }, 'Edit team', team !== null, () => team && void this.router.navigateByUrl(`/teams/${team.id}`));
  }

  private secondary(ctx: UiContext, id: string, box: Box, text: string, enabled: boolean, accept: () => void): void {
    const p = ctx.palette;
    const focused = ctx.focus.control({ id, ...box, accept: () => enabled && accept() });
    pressed(ctx, id, box, () => {
      ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: enabled ? p.panel : p.button, stroke: focused ? p.focus : enabled ? p.outline : p.rim, border: focused ? 3 : 2, radius: 10 });
      label(ctx, text, box.x + box.w / 2, box.y + box.h / 2, { size: 15, bold: enabled }, enabled ? p.ink : p.muted, { align: 'center', maxWidth: box.w - 16 });
    });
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
    if (this.dragging === 'sheet') this.sheetView.drag(dy, ended);
    // The chips slide sideways: the scroller's "down" is their "left".
    else if (this.dragging === 'chips') this.chipScroll.drag(dx, ended);
    if (ended) this.dragging = null;
  }

  // ---------------------------------------------------------------- sheets

  private openSheet(sheet: Exclude<Sheet, null>): void {
    if (DeviceKeyboard.open) DeviceKeyboard.stop();
    this.sheet.set(sheet);
    this.sheetView.reset();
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
const ACTIONS_H = 150;

/** m:ss. */
function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
