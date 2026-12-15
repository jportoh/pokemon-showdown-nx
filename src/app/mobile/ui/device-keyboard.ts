import { STAGE } from '@core/gl/stage-size';

/** What a text being typed tells back. */
export interface DeviceTyping {
  value: string;
  maxLength?: number;
  /** The keyboard's Enter key: 'search' or 'done'. */
  enter?: 'search' | 'done';
  /** Every change of the text. */
  input: (value: string) => void;
  /** Enter. */
  submit?: (value: string) => void;
  /** The keyboard went away (Escape, the phone's back, a tap elsewhere): nothing more to type. */
  closed?: () => void;
}

/**
 * The phone's own keyboard for the canvas's text fields (a search, a team's name). The phone version
 * types with the device's keyboard, not the console's on-screen one: one invisible text input,
 * focused from the tap on a field (a phone only opens its keyboard from a finger's own tap, so call
 * open() from that tap's handler, never on its own), whose text the screen draws in its field.
 *
 * The input sits at the top left, so the browser never scrolls the page to show it, and at 16px, so
 * iOS doesn't zoom in on it.
 */
export class DeviceKeyboard {
  private static element: HTMLInputElement | null = null;
  private static typing: DeviceTyping | null = null;
  /** How many times it has opened: a tap that opened it doesn't also put it away (tap()). */
  static opened = 0;

  /** Whether something is being typed. */
  static get open(): boolean {
    return this.typing !== null;
  }

  /** Opens the keyboard for `typing`, the text it starts with already in. */
  static start(typing: DeviceTyping): void {
    const input = this.input();
    if (!input) return;
    this.typing = typing;
    this.opened++;
    input.value = typing.value;
    input.maxLength = typing.maxLength ?? 524288;
    input.enterKeyHint = typing.enter ?? 'done';
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
  }

  /** Puts the keyboard away (the screen closed the field, or the list scrolled). */
  static stop(): void {
    const typing = this.typing;
    this.typing = null;
    this.element?.blur();
    typing?.closed?.();
  }

  /**
   * How much of the stage the keyboard covers at the bottom, in stage pixels: a phone's keyboard
   * lays over the page (the visual viewport shrinks, the page doesn't).
   */
  static cover(): number {
    if (!this.typing || typeof window === 'undefined' || !window.visualViewport) return 0;
    const covered = window.innerHeight - window.visualViewport.height - window.visualViewport.offsetTop;
    const canvas = document.querySelector('canvas');
    const cssHeight = canvas?.getBoundingClientRect().height ?? 0;
    if (covered <= 0 || cssHeight <= 0) return 0;
    return Math.round((covered * STAGE.h) / cssHeight);
  }

  private static input(): HTMLInputElement | null {
    if (this.element) return this.element;
    if (typeof document === 'undefined') return null;
    const input = document.createElement('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('autocorrect', 'off');
    // Not seen and out of the way: the canvas draws the text. Not display:none, which can't take focus.
    Object.assign(input.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: '1px',
      height: '1px',
      opacity: '0',
      border: '0',
      padding: '0',
      fontSize: '16px',
      pointerEvents: 'none',
    });
    input.addEventListener('input', () => this.typing?.input(input.value));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        const typing = this.typing;
        typing?.submit?.(input.value);
        if (this.typing === typing) this.stop();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        this.stop();
      }
    });
    // The phone's own "hide keyboard", or a tap the browser took elsewhere.
    input.addEventListener('blur', () => {
      if (this.typing) this.stop();
    });
    // A tap's mouse events, which follow its touch, would take the focus off the input just opened:
    // while typing, the screen decides when the keyboard goes (tap()).
    document.addEventListener('mousedown', (event) => {
      if (this.typing) event.preventDefault();
    }, true);
    document.body.appendChild(input);
    this.element = input;
    return input;
  }
}
