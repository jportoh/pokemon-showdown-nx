import { Service, computed, inject } from '@angular/core';
import { ShowdownChallenges } from '@features/connection/showdown-challenges';
import { ShowdownConnection } from '@features/connection/showdown-connection';
import { ShowdownLogin } from '@features/connection/showdown-login';
import { PixelIconName } from '@core/gl/ui/pixel-icons';
import { Texture } from '../gl-renderer';
import { STAGE_W } from '../gl-stage';
import { iconTexture } from '../gl-textures';
import { STATUS_DOTS, drawKeyButton } from './menu-kit';
import { UiContext, focusRing, label, pill, pressed } from './retro-kit';

/** The bar over every page, 76px high. */
export const PAGE_BAR_H = 76;

type StatusKey = 'offline' | 'connecting' | 'reconnecting' | 'noNetwork' | 'unreachable' | 'showdownDown' | 'serverBusy' | 'loggingIn' | 'online' | 'noName';

/** The connection as the bars say it: its words and dot. */
const STATUS: Record<StatusKey, { text: string; dot: keyof typeof STATUS_DOTS }> = {
  offline: { text: 'Offline', dot: 'offline' },
  connecting: { text: 'Connecting…', dot: 'pending' },
  reconnecting: { text: 'Reconnecting…', dot: 'pending' },
  noNetwork: { text: 'No internet', dot: 'error' },
  unreachable: { text: "Can't reach Showdown", dot: 'error' },
  showdownDown: { text: 'Showdown not answering', dot: 'error' },
  serverBusy: { text: 'Battle server busy', dot: 'error' },
  loggingIn: { text: 'Logging in…', dot: 'pending' },
  online: { text: 'Online', dot: 'online' },
  noName: { text: 'Online', dot: 'error' },
};

/** What a canvas page shows in its bar. */
export interface PageBarInfo {
  title: string;
  icon: PixelIconName;
  /** B's way back (the bar's Back button does the same). */
  back: () => void;
  /**
   * Where the page is ("Rain Doubles", "Garchomp"), after the title; the last one stands out. Given
   * (even empty), the bar has no Back button: the page's legend says what B does.
   */
  crumbs?: readonly string[];
  /** Drawn on the right instead of the trainer's status, ending at `right`; returns where it starts. */
  trailing?: (ctx: UiContext, right: number, cy: number) => number;
}

/**
 * The bar of the pages drawn on the stage: the page's icon and title,
 * a Back button (for clicks: B is the controller's), a challenge's notice (but on the Battle page,
 * which shows the challenge itself) and the trainer's status. The home menu's bar draws the status too.
 */
@Service()
export class PageBar {
  private readonly login = inject(ShowdownLogin);
  private readonly connection = inject(ShowdownConnection);
  private readonly challenges = inject(ShowdownChallenges);

  /** The menu icons as textures, made once for the app's one renderer. */
  private readonly icons = new Map<PixelIconName, Texture>();

  private readonly statusKey = computed((): StatusKey => {
    const login = this.login.state();
    const status = this.connection.state().status;
    // Connected to log in, without a name yet: still offline as far as the player is concerned.
    if (!login.mode || status === 'offline' || (login.status === 'ready' && !login.loggingIn)) return 'offline';
    const { trouble } = this.connection.state();
    if (status !== 'connected' && trouble) return trouble === 'no-network' ? 'noNetwork' : trouble === 'showdown-down' ? 'showdownDown' : trouble === 'server-only' ? 'serverBusy' : 'unreachable';
    if (status !== 'connected') return status === 'connecting' ? 'connecting' : 'reconnecting';
    if (login.reclaiming) return 'reconnecting';
    if (login.status === 'named') return 'online';
    if (login.status === 'unavailable') return 'noName';
    if (login.loggingIn) return 'loggingIn';
    return 'connecting';
  });

  /** "ffenrix wants to battle! (+1) Answer in Battle.", while someone challenges us. */
  readonly challengeNotice = computed(() => {
    const incoming = this.challenges.incoming();
    if (incoming.length === 0) return null;
    const more = incoming.length > 1 ? ` (+${incoming.length - 1})` : '';
    return `${incoming[0].from} wants to battle!${more} Answer in Battle.`;
  });

  draw(ctx: UiContext, page: PageBarInfo): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    renderer.rect(0, 0, STAGE_W, PAGE_BAR_H, { fill: p.bar });
    let icon = this.icons.get(page.icon);
    if (!icon) {
      icon = iconTexture(renderer, page.icon, false);
      this.icons.set(page.icon, icon);
    }
    // The icons are 24x24 pixel art, drawn at 2x (48px).
    renderer.image(icon, 24, 14, 2);
    const titleW = label(ctx, page.title, 88, 38, { size: 36, bold: true }, p.ink, { maxWidth: 260 });

    // With crumbs the legend at the bottom already says what B does, so there's no Back button.
    const crumbs = page.crumbs ?? null;
    if (!crumbs) {
      const back = { x: 360, y: 20, w: 112, h: 36 };
      const focused = ctx.focus.control({ id: 'bar-back', ...back, accept: page.back, skip: true });
      pressed(ctx, 'bar-back', back, () => {
        renderer.rect(back.x, back.y, back.w, back.h, { fill: focused ? p.select : p.button, stroke: p.outline, radius: 6, border: 2 });
        const width = pill(ctx, 'B', back.x + 8, back.y + back.h / 2);
        label(ctx, 'Back', back.x + 8 + width + (back.w - 16 - width) / 2, back.y + back.h / 2, { size: 18, bold: true }, p.ink, { align: 'center' });
        if (focused) focusRing(ctx, back);
      });
    }

    const right = page.trailing ? page.trailing(ctx, 1256, 38) : this.drawStatus(ctx, 1256, 38);
    const notice = page.icon === 'battle' ? null : this.challengeNotice();
    if (notice) {
      const left = crumbs ? 360 : 496;
      renderer.rect(left, 20, 380, 36, { fill: p.accent, radius: 6 });
      label(ctx, notice, left + 12, 38, { size: 16, bold: true }, [1, 1, 1, 1], { maxWidth: 356 });
    } else if (crumbs) {
      this.drawCrumbs(ctx, crumbs, 88 + titleW + 16, right - 24);
    }
  }

  /**
   * The header of a page in the menu's style (no bar, the lit side under it): its icon and title top
   * left, our name and connection and a round Back button (B) top right, a challenge's notice between.
   */
  drawHeader(
    ctx: UiContext,
    page: {
      title: string;
      icon: PixelIconName;
      /** The round Back (B) top right; none when the page's legend has B. */
      back?: () => void;
      /** Where the page is after the title ("▸ Sun Offense ▸ Garchomp"). */
      crumbs?: readonly string[];
      /** What the page shows top right instead of our name and connection; returns where it starts. */
      trailing?: (ctx: UiContext, right: number, cy: number) => number;
    },
  ): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    let icon = this.icons.get(page.icon);
    if (!icon) {
      icon = iconTexture(renderer, page.icon, false);
      this.icons.set(page.icon, icon);
    }
    renderer.image(icon, 40, 24, 2);
    const titleW = label(ctx, page.title, 100, 48, { size: 34, bold: true }, p.ink, { maxWidth: 360 });
    let right = 1232;
    if (page.back) {
      const back = { x: right - 128, y: 26, w: 128, h: 44 };
      drawKeyButton(ctx, 'bar-back', back, 'B', 'Back', page.back);
      right = back.x - 20;
    }
    const statusLeft = page.trailing ? page.trailing(ctx, right, 48) : this.drawStatus(ctx, right, 48);
    if (page.crumbs?.length) {
      this.drawCrumbs(ctx, page.crumbs, 100 + titleW + 16, statusLeft - 24, 48);
      return;
    }
    const notice = this.challengeNotice();
    if (notice) {
      const w = Math.min(420, statusLeft - 24 - 480);
      if (w > 120) {
        renderer.rect(480, 30, w, 36, { fill: p.accent, radius: 18 });
        label(ctx, notice, 496, 48, { size: 16, bold: true }, [1, 1, 1, 1], { maxWidth: w - 32 });
      }
    }
  }

  /** The crumbs from `left` (after the title), "▶" before each, cut to end before `right`. */
  private drawCrumbs(ctx: UiContext, crumbs: readonly string[], left: number, right: number, cy = 38): void {
    const p = ctx.palette;
    let x = left;
    crumbs.forEach((crumb, i) => {
      const last = i === crumbs.length - 1;
      x += label(ctx, '▶', x, cy, { size: 14 }, p.outline) + 12;
      const room = right - x;
      if (room < 40) return;
      x += label(ctx, crumb, x, cy, { size: last ? 22 : 20, bold: last }, last ? p.ink : p.muted, { maxWidth: Math.min(room, last ? 300 : 220) }) + 12;
    });
  }

  /** The trainer's line (our name, the dot, the connection), ending at `right`; returns where it starts. */
  drawStatus(ctx: UiContext, right: number, cy: number): number {
    const key = this.statusKey();
    const state = STATUS[key];
    const textWidth = label(ctx, state.text, right, cy, { size: 20 }, ctx.palette.ink, { align: 'right' }); // fits: one of STATUS' short texts
    const dotX = right - textWidth - 18;
    ctx.renderer.rect(dotX, cy - 6, 12, 12, { fill: STATUS_DOTS[state.dot], radius: 6 });
    if (key !== 'online' && key !== 'noName') return dotX;
    const name = key === 'online' ? this.login.state().name : 'No name';
    return dotX - 8 - label(ctx, name, dotX - 8, cy, { size: 20, bold: true }, ctx.palette.ink, { align: 'right', maxWidth: 360 });
  }
}
