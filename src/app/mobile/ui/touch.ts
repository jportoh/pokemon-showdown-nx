import { CanvasFocus } from '@core/gl/canvas-ui';
import { DeviceKeyboard } from './device-keyboard';

/** The ids of the text fields start so: a tap on one keeps the device's keyboard up. */
export const FIELD_ID = 'field-';

/**
 * A tap on a phone screen: presses the control under it, and leaves no focus behind (the focus ring
 * is for the controller and the keyboard; a finger has nothing to show where it is). A tap anywhere
 * but a text field puts the device's keyboard away. Whether it pressed one.
 */
export function tap(focus: CanvasFocus, x: number, y: number): boolean {
  const opened = DeviceKeyboard.opened;
  const pressed = focus.click(x, y);
  if (DeviceKeyboard.open && DeviceKeyboard.opened === opened && !focus.focused?.startsWith(FIELD_ID)) DeviceKeyboard.stop();
  focus.focus(null);
  return pressed;
}
