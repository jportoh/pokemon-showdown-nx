import { CanvasFocus, defaultMinSize, shrinkToFit } from './canvas-ui';
import type { TextStyle } from './gl-textures';

/** Every character 0.5 of the size wide. */
const text = { measure: (value: string, style: TextStyle) => value.length * style.size * 0.5 };

describe('text that fits its box (#125)', () => {
  it('keeps a text that fits as it is', () => {
    const style = { size: 20 };
    expect(shrinkToFit(text, 'Pikachu', style, 200, 14)).toBe(style);
  });

  it('shrinks a long text until it fits', () => {
    // 20 characters: 200 px at 20, 160 at 16.
    expect(shrinkToFit(text, 'x'.repeat(20), { size: 20, bold: true }, 170, 12)).toEqual({ size: 16, bold: true });
  });

  it('never under its smallest size (the ellipsis cuts the rest)', () => {
    expect(shrinkToFit(text, 'x'.repeat(40), { size: 20 }, 100, 16).size).toBe(16);
  });

  it('shrinks to 80% of the size by default, never under 12', () => {
    expect(defaultMinSize(20)).toBe(16);
    expect(defaultMinSize(14)).toBe(12);
    expect(defaultMinSize(11)).toBe(11);
  });
});

describe('CanvasFocus pressFirst (L124)', () => {
  let now = 1000;
  beforeEach(() => {
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => vi.restoreAllMocks());

  /** One frame declaring a button (its accept, given `focused` as it was drawn). */
  function frame(focus: CanvasFocus, accept: (wasFocused: boolean) => void, present = true): void {
    focus.begin();
    if (present) {
      const wasFocused = focus.focused === 'ok';
      focus.control({ id: 'ok', x: 0, y: 0, w: 100, h: 40, accept: () => accept(wasFocused) });
    }
    focus.end();
  }

  it('acts at once without it', () => {
    const focus = new CanvasFocus();
    const done: boolean[] = [];
    frame(focus, (was) => done.push(was));
    focus.focus('ok');
    focus.accept();
    expect(done).toEqual([false]);
  });

  it('acts once the control is down, on a later frame, and ignores presses meanwhile', () => {
    const focus = new CanvasFocus({ pressFirst: true });
    let count = 0;
    frame(focus, () => count++);
    focus.focus('ok');
    expect(focus.accept()).toBe(true);
    expect(focus.pressAmount('ok')).toBe(0);
    now += 40;
    expect(focus.accept()).toBe(true);
    frame(focus, () => count++);
    expect(count).toBe(0);
    expect(focus.pressAmount('ok')).toBeGreaterThan(0);
    now += 50;
    frame(focus, () => count++);
    expect(count).toBe(1);
  });

  it('a tap acts as the control was when tapped, and not if it has gone', () => {
    const focus = new CanvasFocus({ pressFirst: true });
    const seen: [boolean, boolean][] = [];
    const accept = (was: boolean) => seen.push([was, focus.clicking]);
    frame(focus, accept);
    focus.click(10, 10);
    now += 100;
    frame(focus, accept);
    expect(seen).toEqual([[false, true]]);

    // Gone (a frame drawn without it) before it's down: it doesn't act.
    focus.click(10, 10);
    now += 40;
    frame(focus, accept, false);
    now += 60;
    frame(focus, accept, false);
    expect(seen.length).toBe(1);
  });
});
