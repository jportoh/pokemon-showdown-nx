import { Component, DestroyRef, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { CanvasFocus, focusInput } from '@core/gl/canvas-ui';
import { GlStage, StageFrame } from '@core/gl/gl-stage';
import { STAGE } from '@core/gl/stage-size';
import { GlTheme } from '@core/gl/ui/gl-theme';
import { UiContext, label } from '@core/gl/ui/retro-kit';
import { MobileTab, TabBar, tabBarHeight, tabName } from '../ui/tab-bar';
import { tap } from '../ui/touch';

/** A tab whose screen isn't built yet: its title, a line saying so, and the tab bar to move on. */
@Component({
  selector: 'app-placeholder-scene',
  template: '',
})
export class PlaceholderScene {
  private readonly router = inject(Router);
  private readonly stage = inject(GlStage);
  private readonly theme = inject(GlTheme);
  private readonly tab = (inject(ActivatedRoute).snapshot.data['tab'] ?? '') as MobileTab;
  private readonly focus = new CanvasFocus();
  private readonly tabBar = new TabBar();

  constructor() {
    const hide = this.stage.show({
      draw: (frame) => this.draw(frame),
      input: (action) => focusInput(this.focus, action) ?? false,
      click: (x, y) => tap(this.focus, x, y),
      hover: (x, y) => this.focus.hover(x, y),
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
    const top = STAGE.insetTop + 12;
    const bottom = top + 56;
    renderer.rect(0, 0, STAGE.w, bottom, { fill: p.bar });
    renderer.rect(0, bottom - 2, STAGE.w, 2, { fill: p.outline });
    label(ctx, tabName(this.tab), 16, top + 27, { size: 20, bold: true }, p.ink); // fits: a tab's short name
    const middle = (bottom + STAGE.h - tabBarHeight()) / 2;
    label(ctx, 'Not built yet in the phone version', STAGE.w / 2, middle, { size: 15 }, p.muted, { align: 'center', maxWidth: STAGE.w - 40 });
    this.tabBar.draw(ctx, this.tab, (tab) => void this.router.navigateByUrl(`/${tab}`));
    this.focus.end();
    renderer.end();
  }
}
