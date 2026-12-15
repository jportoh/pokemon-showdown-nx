import { Component, DestroyRef, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CanvasFocus, focusInput } from '@core/gl/canvas-ui';
import { Rgba } from '@core/gl/gl-renderer';
import { GlStage, StageFrame } from '@core/gl/gl-stage';
import { STAGE } from '@core/gl/stage-size';
import { GlTheme } from '@core/gl/ui/gl-theme';
import { UiContext, label, paragraph, pressed } from '@core/gl/ui/retro-kit';
import { BattleSession } from '@features/battle/state/battle-session';
import { BattleRooms } from '@features/connection/battle-rooms';
import { ShowdownLogin } from '@features/connection/showdown-login';
import { toId } from '@shared/utils/to-id';
import { PickerSheet } from '../ui/picker-sheet';
import { backHeader } from '../ui/screen-header';
import { tap } from '../ui/touch';

const WHITE: Rgba = [1, 1, 1, 1];

/**
 * Stands in for the portrait battle screen until it's built: a battle found from the lobby (or a
 * challenge accepted) opens here, with who's playing, the format and the turn, read from the room.
 * It can be forfeited (asking first) and, once over, left. The back arrow goes to the lobby and
 * keeps the battle open (Back to battle there brings it back).
 */
@Component({
  selector: 'app-mobile-battle-stub-scene',
  template: '',
})
export class MobileBattleStubScene {
  private readonly router = inject(Router);
  private readonly stage = inject(GlStage);
  private readonly theme = inject(GlTheme);
  private readonly session = inject(BattleSession);
  private readonly rooms = inject(BattleRooms);
  private readonly login = inject(ShowdownLogin);

  private readonly focus = new CanvasFocus();
  private readonly sheet = new PickerSheet();
  private readonly asking = signal(false);

  private static roomId: string | null = null;
  private static info = { format: '', players: ['', ''], turn: 0, winner: null as string | null, tie: false };

  constructor() {
    const start = this.session.takeStartRequest();
    if (start?.kind === 'live') {
      MobileBattleStubScene.roomId = start.roomId;
      MobileBattleStubScene.info = { format: '', players: ['', ''], turn: 0, winner: null, tie: false };
      this.session.setActive(true);
      this.rooms.attach(start.roomId, (frame) => this.read(frame));
    }
    if (!MobileBattleStubScene.roomId) void this.router.navigateByUrl('/play');
    const hide = this.stage.show({
      draw: (frame) => this.draw(frame),
      input: (action) => (action === 'back' ? (this.back(), true) : (focusInput(this.focus, action) ?? false)),
      click: (x, y) => tap(this.focus, x, y),
      hover: (x, y) => this.focus.hover(x, y),
      drag: (_dx, dy, ended) => this.sheet.drag(dy, ended),
    });
    inject(DestroyRef).onDestroy(() => hide());
  }

  /** The room's lines this screen cares about: the format, the players, the turn and the end. */
  private read(frame: string): void {
    const info = MobileBattleStubScene.info;
    for (const line of frame.split('\n')) {
      const parts = line.split('|');
      if (parts[1] === 'tier') info.format = parts[2] ?? '';
      else if (parts[1] === 'player' && (parts[2] === 'p1' || parts[2] === 'p2') && parts[3]) info.players[parts[2] === 'p1' ? 0 : 1] = parts[3];
      else if (parts[1] === 'turn') info.turn = Number(parts[2]) || info.turn;
      else if (parts[1] === 'win') info.winner = parts[2] ?? '';
      else if (parts[1] === 'tie') info.tie = true;
    }
  }

  private get over(): boolean {
    const info = MobileBattleStubScene.info;
    return info.winner !== null || info.tie;
  }

  private back(): void {
    if (this.asking()) this.asking.set(false);
    else void this.router.navigateByUrl('/play');
  }

  private forfeit(): void {
    const room = MobileBattleStubScene.roomId;
    if (room) this.rooms.send(room, '/forfeit');
    this.asking.set(false);
  }

  private leave(): void {
    const room = MobileBattleStubScene.roomId;
    if (room) this.rooms.leave(room);
    MobileBattleStubScene.roomId = null;
    this.session.setActive(false);
    void this.router.navigateByUrl('/play');
  }

  private draw(frame: StageFrame): void {
    const p = this.theme.palette();
    const ctx: UiContext = { ...frame, focus: this.focus, palette: p };
    const { renderer } = frame;
    renderer.beginPlain(p.bg);
    this.focus.begin();
    const info = MobileBattleStubScene.info;
    const me = toId(this.login.state().name ?? '');
    const rival = info.players.find((name) => name && toId(name) !== me) ?? 'your opponent';
    const top = backHeader(ctx, `vs ${rival}`, info.format || 'Battle', () => this.back());

    const card = { x: 14, y: top + 20, w: STAGE.w - 28, h: 220 };
    renderer.rect(card.x, card.y, card.w, card.h, { fill: p.panel, stroke: p.outline, border: 2, radius: 12 });
    const state = this.over ? (info.tie ? 'A tie' : toId(info.winner ?? '') === me ? 'You won!' : `${info.winner} won`) : info.turn > 0 ? `Turn ${info.turn}` : 'Team preview';
    label(ctx, state, STAGE.w / 2, card.y + 46, { size: 26, bold: true }, p.ink, { align: 'center', maxWidth: card.w - 28 });
    paragraph(
      ctx,
      'The portrait battle screen is next. Until then the battle runs here without moves: the timer will end it, or forfeit now.',
      card.x + 18,
      card.y + 86,
      card.w - 36,
      20,
      { size: 14 },
      p.muted,
      5,
    );

    const action = { x: 14, y: card.y + card.h + 20, w: STAGE.w - 28, h: 60 };
    const text = this.over ? 'Leave the battle' : 'Forfeit';
    const accept = () => (this.over ? this.leave() : this.asking.set(true));
    const focused = this.focus.control({ id: 'action', ...action, accept });
    pressed(ctx, 'action', action, () => {
      const fill = this.over ? p.accent : p.danger;
      renderer.rect(action.x, action.y, action.w, action.h, { fill, stroke: focused ? p.focus : fill, border: focused ? 3 : 2, radius: 12 });
      label(ctx, text, action.x + action.w / 2, action.y + action.h / 2, { size: 20, bold: true }, WHITE, { align: 'center' }); // fits: fixed, short
    });

    if (this.asking()) {
      this.sheet.draw(
        ctx,
        {
          subtitle: `vs ${rival}`,
          title: 'Forfeit this battle?',
          rows: [
            { id: 'yes', name: 'Forfeit', detail: 'It counts as a loss', danger: true },
            { id: 'no', name: 'Keep playing' },
          ],
          selectedId: '',
          filters: [],
          filter: 0,
          setFilter: () => undefined,
          pick: (id) => (id === 'yes' ? this.forfeit() : this.asking.set(false)),
          close: () => this.asking.set(false),
        },
        frame.dt,
      );
    }
    this.focus.end();
    renderer.end();
  }
}
