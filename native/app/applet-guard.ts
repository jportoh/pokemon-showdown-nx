// Opened from the Album (applet mode), the console leaves too little memory for the GL driver: the
// screen gives no WebGL2, and an app that loads anyway runs out of memory, and its exit takes the
// console's homebrew loader down with it (an Atmosphère crash report, bugs L125). The .nro's loader
// shows the Album screen first since 0.9.0, but an older .nro runs this bundle as an online update
// behind its own loader, which knows nothing of it. So the bundle checks too, before anything else:
// it takes the screen's WebGL2 context (dom-shim.ts gives the renderer this one) and, without one,
// shows how to open the app in application mode, closes the app and runs nothing more.

import { GL_CONTEXT_OPTIONS } from '../../src/app/core/gl/gl-context-options';
import { showAppletScreen } from '../loader/applet-screen';
import { readState, writeState, type BootInfo } from '../update/boot-state';
import { nativeLog } from './native-log';

interface NxScreen {
  getContext(id: 'webgl2', options?: WebGLContextAttributes): WebGL2RenderingContext | null;
}

/** The screen's WebGL2 context, taken once (null only in applet mode: the code below stops there). */
export const screenGl = (globalThis.screen as unknown as NxScreen).getContext('webgl2', GL_CONTEXT_OPTIONS);

if (!screenGl) {
  nativeLog('[boot] no WebGL2 on the screen (opened from the Album): saying how to open it, then closing');
  const boot = (globalThis as unknown as { psbBoot?: BootInfo }).psbBoot;
  if (boot) giveBackStart(boot);
  const footer = boot ? `Version ${boot.version}${boot.version !== boot.builtInVersion ? ` · .nro ${boot.builtInVersion}` : ''}` : '';
  if (!(await showAppletScreen(footer))) nativeLog('[boot] no 2D screen either: closing');
  (globalThis as unknown as { Switch: { exit(): void } }).Switch.exit();
  // Switch.exit() closes the app after this turn of the event loop: nothing of the app may start.
  await new Promise<never>(() => undefined);
}

/**
 * The loader counted this start as an update's try before running it; a start from the Album says
 * nothing about the code, so it gives the try back (two unconfirmed tries mark an update failed).
 */
function giveBackStart(boot: BootInfo): void {
  if (boot.source !== 'update') return;
  const state = readState();
  if (!state) return;
  if (state.version === boot.version && state.bootAttempts > 0) {
    writeState({ ...state, bootAttempts: state.bootAttempts - 1 });
  } else if (state.previous?.version === boot.version && state.previous.bootAttempts > 0) {
    writeState({ ...state, previous: { ...state.previous, bootAttempts: state.previous.bootAttempts - 1 } });
  }
}
