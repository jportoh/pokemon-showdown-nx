import { Texture } from '@core/gl/gl-renderer';
import { maskTexture } from '@core/gl/gl-textures';
import { STAGE } from '@core/gl/stage-size';
import { UiContext, label, pressed } from '@core/gl/ui/retro-kit';
import { VIVID } from './phone-theme';

/** The phone's top-level screens, one per tab, as their routes. '' is Home. */
export type MobileTab = '' | 'play' | 'teams' | 'live' | 'more';

interface TabSpec {
  tab: MobileTab;
  name: string;
  icon: readonly string[];
}

/** 12x12 line icons, drawn twice their size and tinted. */
const TABS: readonly TabSpec[] = [
  {
    tab: '',
    name: 'Home',
    icon: [
      '.....xx.....',
      '....xxxx....',
      '...xx..xx...',
      '..xx....xx..',
      '.xx......xx.',
      'xxx......xxx',
      '.x........x.',
      '.x..xxxx..x.',
      '.x..x..x..x.',
      '.x..x..x..x.',
      '.x..x..x..x.',
      '.xxxx..xxxx.',
    ],
  },
  {
    tab: 'play',
    name: 'Battle',
    icon: [
      'x..........x',
      'xx........xx',
      '.xx......xx.',
      '..xx....xx..',
      '...xx..xx...',
      '....xxxx....',
      '....xxxx....',
      '...xx..xx...',
      '.xxx....xxx.',
      '..x......x..',
      '.x.x....x.x.',
      'x..........x',
    ],
  },
  {
    tab: 'teams',
    name: 'Teams',
    icon: [
      'xxxxxxxxxxxx',
      'x...x......x',
      'x...x......x',
      'xxxxxxxxxxxx',
      'x...x......x',
      'x...x......x',
      'x...x......x',
      'x...x......x',
      'x...x......x',
      'x...x......x',
      'x...x......x',
      'xxxxxxxxxxxx',
    ],
  },
  {
    tab: 'live',
    name: 'Live',
    icon: [
      '............',
      'xxxxxxxxxxxx',
      'x..........x',
      'x...x......x',
      'x...xx.....x',
      'x...xxx....x',
      'x...xxxx...x',
      'x...xxx....x',
      'x...xx.....x',
      'x...x......x',
      'x..........x',
      'xxxxxxxxxxxx',
    ],
  },
  {
    tab: 'more',
    name: 'More',
    icon: [
      '............',
      '............',
      '............',
      '............',
      '............',
      'xx...xx...xx',
      'xx...xx...xx',
      '............',
      '............',
      '............',
      '............',
      '............',
    ],
  },
];

/** The bar's own height, over the phone's gesture bar (STAGE.insetBottom). */
const BAR_H = 64;
const ICON = 24;

/** How tall the tab bar is on this phone: what a screen above it leaves free at the bottom. */
export function tabBarHeight(): number {
  return BAR_H + STAGE.insetBottom;
}

/** The tab names, for a screen's title. */
export function tabName(tab: MobileTab): string {
  return TABS.find((spec) => spec.tab === tab)?.name ?? '';
}

/**
 * The bar of the phone's five top-level screens, along the bottom: only those screens show it (one
 * opened from them, a battle or a team being edited, has a back arrow instead). White on a soft
 * shadow; the current one in the accent colour on a lilac pill; a tap on another goes there.
 */
export class TabBar {
  private icons: Texture[] | null = null;

  draw(ctx: UiContext, active: MobileTab, go: (tab: MobileTab) => void): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    this.icons ??= TABS.map((spec) => maskTexture(renderer, spec.icon));
    const top = STAGE.h - tabBarHeight();
    renderer.rect(0, top - 6, STAGE.w, tabBarHeight() + 6, { fill: VIVID.cardShadow, softness: 14 });
    renderer.rect(0, top, STAGE.w, tabBarHeight(), { fill: p.panel });
    const width = STAGE.w / TABS.length;
    TABS.forEach((spec, i) => {
      const box = { x: i * width, y: top, w: width, h: BAR_H };
      const on = spec.tab === active;
      const focused = ctx.focus.control({ id: `tab-${spec.name}`, ...box, accept: () => !on && go(spec.tab) });
      const color = on ? p.accent : p.muted;
      pressed(ctx, `tab-${spec.name}`, box, () => {
        const pill = { x: box.x + box.w / 2 - 28, y: box.y + 8, w: 56, h: 30 };
        if (on || focused) renderer.rect(pill.x, pill.y, pill.w, pill.h, { fill: p.select, stroke: focused ? p.focus : undefined, border: focused ? 2 : 0, radius: 15 });
        const icon = this.icons![i];
        renderer.rect(box.x + (box.w - ICON) / 2, pill.y + (pill.h - ICON) / 2, ICON, ICON, { fill: color, texture: icon });
        label(ctx, spec.name, box.x + box.w / 2, box.y + 50, { size: 11, bold: on }, color, { align: 'center' }); // fits: five short names in a fifth of 390
      });
    });
  }

  /** The bar's icon textures, made on the stage's renderer: deleted with the screen. */
  dispose(ctx: Pick<UiContext, 'renderer'>): void {
    this.icons?.forEach((icon) => ctx.renderer.deleteTexture(icon));
    this.icons = null;
  }
}
