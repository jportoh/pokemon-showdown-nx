import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { PageButton, ROLE_KEYS } from '@core/input/console-keys';
import { Router } from '@angular/router';
import { ChampionsDex } from '@core/dex/champions-dex';
import { CanvasFocus, focusInput } from '@core/gl/canvas-ui';
import { GlDiagnostics } from '@core/gl/gl-diagnostics';
import { withAlpha } from '@core/gl/gl-renderer';
import { GlStage, STAGE_H, STAGE_W, StageFrame } from '@core/gl/gl-stage';
import { CanvasKeyboard } from '@core/gl/ui/canvas-keyboard';
import { GlTheme } from '@core/gl/ui/gl-theme';
import { drawGround } from '@core/gl/ui/menu-kit';
import { PageBar } from '@core/gl/ui/page-bar';
import { Box, UiContext, arrowButton, label } from '@core/gl/ui/retro-kit';
import { CanvasAction, KeyboardNavigation } from '@core/input/keyboard-navigation';
import { AppSettings } from '@core/settings/app-settings';
import { SetEditorView } from '@features/teambuilder/gl/set-editor-view';
import { SpriteStage } from '@features/teambuilder/gl/sprite-stage';
import { EDIT_RIGHT, LEGEND_H, LegendEntry, controlsLegend, keyPillButton, shortcutButton } from '@features/teambuilder/gl/tb-draw';
import { NEW_TEAM_ID, TeamGridView, inGridOrder } from '@features/teambuilder/gl/team-grid-view';
import { MAX_TEAM_NAME_LENGTH, TEAM_FORMAT_ID, TEAM_RENAME_ID, TeamView, slotId } from '@features/teambuilder/gl/team-view';
import { PerformanceView } from '@features/teambuilder/gl/performance-view';
import { TRACK_CANCEL_ID, TrackView } from '@features/teambuilder/gl/track-view';
import { battleCount, trackingButton, trackingChipWidth } from '@features/teambuilder/gl/tracking-chip';
import { VALIDATION_BACK_ID, ValidationView } from '@features/teambuilder/gl/validation-view';
import { Team } from '@features/teambuilder/models/team';
import { PokePasteImport, pasteId } from '@features/teambuilder/state/pokepaste-import';
import { TeamStore } from '@features/teambuilder/state/team-store';
import { TrackingStore } from '@features/tracking/state/tracking-store';

/** 'track' and 'untrack' are the questions over the team: tracking it, and deleting it with its history. */
type View = 'teams' | 'team' | 'validate' | 'track' | 'untrack' | 'performance' | 'edit';
const LEAVE_MS = 180;
/** How long the grid's legend shows how an import went. */
const IMPORT_NOTICE_MS = 8000;

/**
 * The Teambuilder, drawn on the stage, in two pages: the teams as cards in a grid (New team first),
 * and a team, as the games' party screen (the focused Pokémon's card on the left, its six slots as
 * rows beside it; Rename and the format in its header, L/R go through the teams, Validate on ZL shows
 * the server's answer in a modal, Delete on ZR held down; on the grid ZR imports a PokePaste). One of its Pokémon being edited takes the
 * whole page (its card stays where the team had it, with its Details or its Stats beside it; L/R switch
 * them, or the filters of a list, ZL picks No item/No move, ZR removes it). B goes back a step:
 * from the editor or the validation to the team, from the team to the grid, from the grid to the menu.
 */
@Component({
  selector: 'app-teambuilder-scene',
  template: '',
})
export class TeambuilderScene {
  private readonly router = inject(Router);
  private readonly stage = inject(GlStage);
  private readonly theme = inject(GlTheme);
  private readonly bar = inject(PageBar);
  private readonly navigation = inject(KeyboardNavigation);
  private readonly settings = inject(AppSettings);
  private readonly store = inject(TeamStore);
  private readonly dex = inject(ChampionsDex);
  private readonly keyboard = inject(CanvasKeyboard);
  private readonly tracking = inject(TrackingStore);
  private readonly pokePaste = inject(PokePasteImport);

  // Nearly every press here opens the next page: it acts once the control is down, so it's seen pressed (L124).
  private readonly focus = new CanvasFocus({ pressFirst: true });
  /** The sprite's stage, the team's card's and the editor's: opening a Pokémon keeps it standing. */
  private readonly spriteStage = new SpriteStage();
  private readonly grid = new TeamGridView(this.focus);
  private readonly teamView = new TeamView(this.focus, this.spriteStage);
  private readonly validation = new ValidationView();
  private readonly trackView = new TrackView();
  private readonly performance = new PerformanceView(this.focus);
  /** Validate shows why the team can't be tracked (it was asked from there). */
  private trackRefused = false;

  private readonly selectedId = signal<string | null>(null);
  private readonly team = computed(() => this.store.team(this.selectedId()));
  private readonly editor = new SetEditorView(this.focus, this.team, () => this.closeEditor(), this.spriteStage);
  private view: View = 'teams';
  private readonly diagnostics = inject(GlDiagnostics);
  /** The diagnostics' own lines (L3 + R3): the damage calcs' time and the sprites' uploads. */
  private diagnosticLines(): string[] {
    const calcs = this.diagnostics.summary('calc');
    const sprites = this.diagnostics.summary('sprite');
    return [
      `Damage calc: ${calcs.count}/s · longest ${calcs.max.toFixed(1)} ms`,
      `Sprite uploads: ${sprites.count}/s · longest ${sprites.max.toFixed(1)} ms`,
    ];
  }

  /** Which game data the teambuilder uses, and how recent it is. */
  private readonly dataSummary = `Reg M-D data: ${this.dex.allSpecies.length} Pokémon · ${this.dex.generated}`;
  private leaving: { at: number } | null = null;
  /** How the last PokePaste import went (on the grid's legend for a while); `at` is null while it's under way. */
  private importNotice: { text: string; error: boolean; at: number | null } | null = null;

  constructor() {
    const hide = this.stage.show({
      draw: (frame) => this.draw(frame),
      input: (action) => this.onAction(action),
      click: (x, y) => !this.leaving && this.focus.click(x, y),
      hover: (x, y) => this.focus.hover(x, y),
      diagnostics: () => this.diagnosticLines(),
    });
    // The grid opens on its first team (stored last), or New.
    this.grid.focusTeam(this.store.teams(), this.store.teams().at(-1)?.id ?? null);
    // On the grid ZL picks a team up (and puts it down), ROLE_KEYS.favourite (X) makes it its format's favourite and ZR imports a PokePaste. On a team L/R go through the
    // teams, ZL validates and ZR deletes it; in the editor L/R switch Details/Stats (or a list's
    // filters), ZL picks No item/No move (on Stats it undoes the points) and ZR removes the Pokémon;
    // ROLE_KEYS.search (Y, also R3) searches an open list, ROLE_KEYS.editRival edits the
    // Calcs rival. Where two roles share a button (X), the newest registered tries first.
    const release = [
      this.navigation.registerButton('buttonZL', () => {
        if (this.leaving) return true;
        if (this.view === 'teams') return this.pressMove();
        if (this.view === 'team') return this.validate();
        if (this.view !== 'edit') return false;
        return this.editor.pressSlot(-1);
      }),
      this.navigation.registerButton('buttonZR', () => {
        if (this.leaving) return true;
        if (this.view === 'teams') return this.grid.isMoving() || this.askPaste();
        if (this.view === 'team') return this.pressDelete();
        if (this.view === 'untrack') {
          this.trackView.pressDelete();
          return true;
        }
        if (this.view !== 'edit') return false;
        return this.editor.pressSlot(1);
      }),
      // In the editor, ZL/ZR go through the team's Pokémon; the other jobs are X (the open thing's
      // option), − (Remove, or who attacks on Calcs) and + (Calcs' field); X tries before
      // ROLE_KEYS.editRival (the later registered goes first).
      this.navigation.registerButton(ROLE_KEYS.removePokemon.button, () => this.leaving !== null || (this.view === 'edit' && this.editor.pressRemove())),
      this.navigation.registerButton(ROLE_KEYS.calcsField.button, () => this.leaving !== null || (this.view === 'edit' && this.editor.pressFieldOpen())),
      this.navigation.registerButton(ROLE_KEYS.trackTeam.button, () => this.leaving === null && this.pressTrack()),
      this.navigation.registerButton('buttonL', () => this.pressLR(-1)),
      this.navigation.registerButton('buttonR', () => this.view !== 'teams' && this.pressLR(1)),
      this.navigation.registerButton(ROLE_KEYS.favourite.button, () => this.view === 'teams' && this.pressFavourite()),
      this.navigation.registerButton(ROLE_KEYS.editRival.button, () => this.leaving !== null || (this.view === 'edit' && this.editor.pressEditRival())),
      this.navigation.registerButton(ROLE_KEYS.versionOnly.button, () => this.leaving === null && this.view === 'performance' && this.hasVersions() && this.performance.pressVersion()),
      this.navigation.registerButton(ROLE_KEYS.hardestFirst.button, () => this.leaving === null && this.view === 'performance' && this.performance.pressOrder()),
      this.navigation.registerButton(ROLE_KEYS.clear.button, () => this.leaving !== null || (this.view === 'edit' && this.editor.pressOption())),
      // An open list's search, without walking up to its box first.
      ...[...new Set<PageButton>(['buttonR3', ROLE_KEYS.search.button])].map((button) =>
        this.navigation.registerButton(button, () => this.leaving !== null || (this.view === 'edit' && this.editor.pressSearch())),
      ),
      // Registered after the search, so it tries first: it only takes the press on Details, with no list open.
      this.navigation.registerButton(ROLE_KEYS.moveOrder.button, () => this.leaving !== null || (this.view === 'edit' && this.editor.pressReorder())),
    ];
    inject(DestroyRef).onDestroy(() => {
      hide();
      release.forEach((fn) => fn());
      this.store.flush();
    });
  }

  // ---------------------------------------------------------------- controls

  private onAction(action: CanvasAction): boolean {
    if (this.leaving) return true;
    if (action === 'back') {
      this.back();
      return true;
    }
    if (action === 'first' || action === 'last') {
      if (this.view === 'edit') this.editor.jump(action);
      else if (this.view === 'teams' && !this.grid.isMoving()) this.grid.jump(action, this.store.teams().length);
      else if (this.view === 'team') this.focus.focus(slotId(action === 'first' ? 0 : Math.max(0, (this.team()?.sets.length ?? 1) - 1)));
      return true;
    }
    return focusInput(this.focus, action) ?? false;
  }

  private back(): void {
    switch (this.view) {
      case 'edit':
        return this.editor.back();
      case 'performance':
        if (this.performance.versions.cancel()) return;
        return this.showSlot(this.teamView.slot);
      case 'track':
      case 'untrack':
      case 'validate':
        return this.showSlot(this.teamView.slot);
      case 'team':
        return this.showTeams();
      default:
        if (this.grid.isMoving()) return this.grid.cancel(this.store.teams());
        return this.leave();
    }
  }

  /** L/R: the team before or after this one (as the grid has them); in the editor, its tabs or filters. */
  private pressLR(by: 1 | -1): boolean {
    if (this.leaving) return true;
    if (this.view === 'edit') return this.editor.pressLR(by);
    if (this.view === 'performance') {
      this.performance.step(by);
      return true;
    }
    if (this.view !== 'team') return false;
    const teams = inGridOrder(this.store.teams());
    const index = teams.findIndex((team) => team.id === this.selectedId());
    const next = teams[index + by];
    if (!next) return true;
    this.openTeam(next.id, by);
    return true;
  }

  /** The grid again, on the team that was shown. */
  private showTeams(): void {
    this.teamView.reset();
    this.view = 'teams';
    this.grid.enter();
    this.grid.focusTeam(this.store.teams(), this.selectedId());
  }

  /**
   * A team's page: from the grid on its first slot, from L/R on the slot the last team was on (or
   * its last Pokémon, when it has fewer). Its rows come in from `from`, and its sprite drops in.
   */
  private openTeam(id: string, from: 1 | -1 = 1): void {
    const pokemon = this.store.team(id)?.sets.length ?? 0;
    const slot = this.view === 'team' ? Math.min(this.teamView.slot, Math.max(0, pokemon - 1)) : 0;
    this.teamView.reset();
    this.teamView.enter(from);
    this.spriteStage.restart();
    this.selectedId.set(id);
    this.showSlot(slot);
  }

  /** A new empty team with a default name, so building one starts without typing anything. */
  private createTeam(): void {
    const id = this.store.create(this.store.nextUntitledName(), this.settings.settings().teamFormat, []);
    this.openTeam(id);
  }

  /** The team, on a slot (the one being edited, or the next one if it was removed). */
  private showSlot(index: number): void {
    if (!this.team()) return this.showTeams();
    this.view = 'team';
    this.focus.focus(slotId(Math.min(index, this.team()?.sets.length ?? 0)));
  }

  /** Back from the editor to the team, on the slot edited; the card slides back up. */
  private closeEditor(): void {
    this.teamView.backFromEditor();
    this.showSlot(this.editor.index());
  }

  private editSlot(index: number): void {
    this.teamView.reset();
    this.view = 'edit';
    this.editor.open(index);
  }

  /** ZL on the grid: picks the focused team up, or puts the one carried down where it is. */
  private pressMove(): boolean {
    if (!this.grid.isMoving()) return this.grid.pickUp(this.store.teams());
    const order = this.grid.drop();
    if (order) this.store.reorder(order);
    return true;
  }

  /** R on the grid: the focused team becomes its format's favourite, or stops being it. */
  private pressFavourite(): boolean {
    if (this.leaving || this.grid.isMoving()) return true;
    const id = this.grid.focusedTeam(this.store.teams());
    if (id) this.store.toggleFavourite(id);
    return id !== null;
  }

  /** ZR on the grid: the keyboard, for a PokePaste's link or ID. */
  private askPaste(): boolean {
    if (this.importNotice?.at === null) return true;
    this.keyboard.open({
      label: 'PokePaste link or ID',
      value: '',
      maxLength: 64,
      hint: (text) => {
        const id = pasteId(text);
        return id ? `PokePaste ${id}` : 'Type the link (pokepast.es/…) or just its ID';
      },
      done: (value) => {
        if (value === null || !value.trim()) return;
        const id = pasteId(value);
        if (id) void this.importPaste(id);
        else this.importNotice = { text: "That isn't a PokePaste link or ID.", error: true, at: performance.now() };
      },
    });
    return true;
  }

  /** The PokePaste as a new team, in the format chosen in Settings; the grid focuses it. */
  private async importPaste(id: string): Promise<void> {
    this.importNotice = { text: 'Importing from pokepast.es…', error: false, at: null };
    try {
      const paste = await this.pokePaste.load(id);
      const name = paste.title.slice(0, MAX_TEAM_NAME_LENGTH).trim() || this.store.nextUntitledName();
      const teamId = this.store.create(name, this.settings.settings().teamFormat, paste.sets);
      const notes = [
        paste.skipped.length ? `left out ${paste.skipped.join(', ')}` : '',
        paste.dropped ? `${paste.dropped} item/ability/move not in the format` : '',
      ].filter(Boolean);
      const text = `Imported ${name}: ${paste.sets.length} Pokémon${notes.length ? ` (${notes.join('; ')})` : ''}`;
      this.importNotice = { text, error: false, at: performance.now() };
      if (this.view === 'teams') this.grid.focusTeam(this.store.teams(), teamId);
    } catch (error) {
      this.importNotice = { text: error instanceof Error ? error.message : "The import didn't work.", error: true, at: performance.now() };
    }
  }

  /** ZL: checks the team against its format on the server; the modal shows the answer when it comes. */
  private validate(): boolean {
    const team = this.team();
    if (!team) return false;
    this.teamView.reset();
    this.validation.validate(team);
    this.trackRefused = false;
    this.view = 'validate';
    this.focus.focus(VALIDATION_BACK_ID);
    return true;
  }

  /**
   * +: asks to track the team, which starts checking it on the server; on the question, + is held to
   * agree. On a tracked team, + opens its performance (tracking
   * can't be turned off), and there, on its versions, goes back to one.
   */
  private pressTrack(): boolean {
    const team = this.team();
    if (this.view === 'track') {
      this.trackView.pressTrack();
      return true;
    }
    if (this.view === 'performance' && this.performance.tab === 'versions' && team) {
      this.performance.versions.press(team);
      return true;
    }
    if (this.view !== 'team' || !team) return false;
    this.teamView.reset();
    if (this.tracking.isTracked(team.id)) {
      this.view = 'performance';
      this.performance.open();
      return true;
    }
    this.trackView.openTrack(team);
    this.view = 'track';
    this.focus.focus(TRACK_CANCEL_ID);
    return true;
  }

  /**
   * ZR: deleting can't be undone, so it's held down until Delete fills up (see draw). A tracked team
   * loses its history too: that's said first, and ZR is held there.
   */
  private pressDelete(): boolean {
    const team = this.team();
    if (!team) return false;
    if (!this.tracking.isTracked(team.id)) {
      this.teamView.pressDelete();
      return true;
    }
    this.teamView.reset();
    this.trackView.openDelete();
    this.view = 'untrack';
    this.focus.focus(TRACK_CANCEL_ID);
    return true;
  }

  /** Tracking's questions, every frame: agreed to, or the team refused by the server (Validate says why). */
  private stepTracking(now: number): void {
    const team = this.team();
    if (!team || this.leaving) return;
    if (this.trackView.stepTrack(now, this.view === 'track')) {
      this.tracking.track(team.id);
      this.showSlot(this.teamView.slot);
    } else if (this.trackView.stepDelete(now, this.view === 'untrack')) {
      this.deleteTeam(team.id);
    } else if (this.view === 'track' && this.trackView.refused()) {
      this.trackRefused = true;
      this.view = 'validate';
      this.focus.focus(VALIDATION_BACK_ID);
    }
  }

  /** The team goes; the grid shows the card that takes its place. */
  private deleteTeam(id: string): void {
    const card = inGridOrder(this.store.teams()).findIndex((team) => team.id === id) + 1;
    this.store.remove(id);
    this.selectedId.set(null);
    this.view = 'teams';
    this.grid.enter();
    this.grid.focusCard(card, this.store.teams().length + 1);
  }

  private leave(): void {
    this.leaving ??= { at: performance.now() };
  }

  // ---------------------------------------------------------------- drawing

  private draw(frame: StageFrame): void {
    const p = this.theme.palette();
    const ctx: UiContext = { ...frame, focus: this.focus, palette: p };
    const { renderer, now } = frame;
    // The team went away (deleted): back to the grid.
    if (this.view !== 'teams' && !this.team()) this.showTeams();
    const shown = this.team();
    if (this.teamView.stepDelete(now, this.view === 'team' && !!shown && !this.leaving) && shown) this.deleteTeam(shown.id);
    this.stepTracking(now);
    renderer.begin(now / 1000, p.bg, p.rim);
    this.focus.begin();
    drawGround(ctx, 1);
    const team = this.team();

    // The pages first: the grid scrolls under the bar and the legend.
    if (this.view === 'teams') {
      this.grid.draw(ctx, {
        teams: this.store.teams(),
        create: () => this.createTeam(),
        open: (id) => this.openTeam(id),
        reorder: (order) => this.store.reorder(order),
      });
    } else if (this.view === 'edit' && team) {
      this.editor.draw(ctx);
    } else if (this.view === 'performance' && team) {
      this.performance.draw(ctx, team, this.version());
    } else if (team) {
      this.teamView.draw(ctx, team, {
        rename: () => this.teamView.rename(team, (name) => this.store.rename(team.id, name)),
        format: (format) => this.store.setFormat(team.id, format),
        validate: () => this.validate(),
        delete: () => this.pressDelete(),
        edit: (index) => this.editSlot(index),
      });
    }
    this.drawBar(ctx);
    if (this.view !== 'edit') this.drawLegend(ctx);
    if (this.view === 'validate' && team) this.validation.draw(ctx, team, () => this.showSlot(this.teamView.slot), this.trackRefused ? "This team can't be tracked yet" : undefined);
    if (this.view === 'track' && team) this.trackView.drawTrack(ctx, team, () => this.showSlot(this.teamView.slot));
    const tracked = this.view === 'untrack' && team ? this.tracking.summary(team) : null;
    if (tracked && team) this.trackView.drawDelete(ctx, team, tracked, () => this.showSlot(this.teamView.slot));

    if (this.leaving) {
      const t = Math.min(1, (now - this.leaving.at) / LEAVE_MS);
      renderer.rect(0, 0, STAGE_W, STAGE_H, { fill: withAlpha(p.bg, t) });
      if (t >= 1) {
        this.leaving = null;
        void this.router.navigateByUrl('/');
      }
    }
    this.focus.end();
    renderer.end();
  }

  /**
   * The bar: where the page is after the title (the team, the Pokémon, the list open; no Back, the
   * legend has B), and on the right how many teams there are, which team this is (L/R go through
   * them), or the team's slots while editing one.
   */
  private drawBar(ctx: UiContext): void {
    const team = this.team();
    const page = { title: 'TEAMBUILDER', icon: 'teambuilder' as const };
    if (this.view === 'edit' && team) {
      this.bar.drawHeader(ctx, { ...page, crumbs: this.editor.crumbs(), trailing: (c, right, cy) => this.editor.drawSlots(c, right, cy) });
    } else if (this.view === 'performance' && team) {
      this.bar.drawHeader(ctx, { ...page, crumbs: [team.name, 'Performance'], trailing: (c, right, cy) => this.drawScope(c, team, right, cy) });
    } else if (this.view !== 'teams' && team) {
      this.bar.drawHeader(ctx, { ...page, crumbs: [team.name], trailing: (c, right, cy) => this.drawTracking(c, team, this.drawPlace(c, team.id, right, cy) - 24, cy) });
    } else {
      const count = this.store.teams().length;
      const text = `${count} team${count === 1 ? '' : 's'}`;
      this.bar.drawHeader(ctx, {
        ...page,
        trailing: (c, right, cy) => {
          let left = right - label(c, text, right, cy, { size: 20 }, c.palette.muted, { align: 'right' }); // fits: a counter
          // More rows than show: ▲ ▼ for a finger (the d-pad scrolls past the edge).
          if (this.grid.canPage(-1, count) || this.grid.canPage(1, count)) {
            arrowButton(c, 'grid-down', { x: left - 68, y: cy - 20, w: 52, h: 40 }, '▼', this.grid.canPage(1, count), () => this.grid.page(1, count));
            arrowButton(c, 'grid-up', { x: left - 128, y: cy - 20, w: 52, h: 40 }, '▲', this.grid.canPage(-1, count), () => this.grid.page(-1, count));
            left -= 128;
          }
          return left;
        },
      });
    }
  }

  /**
   * Before the team's place, ending at `right`: Track team (+), or a tracked one's version and battles
   * ("edited" when its changes haven't been played: they make a new version). Returns where it starts.
   */
  private drawTracking(ctx: UiContext, team: Team, right: number, cy: number): number {
    const tracked = this.tracking.summary(team);
    if (tracked) {
      const note = tracked.edited ? ' edited' : '';
      const width = trackingChipWidth(ctx, tracked, 16, note);
      const box: Box = { x: right - width - 44, y: cy - 20, w: width + 44, h: 40 };
      trackingButton(ctx, 'team-track', box, tracked, note, () => this.pressTrack());
      return box.x;
    }
    const box: Box = { x: right - 156, y: cy - 20, w: 156, h: 40 };
    shortcutButton(ctx, 'team-track', box, ROLE_KEYS.trackTeam.label, 'Track team', { size: 17, primary: true, accept: () => this.pressTrack() });
    return box.x;
  }

  /** The version the team is now, or was edited from. */
  private version(): number {
    const team = this.team();
    return (team && this.tracking.summary(team)?.version) ?? 1;
  }

  /** Whether the team has been played in more than one version, so there's one to pick. */
  private hasVersions(): boolean {
    return (this.tracking.history(this.team()?.id ?? '')?.versions.length ?? 0) > 1;
  }

  /** Which battles the performance counts, ending at `right`: every version's, or the team's version now. */
  private drawScope(ctx: UiContext, team: Team, right: number, cy: number): number {
    const tracked = this.tracking.summary(team);
    if (!tracked) return right;
    const text = this.performance.isOnlyVersion ? `Version ${tracked.version} only` : tracked.versions > 1 ? `All ${tracked.versions} versions · ${battleCount(tracked.battles)}` : battleCount(tracked.battles);
    return right - label(ctx, text, right, cy, { size: 20 }, ctx.palette.ink, { align: 'right', maxWidth: 340 });
  }

  /** "L  Team 2 of 8  R": where the team is among them, in the grid's order; ends at `right`. */
  private drawPlace(ctx: UiContext, id: string, right: number, cy: number): number {
    const teams = inGridOrder(this.store.teams());
    const text = `Team ${teams.findIndex((team) => team.id === id) + 1} of ${teams.length}`;
    if (teams.length < 2) return right - label(ctx, text, right, cy, { size: 20 }, ctx.palette.muted, { align: 'right' }); // fits: a counter
    const rW = Math.max(34, ctx.text.measure('R', { size: 16, bold: true }) + 14);
    let x = right - rW;
    keyPillButton(ctx, 'place-r', 'R', x, cy);
    x -= 12 + label(ctx, text, x - 12, cy, { size: 20 }, ctx.palette.ink, { align: 'right' }); // fits: a counter
    x -= 12 + rW;
    keyPillButton(ctx, 'place-l', 'L', x, cy);
    return x;
  }

  /** The legend of the grid and the team (the editor draws its own); the grid's has the data on the right. */
  private drawLegend(ctx: UiContext): void {
    const p = ctx.palette;
    const focused = this.focus.focused ?? '';
    if (this.view === 'teams') {
      const cy = STAGE_H - LEGEND_H / 2 + 1;
      if (this.grid.isMoving()) {
        controlsLegend(ctx, [
          { keys: ['D-pad'], text: 'Move' },
          { keys: ['A'], text: 'Put down' },
          { keys: ['B'], text: 'Cancel' },
        ]);
        label(ctx, 'Moving the team: put it where you want it', EDIT_RIGHT, cy, { size: 18, bold: true }, p.accentText, { align: 'right' });
        return;
      }
      const team = this.store.team(this.grid.focusedTeam(this.store.teams()));
      const entries: LegendEntry[] = [
        { keys: ['A'], text: focused === NEW_TEAM_ID ? 'New team' : 'Open' },
        { keys: ['B'], text: 'Menu' },
      ];
      if (team) entries.push({ keys: ['ZL'], text: 'Move' }, { keys: [ROLE_KEYS.favourite.label], text: team.favourite ? 'Unfavourite' : 'Favourite' });
      entries.push({ keys: ['ZR'], text: 'Import PokePaste' });
      controlsLegend(ctx, entries);
      const notice = this.importNotice;
      if (notice?.at != null && ctx.now - notice.at > IMPORT_NOTICE_MS) this.importNotice = null;
      if (this.importNotice) label(ctx, this.importNotice.text, EDIT_RIGHT, cy, { size: 18, bold: true }, this.importNotice.error ? p.danger : p.accentText, { align: 'right', maxWidth: 720 });
      else if (this.store.saveFailed()) label(ctx, "Your last change couldn't be saved on this device.", EDIT_RIGHT, cy, { size: 18, bold: true }, p.danger, { align: 'right' });
      else label(ctx, this.dataSummary, EDIT_RIGHT, cy, { size: 18 }, p.muted, { align: 'right', maxWidth: 720 });
      return;
    }
    if (this.view === 'validate' || this.view === 'track' || this.view === 'untrack') {
      controlsLegend(ctx, [{ keys: ['B'], text: this.view === 'validate' ? 'Close' : 'Cancel' }]);
      return;
    }
    if (this.view === 'performance' && this.performance.tab === 'versions') {
      const { isAsking, canGoBack } = this.performance.versions;
      const entries: LegendEntry[] = isAsking ? [{ keys: ['B'], text: 'Cancel' }] : [{ keys: ['B'], text: 'Team' }, { keys: ['L', 'R'], text: 'Page' }];
      if (canGoBack && !isAsking) entries.push({ keys: [ROLE_KEYS.trackTeam.label], text: 'Go back to it' });
      controlsLegend(ctx, entries);
      return;
    }
    if (this.view === 'performance') {
      const scope = this.performance.isOnlyVersion ? 'All versions' : `Only version ${this.version()}`;
      const entries: LegendEntry[] = [{ keys: ['B'], text: 'Team' }, { keys: ['L', 'R'], text: 'Page' }];
      if (this.hasVersions()) entries.push({ keys: [ROLE_KEYS.versionOnly.label], text: scope });
      if (this.performance.tab === 'overview') entries.unshift({ keys: ['A'], text: 'See more' });
      if (this.performance.tab === 'matchups') entries.push({ keys: [ROLE_KEYS.hardestFirst.label], text: this.performance.isHardestFirst ? 'Most met first' : 'Hardest first' });
      controlsLegend(ctx, entries);
      return;
    }
    const sets = this.team()?.sets.length ?? 0;
    const tracked = this.tracking.isTracked(this.team()?.id ?? '');
    const action = focused === TEAM_RENAME_ID ? 'Rename' : focused === TEAM_FORMAT_ID ? 'Next format' : focused === slotId(sets) ? 'Add Pokémon' : 'Edit';
    const entries: LegendEntry[] = [
      { keys: ['A'], text: action },
      { keys: ['B'], text: 'Teams' },
    ];
    if (this.store.teams().length > 1) entries.push({ keys: ['L', 'R'], text: 'Other team' });
    entries.push({ keys: ['ZL'], text: 'Validate' }, { keys: ['ZR'], text: tracked ? 'Delete' : 'Hold to delete' });
    entries.push({ keys: [ROLE_KEYS.trackTeam.label], text: tracked ? 'Performance' : 'Track' });
    controlsLegend(ctx, entries);
  }
}
