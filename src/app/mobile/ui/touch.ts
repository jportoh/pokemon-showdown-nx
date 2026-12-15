import { CanvasFocus } from '@core/gl/canvas-ui';

/**
 * A tap on a phone screen: presses the control under it, and leaves no focus behind (the focus ring
 * is for the controller and the keyboard; a finger has nothing to show where it is). Whether it
 * pressed one.
 */
export function tap(focus: CanvasFocus, x: number, y: number): boolean {
  const pressed = focus.click(x, y);
  focus.focus(null);
  return pressed;
}
