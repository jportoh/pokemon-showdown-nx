import { Component, DestroyRef, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { AudioEngine } from '@core/audio/audio-engine';
import { Soundtrack } from '@core/audio/soundtrack';
import { Router } from '@angular/router';
import { CanvasFocus, focusInput } from '@core/gl/canvas-ui';
import { rgba, withAlpha } from '@core/gl/gl-renderer';
import { GlStage, StageFrame } from '@core/gl/gl-stage';
import { ImagePriority } from '@core/gl/sprite-bitmaps';
import { STAGE } from '@core/gl/stage-size';
import { GlTheme } from '@core/gl/ui/gl-theme';
import { Box, UiContext, label, paragraph, pressed } from '@core/gl/ui/retro-kit';
import { statRows } from '@core/dex/generations';
import { moveInfo } from '@core/dex/moves';
import { abilityName, itemName } from '@core/dex/names';
import { barColor } from '@features/battle/gl/hp-bar';
import { ShowdownBattleConnection } from '@features/battle/live/showdown-battle-connection';
import { SpectateBattleConnection } from '@features/battle/live/spectate-battle-connection';
import { ReplayBattleConnection } from '@features/battle/replay/replay-battle-connection';
import { pokemonInfoView } from '@features/battle/gl/screen/pokemon-info-view';
import { BattleLogEntry, BattleRequest, RequestMove, SideId, SlotKey } from '@features/battle/models/battle';
import { BattleChoices, TargetOption } from '@features/battle/state/battle-choices';
import { BattleSession } from '@features/battle/state/battle-session';
import { PokemonInspection } from '@features/battle/state/pokemon-inspection';
import { BattleStore, parseCondition, timerSecondsLeft } from '@features/battle/state/battle-store';
import { STATUS } from '@features/battle/state/status-conditions';
import { BattleRooms } from '@features/connection/battle-rooms';
import { ShowdownChallenges } from '@features/connection/showdown-challenges';
import { ShowdownLogin } from '@features/connection/showdown-login';
import { SpriteSet, spriteId } from '@shared/utils/sprite-id';
import { toId } from '@shared/utils/to-id';
import { PickerSheet, SheetRow, SheetSpec } from '../ui/picker-sheet';
import { PhoneField } from './phone-field';
import { conditionColor, conditionTurns } from '@features/battle/state/field-conditions';
import { FieldCondition } from '@features/battle/models/battle';
import { CardMove, PokemonCard, drawPokemonSheet } from './pokemon-sheet';
import { VIVID, typeColour } from '../ui/phone-theme';
import { backHeader } from '../ui/screen-header';
import { tap } from '../ui/touch';
import { RAISED_DEPTH, card, chip, ctaStyle, moveKind, plainStyle, raised } from '../ui/vivid';

const MARGIN = 14;
/** The command panel under the field: the prompt's row and the moves' 2x2 grid. */
const PROMPT_H = 52;
/** How long the end's victory or defeat music plays before it fades out (the phone's menus are silent). */
const END_MUSIC_MS = 7000;
/** A field condition's chip. */
const CONDITION_H = 22;
const MOVE_H = 74;
const PANEL_H = PROMPT_H + 10 + MOVE_H * 2 + 10 + 16;
const BOX_H = 42;

type Sheet = 'switch' | 'menu' | 'forfeit' | 'team' | 'info' | null;

/**
 * The battle, in portrait (mockup "dobles en vertical"): under the header, the field from the
 * opponent's status boxes and Pokémon at the top to ours at the foot, with the latest message between
 * them; under it, the command panel. While we choose, it shows the moves of the Pokémon whose turn it
 * is (a 2x2 grid in the types' colours) with Mega or Tera and Switch; a move that needs a target lights
 * up the ones it can hit, picked with a tap on the field or on the panel's buttons. Switching (or a
 * forced switch) opens the team as a sheet. Team preview, the wait for the opponent and the end take
 * the panel's place. The battle itself is the console's (BattleStore, BattleChoices): only the
 * drawing is the phone's. The back arrow goes to the lobby with the battle kept; ⋯ holds the timer and
 * forfeiting. A battle watched (a live one from the Live tab, or a replay) shows both teams by name and
 * the panel turns into the playback's controls; the back arrow leaves it for the Live tab.
 */
@Component({
  selector: 'app-mobile-battle-scene',
  template: '',
})
export class MobileBattleScene {
  private readonly router = inject(Router);
  private readonly stage = inject(GlStage);
  private readonly theme = inject(GlTheme);
  private readonly session = inject(BattleSession);
  private readonly rooms = inject(BattleRooms);
  private readonly login = inject(ShowdownLogin);
  private readonly challenges = inject(ShowdownChallenges);
  protected readonly store = inject(BattleStore);
  protected readonly choices = inject(BattleChoices);
  private readonly inspection = inject(PokemonInspection);
  private readonly audio = inject(AudioEngine);
  private readonly soundtrack = inject(Soundtrack);
  /** The field: backdrop, Pokémon and the console's animations, laid out in portrait. */
  private readonly field = new PhoneField();
  /** The team member whose sheet is open (its side, and its place in the side's team), and whether it came from the team list. */
  private readonly inspected = signal<{ side: SideId; index: number; fromTeam: boolean } | null>(null);
  /** The team list's side. */
  private readonly teamSide = signal<SideId>('p1');

  private readonly focus = new CanvasFocus();
  private readonly sheetView = new PickerSheet();
  private readonly sheet = signal<Sheet>(null);

  /** Team preview: the server's request while it waits for our pick. */
  private readonly previewRequest = computed(() => {
    const request = this.store.request();
    return request?.teamPreview && !this.store.result() && !this.store.watching() ? request : null;
  });
  /** How many we bring (VGC: 4 of 6), and the order picked so far (0-based places in the team). */
  private readonly toBring = computed(() => {
    const request = this.previewRequest();
    return request ? Math.min(request.maxChosenTeamSize ?? request.side.pokemon.length, request.side.pokemon.length) : 0;
  });
  /** The request answered (Done), kept until the battle starts so our team and line-up stay in view. */
  private readonly answered = linkedSignal<unknown, BattleRequest | null>({ source: () => this.store.teamPreview(), computation: () => null });
  private readonly order = linkedSignal<unknown, number[]>({
    source: () => this.previewRequest()?.rqid,
    // Done taken back (the same request again) keeps the picks.
    computation: (_rqid, previous) => (previous && this.answered() ? previous.value : []),
  });

  /** A forced switch (a Pokémon fainted, U-turn) opens the team by itself. */
  private readonly switching = computed(() => this.sheet() === 'switch' || (this.choices.forceSwitch() && this.choices.slot() !== null));

  constructor() {
    const start = this.session.takeStartRequest();
    if (start?.kind === 'live') this.startLive(start.roomId);
    else if (start?.kind === 'spectate') this.store.start(new SpectateBattleConnection(this.rooms, start.roomId));
    else if (!this.session.active()) void this.router.navigateByUrl('/play');
    // A rematch accepted while this one's over takes its place.
    const rematches = this.rooms.started.subscribe((roomId) => {
      if (this.store.result() || this.store.lost()) this.startLive(roomId);
    });
    // The battle over: its end music for a moment, then quiet (the console's goes on into the menus' music).
    // (Not cancelled with the screen: leaving it by the tab bar mustn't leave the music on.)
    effect(() => {
      if (!this.store.result()) return;
      const battle = untracked(() => this.store.battleId());
      setTimeout(() => {
        if (this.store.battleId() === battle && this.store.result()) this.audio.stopMusic();
      }, END_MUSIC_MS);
    });
    const hide = this.stage.show({
      draw: (frame) => this.draw(frame),
      input: (action) => (action === 'back' ? (this.back(), true) : (focusInput(this.focus, action) ?? false)),
      click: (x, y) => tap(this.focus, x, y),
      hover: (x, y) => this.focus.hover(x, y),
      drag: (_dx, dy, ended) => this.sheetView.drag(dy, ended),
    });
    inject(DestroyRef).onDestroy(() => {
      hide();
      rematches.unsubscribe();
      this.field.stop();
    });
  }

  private startLive(roomId: string): void {
    this.sheet.set(null);
    this.store.start(new ShowdownBattleConnection(this.rooms, roomId, this.login.userId()));
  }

  private get over(): boolean {
    return !!this.store.result() || !!this.store.lost();
  }

  /** The back arrow (or B): closes what's open, steps back a choice, else goes to the lobby with the battle kept. */
  private back(): void {
    if (this.sheet() === 'info' && this.inspected()?.fromTeam) this.sheet.set('team');
    else if (this.sheet()) this.sheet.set(null);
    else if (this.store.watching()) this.leave();
    else if (this.choices.pendingMove()) this.choices.back();
    else if (this.over) this.leave();
    else void this.router.navigateByUrl('/play');
  }

  private leave(): void {
    const watching = this.store.watching();
    if (!watching) this.challenges.cancelChallenge();
    this.store.close();
    // Closing a battle starts the menus' music on the console; the phone's menus have none.
    this.soundtrack.leave();
    this.audio.stopMusic();
    void this.router.navigateByUrl(watching ? '/live' : '/play');
  }

  /** The replay being watched, from its start again. */
  private restartReplay(): void {
    const replay = this.store.replay();
    if (replay) this.store.start(new ReplayBattleConnection(replay));
  }

  // ---------------------------------------------------------------- drawing

  private draw(frame: StageFrame): void {
    const p = this.theme.palette();
    const ctx: UiContext = { ...frame, focus: this.focus, palette: p };
    frame.renderer.beginPlain(p.bg);
    this.focus.begin();

    const sides = this.store.sides();
    const rival = sides.p2.name || 'your opponent';
    const watching = this.store.watching();
    const title = watching ? `${sides.p1.name || 'Player 1'} vs ${sides.p2.name || 'Player 2'}` : `vs ${rival}`;
    const top = backHeader(ctx, title, this.subtitle(), () => this.back(), this.over || watching ? undefined : () => this.sheet.set('menu'));
    const panelTop = STAGE.h - STAGE.insetBottom - PANEL_H;
    const field = { x: 0, y: top + 6, w: STAGE.w, h: panelTop - top - 12 };

    if (watching && this.store.teamPreview()) {
      this.drawWatchedPreview(ctx, field);
      this.drawPanel(ctx, panelTop);
    } else if (this.previewRequest() || this.store.teamPreview()) {
      this.drawTeamPreview(ctx, field, panelTop);
    } else {
      this.drawField(ctx, field, frame.dt);
      this.drawPanel(ctx, panelTop);
    }
    this.drawSheet(ctx, frame.dt);
    this.focus.end();
    frame.renderer.end();
  }

  private subtitle(): string {
    const format = this.store.format().replace(/^\[Gen \d+\] /, '');
    const turn = this.store.turn();
    const timer = this.store.battleTimer();
    const seconds = timer ? timerSecondsLeft(timer, Date.now()) : null;
    const parts = [turn > 0 ? `Turn ${turn}` : this.store.teamPreview() ? 'Team preview' : 'Starting', format];
    if (seconds !== null && !this.over && !this.store.watching()) parts.push(`⏱ ${seconds}s`);
    return parts.filter(Boolean).join(' · ');
  }

  /**
   * The field (PhoneField: the backdrop, the Pokémon and their animations), the opponent's status
   * boxes along its top and ours along its foot. A tap on a Pokémon or its box opens its sheet; while a
   * move's target is picked, the ones it can hit are ringed and take the tap instead.
   */
  private drawField(ctx: UiContext, field: Box, dt: number): void {
    this.field.draw(ctx, field, ctx.now, dt);
    const doubles = this.store.gameType() === 'doubles';
    const targets = this.over ? [] : this.choices.targetOptions();
    const choosingSlot = this.over || this.choices.pendingMove() ? null : this.choices.slot();

    for (const slot of this.field.slots) {
      if (!slot.pokemon || !this.field.visible(slot.key)) continue;
      const index = slot.key[2] === 'b' ? 1 : 0;
      const target = targets.find((t) => (slot.own ? !t.foe && t.target === -(index + 1) : t.foe && t.target === index + 1));
      const hit = { x: slot.left + slot.size * 0.15, y: slot.top + slot.size * 0.2, w: slot.size * 0.7, h: slot.size * 0.72 };
      if (target?.allowed) this.targetRing(ctx, slot.key, hit, target);
      else ctx.focus.control({ id: `info-${slot.key}`, ...hit, accept: () => this.openInfo(slot.key) });
    }

    // The boxes: theirs along the top (their first Pokémon on our right), ours along the foot.
    const columns = doubles ? 2 : 1;
    const colW = doubles ? (STAGE.w - MARGIN * 2 - 8) / 2 : 210;
    const foeOrder = doubles ? [1, 0] : [0];
    foeOrder.forEach((index, i) => {
      const x = doubles ? MARGIN + i * (colW + 8) : MARGIN;
      this.statusBox(ctx, { x, y: field.y + 6, w: colW, h: BOX_H }, `p2${index ? 'b' : 'a'}`, false, false);
    });
    for (let i = 0; i < columns; i++) {
      const x = doubles ? MARGIN + i * (colW + 8) : STAGE.w - MARGIN - colW;
      this.statusBox(ctx, { x, y: field.y + field.h - BOX_H - 6, w: colW, h: BOX_H }, `p1${i ? 'b' : 'a'}`, true, choosingSlot === i);
    }
    this.drawConditions(ctx, field);
    this.field.drawLabels(ctx, ctx.now);
  }

  /**
   * What lasts on the field, as small chips with the turns left: under their boxes their side's
   * (Tailwind, Reflect, hazards) on the left and the whole field's (weather, terrain, rooms) on the
   * right; over our boxes our side's.
   */
  private drawConditions(ctx: UiContext, field: Box): void {
    const state = this.store.field();
    const turn = this.store.turn();
    const text = (c: FieldCondition): string => {
      const turns = conditionTurns(c, turn);
      return turns ? `${c.name} ${turns.left}` : c.layers > 1 ? `${c.name} ×${c.layers}` : c.name;
    };
    const whole = [state.weather, state.terrain, ...state.rooms].filter((c): c is FieldCondition => !!c);
    const top = field.y + 6 + BOX_H + 6;
    let x = MARGIN;
    for (const c of state.sides.p2) x = this.conditionChip(ctx, c, text(c), x, top, 'left') + 6;
    let right = STAGE.w - MARGIN;
    for (const c of whole) right = this.conditionChip(ctx, c, text(c), right, top, 'right') - 6;
    x = MARGIN;
    const ownTop = field.y + field.h - BOX_H - 6 - 6 - CONDITION_H;
    for (const c of state.sides.p1) x = this.conditionChip(ctx, c, text(c), x, ownTop, 'left') + 6;
  }

  /** One condition: a dark pill with its colour's dot. Returns its far edge. */
  private conditionChip(ctx: UiContext, condition: FieldCondition, text: string, at: number, y: number, from: 'left' | 'right'): number {
    const style = { size: 11, bold: true };
    const w = Math.min(150, ctx.text.measure(text, style) + 28);
    const x = from === 'left' ? at : at - w;
    ctx.renderer.rect(x, y, w, CONDITION_H, { fill: [0.06, 0.09, 0.16, 0.78], radius: CONDITION_H / 2 });
    ctx.renderer.circle(x + 11, y + CONDITION_H / 2, 4, rgba(conditionColor(condition)));
    label(ctx, text, x + 19, y + CONDITION_H / 2, style, VIVID.white, { maxWidth: w - 25 });
    return from === 'left' ? x + w : x;
  }

  /** A Pokémon's box: its name, HP bar (sliding to a new value), HP (ours exact, theirs in percent) and status. A tap opens its sheet. */
  private statusBox(ctx: UiContext, box: Box, key: SlotKey, own: boolean, choosing: boolean): void {
    const pokemon = this.store.sides()[own ? 'p1' : 'p2'].active[key[2] === 'b' ? 1 : 0];
    if (!pokemon) return;
    const p = ctx.palette;
    const { renderer } = ctx;
    const id = `box-${key}`;
    ctx.focus.control({ id, ...box, accept: () => this.openInfo(key) });
    pressed(ctx, id, box, () => {
      renderer.rect(box.x, box.y + 3, box.w, box.h, { fill: VIVID.cardShadow, radius: 12, softness: 8 });
      renderer.rect(box.x, box.y, box.w, box.h, { fill: withAlpha(p.panel, 0.94), stroke: choosing ? p.accent : undefined, border: choosing ? 3 : 0, radius: 12 });
      const fraction = this.field.hpShown(key, pokemon, ctx.now);
      const exact = own && !this.store.watching();
      const hpText = pokemon.fainted ? 'Fainted' : exact ? `${Math.round(fraction * pokemon.maxHp)}/${pokemon.maxHp}` : `${Math.ceil(fraction * 100)}%`;
      const hpW = Math.min(70, ctx.text.measure(hpText, { size: 11, bold: true }) + 2);
      const status = STATUS[pokemon.status];
      const statusW = status ? 34 : 0;
      const name = `${pokemon.name}${pokemon.level !== 100 && pokemon.level !== 50 ? ` L${pokemon.level}` : ''}`;
      label(ctx, name, box.x + 10, box.y + 14, { size: 13, bold: true }, p.ink, { maxWidth: box.w - 24 - hpW - statusW });
      if (status) {
        const sx = box.x + box.w - 10 - hpW - statusW;
        renderer.rect(sx, box.y + 7, 30, 14, { fill: rgba(status.color), radius: 7 });
        label(ctx, status.text, sx + 15, box.y + 14, { size: 9, bold: true }, VIVID.white, { align: 'center' }); // fits: three capitals
      }
      label(ctx, hpText, box.x + box.w - 10, box.y + 14, { size: 11, bold: true }, p.muted, { align: 'right', maxWidth: 70 });
      const bar = { x: box.x + 10, y: box.y + 26, w: box.w - 20, h: 8 };
      renderer.rect(bar.x, bar.y, bar.w, bar.h, { fill: p.segmentFree, radius: 4 });
      if (fraction > 0) renderer.rect(bar.x, bar.y, Math.max(8, bar.w * fraction), bar.h, { fill: rgba(barColor(fraction)), radius: 4 });
    });
  }

  /** A Pokémon the move can hit, while its target is picked: a pulsing ring and a tag; a tap picks it. */
  private targetRing(ctx: UiContext, key: SlotKey, box: Box, target: TargetOption): void {
    const { renderer } = ctx;
    const pulse = 0.5 + 0.5 * Math.sin(ctx.now / 220);
    const ring = { x: box.x - 8, y: box.y - 8, w: box.w + 16, h: box.h + 16 };
    const colour = target.foe ? VIVID.ctaFrom : ctx.palette.accent;
    ctx.focus.control({ id: `target-${key}`, ...ring, accept: () => this.choices.chooseTarget(target.target) });
    pressed(ctx, `target-${key}`, ring, () => {
      renderer.rect(ring.x, ring.y, ring.w, ring.h, { fill: withAlpha(VIVID.white, 0.12 + pulse * 0.12), stroke: withAlpha(colour, 0.7 + pulse * 0.3), border: 4, radius: Math.min(ring.w, ring.h) / 2 });
      const tag = target.foe ? 'Tap' : 'Ally';
      // Under theirs; over ours, whose status box sits under them.
      const tagY = target.foe ? ring.y + ring.h - 14 : ring.y - 10;
      renderer.rect(ring.x + ring.w / 2 - 26, tagY, 52, 24, { fill: colour, radius: 12 });
      label(ctx, tag, ring.x + ring.w / 2, tagY + 12, { size: 13, bold: true }, VIVID.white, { align: 'center' }); // fits: one short word
    });
  }

  // ---------------------------------------------------------------- Pokémon sheets

  /** Opens the sheet of the Pokémon in a place on the field. */
  private openInfo(key: SlotKey): void {
    const side = key.slice(0, 2) as SideId;
    const pokemon = this.store.sides()[side].active[key[2] === 'b' ? 1 : 0];
    if (!pokemon) return;
    const team = this.inspection.teams()[side];
    let index = team.findIndex((entry) => entry.member.seen?.ident === pokemon.ident);
    if (index < 0) index = team.findIndex((entry) => entry.member.active && toId(entry.member.species) === toId(pokemon.species));
    if (index < 0) return;
    this.inspected.set({ side, index, fromTeam: false });
    this.sheet.set('info');
  }

  private openTeams(): void {
    this.teamSide.set('p1');
    this.sheetView.reset();
    this.sheet.set('team');
  }

  /** What the open sheet shows of its Pokémon: the battle's knowledge, and for ours (while playing) our own request's. */
  private infoCard(): PokemonCard | null {
    const target = this.inspected();
    if (!target) return null;
    const entry = this.inspection.teams()[target.side][target.index];
    if (!entry) return null;
    const { member } = entry;
    const gen = this.store.gen();
    const owner = this.store.sides()[target.side].name;
    const view = pokemonInfoView(entry, owner, gen);
    const seen = member.seen;
    const own = target.side === 'p1' && !this.store.watching();
    const request = own
      ? this.store.request()?.side.pokemon.find((p) => (seen && p.ident === seen.ident) || toId(p.details.split(',')[0]) === toId(member.species))
      : undefined;
    const condition = request ? parseCondition(request.condition, 100) : null;
    const rows = statRows(gen);
    const moves: CardMove[] = request
      ? request.moves.map((id) => {
          const info = moveInfo(id, gen);
          return { name: info?.name ?? id, type: info?.type ?? '', category: info?.category ?? '' };
        })
      : view.moves.map((move) => {
          const info = move.known ? moveInfo(move.name, gen) : null;
          return { name: move.name, type: info?.type ?? '', category: info?.category ?? '' };
        });
    const hp = condition ? (condition.maxHp ? condition.hp / condition.maxHp : 0) : seen ? (seen.fainted || !seen.maxHp ? 0 : seen.hp / seen.maxHp) : null;
    const status = view.status ?? (condition?.status ? STATUS[condition.status] : null) ?? null;
    return {
      sprite: seen?.sprite ?? spriteId(member.species),
      name: view.name,
      subtitle: [owner ? `${owner}'s` : '', view.subtitle].filter(Boolean).join(' · '),
      types: seen?.tera ? [seen.tera] : view.types.map((type) => type.text),
      tera: !!seen?.tera,
      hp,
      hpText: condition ? (condition.hp > 0 ? `${condition.hp}/${condition.maxHp} HP` : 'Fainted') : (view.hp ? `${view.hp.text} HP` : 'Not seen yet'),
      status: status ? { text: status.text, color: status.color } : null,
      note: view.note,
      stats: view.stats.map((stat, i) => {
        const id = rows[i]?.id;
        const real = id === 'hp' ? condition?.maxHp : id ? request?.stats?.[id] : undefined;
        return { label: stat.label, base: stat.value, stage: stat.stage, real };
      }),
      item: request ? (request.item ? itemName(request.item) : 'No item') : view.item,
      itemId: request ? request.item : view.itemId,
      ability: request ? abilityName(request.ability ?? request.baseAbility ?? '') : view.ability,
      moves,
      movesSeen: !request && !entry.sheet,
    };
  }

  // ---------------------------------------------------------------- the panel

  private drawPanel(ctx: UiContext, top: number): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    renderer.rect(0, top - 4, STAGE.w, STAGE.h - top + 4, { fill: VIVID.cardShadow, softness: 12 });
    renderer.rect(0, top, STAGE.w, STAGE.h - top + 30, { fill: p.panel, radius: 26 });
    const body = { x: MARGIN, y: top + 12, w: STAGE.w - MARGIN * 2, h: PANEL_H - 12 };
    if (this.over) return this.drawEnd(ctx, body);
    if (this.store.watching()) return this.drawWatching(ctx, body);
    if (this.choices.slot() !== null && this.choices.pendingMove()) return this.drawTargets(ctx, body);
    if (this.choices.slot() !== null && !this.choices.forceSwitch()) return this.drawMoves(ctx, body);
    this.drawWaiting(ctx, body);
  }

  /** "What will Incineroar do?", Mega or Tera, Switch, then the four moves. */
  private drawMoves(ctx: UiContext, body: Box): void {
    const p = ctx.palette;
    const name = this.choices.pokemonName();
    const doubles = this.store.gameType() === 'doubles';
    const slot = this.choices.slot() ?? 0;
    // The buttons along the prompt's row, from the right.
    let right = body.x + body.w;
    const button = (id: string, text: string, on: boolean, enabled: boolean, accept: () => void): void => {
      const w = Math.min(96, ctx.text.measure(text, { size: 14, bold: true }) + 28);
      right -= w;
      chip(ctx, id, { x: right, y: body.y + 4, w, h: 40 + RAISED_DEPTH }, text, on, enabled, accept);
      right -= 8;
    };
    button('switch', 'Switch', false, !this.choices.trapped(), () => this.sheet.set('switch'));
    if (this.choices.canMega()) button('mega', 'Mega', this.choices.mega(), true, () => this.choices.toggleMega());
    else if (this.choices.teraType()) button('tera', 'Tera', this.choices.tera(), true, () => this.choices.toggleTera());
    if (this.choices.canGoBack()) button('undo', 'Back', false, true, () => this.choices.back());
    const textW = right - body.x - 4;
    label(ctx, `What will ${name} do?`, body.x, body.y + 16, { size: 16, bold: true }, p.ink, { maxWidth: textW });
    const sub = this.choices.tera() && this.choices.teraType() ? `Terastallizing into ${this.choices.teraType()}` : doubles ? `${slot + 1} of 2` : 'Your move';
    label(ctx, sub, body.x, body.y + 37, { size: 12 }, p.muted, { maxWidth: textW });

    const moves = this.choices.moves();
    const gridTop = body.y + PROMPT_H + 6;
    const w = (body.w - 10) / 2;
    moves.slice(0, 4).forEach((move, i) => {
      const box = { x: body.x + (i % 2) * (w + 10), y: gridTop + Math.floor(i / 2) * (MOVE_H + 8), w, h: MOVE_H - 4 };
      this.moveButton(ctx, `move-${i}`, box, move, () => this.choices.chooseMove(i));
    });
  }

  /** A move in its type's colour: its name, type, category icon and PP. A disabled one is grey. */
  private moveButton(ctx: UiContext, id: string, box: Box, move: RequestMove, accept: () => void): void {
    const { renderer } = ctx;
    const info = moveInfo(move.id, this.store.gen());
    const type = info?.type ?? 'Normal';
    const enabled = !move.disabled && (move.pp ?? 1) > 0;
    const fill = enabled ? typeColour(type) : ctx.palette.button;
    const focused = ctx.focus.control({ id, ...box, accept: () => enabled && accept() });
    if (enabled) renderer.rect(box.x, box.y + RAISED_DEPTH, box.w, box.h - RAISED_DEPTH, { fill: withAlpha([0, 0, 0, 1], 0.28), radius: 16 });
    pressed(ctx, id, { ...box, h: box.h - RAISED_DEPTH }, () => {
      const y = enabled ? box.y : box.y + RAISED_DEPTH;
      const h = box.h - RAISED_DEPTH;
      renderer.rect(box.x, y, box.w, h, { fill, stroke: focused ? ctx.palette.focus : undefined, border: focused ? 3 : 0, radius: 16 });
      const ink = enabled ? VIVID.white : ctx.palette.muted;
      label(ctx, move.move, box.x + 12, y + 20, { size: 16, bold: true }, ink, { maxWidth: box.w - 24 });
      const pp = move.maxpp ? `${move.pp ?? move.maxpp}/${move.maxpp}` : '';
      label(ctx, pp, box.x + box.w - 12, y + h - 16, { size: 12, bold: true }, ink, { align: 'right', maxWidth: 60 });
      if (info) moveKind(ctx, type, info.category, box.x + 12, y + h - 16);
    });
  }

  /** "Fake Out → who?": the four places on the field as buttons, laid out as on the field (theirs on top). */
  private drawTargets(ctx: UiContext, body: Box): void {
    const p = ctx.palette;
    const pending = this.choices.pendingMove();
    const move = pending ? this.choices.moves()[pending.move] : undefined;
    chip(ctx, 'target-back', { x: body.x + body.w - 88, y: body.y + 4, w: 88, h: 40 + RAISED_DEPTH }, 'Back', false, true, () => this.choices.back());
    label(ctx, `${move?.move ?? 'Move'} → who?`, body.x, body.y + 16, { size: 16, bold: true }, p.ink, { maxWidth: body.w - 100 });
    label(ctx, 'Tap a Pokémon on the field or here', body.x, body.y + 37, { size: 12 }, p.muted, { maxWidth: body.w - 100 });
    const options = this.choices.targetOptions();
    const w = (body.w - 10) / 2;
    const gridTop = body.y + PROMPT_H + 6;
    options.forEach((option, i) => {
      const box = { x: body.x + (i % 2) * (w + 10), y: gridTop + Math.floor(i / 2) * (MOVE_H + 8), w, h: MOVE_H - 4 };
      const name = option.pokemon?.name ?? 'Empty';
      const style = option.foe ? { ...ctaStyle(16), radius: 16 } : { fill: p.accent, shadow: VIVID.accentShadow, ink: VIVID.white, size: 16, radius: 16 };
      raised(ctx, `pick-${option.target}`, box, option.foe ? name : `${name} (ally)`, style, option.allowed, () => this.choices.chooseTarget(option.target));
    });
  }

  /**
   * While the turn plays or the opponent chooses: the battle's latest message in a box (as the games
   * show it, under the field), what we chose, Undo while it can and Teams.
   */
  private drawWaiting(ctx: UiContext, body: Box): void {
    const p = ctx.palette;
    const waiting = !!this.store.request()?.wait || this.choices.submitted().length > 0;
    const rival = this.store.sides().p2.name || 'your opponent';
    const title = this.store.request() && waiting ? `Waiting for ${rival}…` : this.store.started() ? 'The turn plays' : 'The battle is starting…';
    let right = body.x + body.w;
    right = this.headerChip(ctx, 'teams', 'Teams', right, body.y, () => this.openTeams());
    if (this.store.canUndo()) right = this.headerChip(ctx, 'undo-choice', 'Undo', right, body.y, () => this.store.undo());
    label(ctx, title, body.x, body.y + 16, { size: 16, bold: true }, p.ink, { maxWidth: right - body.x - 8 });
    const plans = this.choices.submitted();
    const plansH = plans.length * 20;
    this.messageBox(ctx, { x: body.x, y: body.y + PROMPT_H - 4, w: body.w, h: body.h - PROMPT_H - 8 - plansH - (plansH ? 6 : 0) });
    let y = body.y + body.h - plansH - 2;
    for (const plan of plans) {
      label(ctx, `${plan.name}: ${plan.action}${plan.detail ? ` (${plan.detail})` : ''}`, body.x + 4, y + 10, { size: 13 }, p.muted, { maxWidth: body.w - 8 });
      y += 20;
    }
  }

  /** A chip on the panel's top row, from the right edge leftwards; returns where the next one ends. */
  private headerChip(ctx: UiContext, id: string, text: string, right: number, top: number, accept: () => void): number {
    const w = Math.min(96, ctx.text.measure(text, { size: 14, bold: true }) + 28);
    // Its face centred on the title's line, clear of the message box under it.
    chip(ctx, id, { x: right - w, y: top, w, h: 32 + RAISED_DEPTH }, text, false, true, accept);
    return right - w - 8;
  }

  /** The battle's latest message, big, in a box: the one before it smaller above when there's room. */
  private messageBox(ctx: UiContext, box: Box): void {
    const p = ctx.palette;
    ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.button, radius: 18 });
    const messages = recentMessages(this.store.log(), 2).filter((entry) => entry.kind !== 'turn');
    const latest = messages[messages.length - 1];
    if (!latest) return;
    const style = { size: 17, bold: true };
    const lineH = 23;
    const lines = Math.max(1, Math.min(3, Math.floor((box.h - 20) / lineH)));
    paragraph(ctx, latest.text, box.x + 16, box.y + 14, box.w - 32, lineH, style, p.ink, lines);
  }

  /** The result, and Leave  /** The result, and Leave (with a rematch to accept when they asked for one). */
  private drawEnd(ctx: UiContext, body: Box): void {
    const p = ctx.palette;
    const me = this.login.userId();
    const winner = this.store.winner();
    const lost = this.store.lost();
    if (this.store.watching()) return this.drawWatchedEnd(ctx, body, winner);
    const title = lost ? 'The battle was lost' : !winner ? 'A tie' : toIdLike(winner) === me ? 'You won!' : 'You lost';
    label(ctx, title, body.x + body.w / 2, body.y + 26, { size: 26, bold: true }, p.ink, { align: 'center', maxWidth: body.w });
    if (lost) paragraph(ctx, lost, body.x, body.y + 52, body.w, 18, { size: 13 }, p.muted, 3);
    raised(ctx, 'leave', { x: body.x, y: body.y + body.h - 74, w: body.w, h: 60 }, 'Back to the lobby', ctaStyle(20), true, () => this.leave());
  }

  // ---------------------------------------------------------------- watching

  /**
   * A battle watched: whether it's live or a replay (paused), the last few messages, and for a replay
   * the playback's controls: from the start, play or pause, the speed, and the next turn at once.
   */
  private drawWatching(ctx: UiContext, body: Box): void {
    const p = ctx.palette;
    const replay = this.store.replay();
    const paused = this.store.paused();
    const title = replay ? (paused ? 'Replay · paused' : 'Replay') : 'Live';
    if (!replay) ctx.renderer.circle(body.x + 6, body.y + 16, 5, VIVID.liveRed);
    const right = this.headerChip(ctx, 'teams', 'Teams', body.x + body.w, body.y, () => this.openTeams());
    label(ctx, title, body.x + (replay ? 0 : 18), body.y + 16, { size: 16, bold: true }, p.ink, { maxWidth: right - body.x - 26 });

    const controlsH = replay ? 56 + RAISED_DEPTH : 0;
    this.messageBox(ctx, { x: body.x, y: body.y + PROMPT_H - 4, w: body.w, h: body.h - PROMPT_H - (controlsH ? controlsH + 14 : 4) });
    if (!replay) return;

    const gap = 8;
    const w = (body.w - gap * 3) / 4;
    const top = body.y + body.h - controlsH - 4;
    const button = (i: number, id: string, text: string, on: boolean, accept: () => void): void =>
      chip(ctx, id, { x: body.x + i * (w + gap), y: top, w, h: controlsH }, text, on, true, accept);
    button(0, 'replay-restart', 'Restart', false, () => this.restartReplay());
    button(1, 'replay-pause', paused ? 'Play' : 'Pause', paused, () => this.store.togglePause());
    const speed = this.store.speed();
    button(2, 'replay-speed', `Speed ×${speed}`, speed > 1, () => this.store.setSpeed(speed >= 4 ? 1 : speed * 2));
    button(3, 'replay-next', 'Next turn', false, () => this.store.nextTurn());
  }

  /** The end of a battle watched: who won, and back to the Live tab (or the replay again). */
  private drawWatchedEnd(ctx: UiContext, body: Box, winner: string | null): void {
    const p = ctx.palette;
    label(ctx, winner ? `${winner} won!` : 'A tie', body.x + body.w / 2, body.y + 30, { size: 24, bold: true }, p.ink, { align: 'center', maxWidth: body.w });
    const turn = this.store.turn();
    label(ctx, `After ${turn} ${turn === 1 ? 'turn' : 'turns'}`, body.x + body.w / 2, body.y + 60, { size: 14 }, p.muted, { align: 'center', maxWidth: body.w });
    const foot = { y: body.y + body.h - 74, h: 60 };
    if (this.store.replay()) {
      const w = (body.w - 10) / 2;
      raised(ctx, 'watch-again', { x: body.x, y: foot.y, w, h: foot.h }, 'Watch again', plainStyle(ctx, 18), true, () => this.restartReplay());
      raised(ctx, 'leave', { x: body.x + w + 10, y: foot.y, w, h: foot.h }, 'Back to Live', ctaStyle(18), true, () => this.leave());
    } else {
      raised(ctx, 'leave', { x: body.x, y: foot.y, w: body.w, h: foot.h }, 'Back to Live', ctaStyle(20), true, () => this.leave());
    }
  }

  /** Team preview watched: both players' six, by name, while they pick. */
  private drawWatchedPreview(ctx: UiContext, field: Box): void {
    const p = ctx.palette;
    const { p1, p2 } = this.store.sides();
    const cardW = (STAGE.w - MARGIN * 2 - 2 * 10) / 3;
    const cardH = Math.min(cardW, (field.h - 2 * 34 - 4 * 10) / 4);
    let y = field.y + 10;
    for (const side of [p2, p1]) {
      label(ctx, `${(side.name || 'Player').toUpperCase()}'S TEAM`, MARGIN + 2, y + 8, { size: 12, bold: true }, p.muted, { maxWidth: STAGE.w - MARGIN * 2 });
      y += 24;
      side.preview.slice(0, 6).forEach((species, i) => {
        const box = { x: MARGIN + (i % 3) * (cardW + 10), y: y + Math.floor(i / 3) * (cardH + 10), w: cardW, h: cardH };
        card(ctx, box, 16);
        const size = Math.min(box.w, box.h) - 8;
        this.drawSpecies(ctx, species, { x: box.x + (box.w - size) / 2, y: box.y + 4, w: size, h: size });
      });
      y += 2 * (cardH + 10) + 10;
    }
  }

  // ---------------------------------------------------------------- team preview

  /** Their six over ours: a tap on ours adds it to the order (the first lead) or takes it out; Done sends it. */
  private drawTeamPreview(ctx: UiContext, field: Box, panelTop: number): void {
    const p = ctx.palette;
    const { p2 } = this.store.sides();
    const pending = this.previewRequest();
    const request = pending ?? this.answered();
    const bring = request ? Math.min(request.maxChosenTeamSize ?? request.side.pokemon.length, request.side.pokemon.length) : 0;
    const leads = this.store.gameType() === 'doubles' ? 2 : 1;

    // Theirs: six small cards.
    let y = field.y + 10;
    label(ctx, `${(p2.name || 'Opponent').toUpperCase()}'S TEAM`, MARGIN + 2, y + 6, { size: 12, bold: true }, p.muted, { maxWidth: STAGE.w - MARGIN * 2 });
    y += 18;
    const theirW = (STAGE.w - MARGIN * 2 - 5 * 6) / 6;
    p2.preview.slice(0, 6).forEach((species, i) => {
      const box = { x: MARGIN + i * (theirW + 6), y, w: theirW, h: theirW };
      ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.panel, radius: 12 });
      this.drawSpecies(ctx, species, box);
    });
    y += theirW + 18;

    // Ours: a 3x2 grid to pick from.
    const own = request?.side.pokemon ?? [];
    label(ctx, pending ? `PICK ${bring} · THE FIRST ${leads} LEAD` : 'YOUR TEAM', MARGIN + 2, y + 6, { size: 12, bold: true }, p.muted, { maxWidth: STAGE.w - MARGIN * 2 });
    y += 18;
    const order = this.order();
    const w = (STAGE.w - MARGIN * 2 - 2 * 10) / 3;
    const h = Math.min(132, (panelTop - y - 100) / 2);
    own.slice(0, 6).forEach((pokemon, i) => {
      const box = { x: MARGIN + (i % 3) * (w + 10), y: y + Math.floor(i / 3) * (h + 10), w, h };
      const place = order.indexOf(i);
      const id = `pick-${i}`;
      const focused = !!pending && ctx.focus.control({ id, ...box, accept: () => this.togglePick(i) });
      pressed(ctx, id, box, () => {
        card(ctx, box, 18);
        if (place >= 0) ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: p.select, stroke: p.accent, border: 3, radius: 18 });
        if (focused) ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: [0, 0, 0, 0], stroke: p.focus, border: 3, radius: 18 });
        const species = pokemon.details.split(',')[0];
        this.drawSpecies(ctx, species, { x: box.x + (box.w - 84) / 2, y: box.y + 4, w: 84, h: 84 });
        label(ctx, species, box.x + box.w / 2, box.y + box.h - 18, { size: 13, bold: true }, p.ink, { align: 'center', maxWidth: box.w - 12 });
        if (place >= 0) {
          ctx.renderer.circle(box.x + 18, box.y + 18, 13, place < leads ? VIVID.ctaFrom : p.accent);
          label(ctx, String(place + 1), box.x + 18, box.y + 18, { size: 14, bold: true }, VIVID.white, { align: 'center' }); // fits: one digit
        }
      });
    });

    // The line-up so far: the leads, then the ones in the back.
    if (request && bring > 0) {
      const rowY = y + 2 * (h + 10) + 14;
      label(ctx, 'YOUR LINE-UP', MARGIN + 2, rowY + 6, { size: 12, bold: true }, p.muted, { maxWidth: STAGE.w - MARGIN * 2 });
      const gap = 8;
      const slotW = (STAGE.w - MARGIN * 2 - gap * (bring - 1)) / bring;
      const slotY = rowY + 20;
      for (let i = 0; i < bring; i++) {
        const box = { x: MARGIN + i * (slotW + gap), y: slotY, w: slotW, h: 84 };
        const lead = i < leads;
        ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: order[i] !== undefined ? p.panel : withAlpha(p.panel, 0.5), stroke: lead ? VIVID.ctaFrom : p.outline, border: 2, radius: 14 });
        const member = order[i] !== undefined ? own[order[i]] : undefined;
        if (member) this.drawSpecies(ctx, member.details.split(',')[0], { x: box.x + (box.w - 60) / 2, y: box.y + 2, w: 60, h: 60 });
        label(ctx, lead ? 'Lead' : 'Back', box.x + box.w / 2, box.y + box.h - 12, { size: 11, bold: true }, lead ? VIVID.ctaFrom : p.muted, { align: 'center' }); // fits: a short word
      }
    }

    // The foot: Done, or the wait once sent.
    const foot = { x: MARGIN, y: STAGE.h - STAGE.insetBottom - 84, w: STAGE.w - MARGIN * 2, h: 64 };
    if (pending) {
      const ready = order.length === bring || (!pending.maxChosenTeamSize && order.length >= Math.min(leads, bring));
      const text = ready ? 'Done' : `Pick ${bring - order.length} more`;
      raised(ctx, 'preview-done', foot, text, ctaStyle(20), ready, () => this.sendOrder());
    } else {
      const rival = p2.name || 'your opponent';
      if (this.store.canUndo()) {
        raised(ctx, 'preview-undo', foot, `Waiting for ${rival}… (undo)`, plainStyle(ctx, 16), true, () => this.store.undo());
      } else {
        label(ctx, `Waiting for ${rival}…`, STAGE.w / 2, foot.y + foot.h / 2, { size: 16, bold: true }, p.muted, { align: 'center', maxWidth: foot.w });
      }
    }
  }

  private drawSpecies(ctx: UiContext, species: string, box: Box): void {
    const texture = ctx.images.sprite(spriteId(species), false, ImagePriority.Screen, this.store.spriteSet() as SpriteSet);
    if (texture) ctx.renderer.rect(box.x, box.y, box.w, box.h, { fill: [1, 1, 1, 1], texture, uv: texture.uv ?? [0, 0, 1, 1] });
  }

  private togglePick(index: number): void {
    const order = this.order();
    if (order.includes(index)) this.order.set(order.filter((i) => i !== index));
    else if (order.length < this.toBring()) this.order.set([...order, index]);
  }

  private sendOrder(): void {
    const order = this.order();
    const request = this.previewRequest();
    if (!request || order.length === 0) return;
    this.answered.set(request);
    this.store.choose(`team ${order.map((i) => i + 1).join('')}`);
  }

  // ---------------------------------------------------------------- sheets

  private drawSheet(ctx: UiContext, dt: number): void {
    if (this.sheet() === 'info') {
      const card = this.infoCard();
      if (card) {
        drawPokemonSheet(ctx, card, this.store.spriteSet() as SpriteSet, () => this.back(), () => this.sheet.set(null));
        return;
      }
    }
    const spec = this.sheetSpec();
    if (spec) this.sheetView.draw(ctx, spec, dt);
  }

  private sheetSpec(): SheetSpec | null {
    const base = { selectedId: '', filters: [], filter: 0, setFilter: () => undefined };
    if (this.switching() && this.choices.slot() !== null) {
      const forced = this.choices.forceSwitch();
      const request = this.store.request();
      // The ones that can come in first.
      const options = [...this.choices.switchOptions()].sort((a, b) => Number(b.allowed) - Number(a.allowed));
      const rows: SheetRow[] = options.map((option) => {
        const pokemon = request?.side.pokemon[option.index - 1];
        const hp = pokemon ? parseCondition(pokemon.condition, 100) : null;
        const status = hp?.status ? ` · ${STATUS[hp.status]?.text ?? hp.status.toUpperCase()}` : '';
        return {
          id: String(option.index),
          name: option.name,
          sprite: spriteId(option.species),
          detail: option.allowed ? `HP ${hp?.hp ?? 0}/${hp?.maxHp ?? 0}${status}` : option.blocked,
        };
      });
      return {
        ...base,
        subtitle: forced ? `${this.choices.pokemonName()} can't go on` : `Instead of ${this.choices.pokemonName()}`,
        title: 'Switch to…',
        rows,
        pick: (id) => {
          const option = this.choices.switchOptions()[Number(id) - 1];
          if (!option?.allowed) return;
          this.sheet.set(null);
          this.choices.chooseSwitch(option.index);
        },
        close: () => (forced ? this.choices.canGoBack() && this.choices.back() : this.sheet.set(null)),
      };
    }
    if (this.sheet() === 'team') {
      const sides = this.store.sides();
      const side = this.teamSide();
      const watching = this.store.watching();
      const names: Record<SideId, string> = { p1: watching ? sides.p1.name || 'Player 1' : 'Your team', p2: sides.p2.name || 'Opponent' };
      const rows: SheetRow[] = this.inspection.teams()[side].map(({ member }, i) => {
        const seen = member.seen;
        const status = seen?.status ? STATUS[seen.status]?.text ?? seen.status.toUpperCase() : '';
        const hp = !seen ? 'Not sent out yet' : seen.fainted ? 'Fainted' : `HP ${Math.max(1, Math.round((seen.hp / (seen.maxHp || 1)) * 100))}%`;
        return {
          id: String(i),
          name: seen?.name ?? member.species,
          sprite: seen?.sprite ?? spriteId(member.species),
          detail: [hp, status, member.active ? 'On the field' : ''].filter(Boolean).join(' · '),
        };
      });
      return {
        ...base,
        filters: [names.p1, names.p2],
        filter: side === 'p1' ? 0 : 1,
        setFilter: (index) => {
          this.teamSide.set(index === 0 ? 'p1' : 'p2');
          this.sheetView.reset();
        },
        subtitle: 'Tap one to see it',
        title: 'Teams',
        rows,
        pick: (id) => {
          this.inspected.set({ side, index: Number(id), fromTeam: true });
          this.sheet.set('info');
        },
        close: () => this.sheet.set(null),
      };
    }
    if (this.sheet() === 'menu') {
      const timer = this.store.battleTimer();
      const rows: SheetRow[] = [];
      if (this.store.canToggleTimer()) rows.push({ id: 'timer', name: timer ? 'Turn the timer off' : 'Turn the timer on', detail: 'Each player gets a few minutes in all' });
      rows.push({ id: 'forfeit', name: 'Forfeit', detail: 'It counts as a loss', danger: true });
      return {
        ...base,
        subtitle: `vs ${this.store.sides().p2.name}`,
        title: 'Battle',
        rows,
        pick: (id) => {
          if (id === 'timer') {
            this.store.toggleTimer();
            this.sheet.set(null);
          } else this.sheet.set('forfeit');
        },
        close: () => this.sheet.set(null),
      };
    }
    if (this.sheet() === 'forfeit') {
      return {
        ...base,
        subtitle: `vs ${this.store.sides().p2.name}`,
        title: 'Forfeit this battle?',
        rows: [
          { id: 'yes', name: 'Forfeit', detail: 'It counts as a loss', danger: true },
          { id: 'no', name: 'Keep playing' },
        ],
        pick: (id) => {
          if (id === 'yes') this.store.forfeit();
          this.sheet.set(null);
        },
        close: () => this.sheet.set(null),
      };
    }
    return null;
  }
}

/** The log's latest message (not its smaller detail lines, nor the chat). */
/** The log's last `count` messages, oldest first. */
function recentMessages(log: readonly BattleLogEntry[], count: number): BattleLogEntry[] {
  return log.filter((entry) => entry.kind === 'message' || entry.kind === 'result' || entry.kind === 'turn').slice(-count);
}

function toIdLike(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}
