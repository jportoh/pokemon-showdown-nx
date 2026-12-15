# Phone version (prototype)

A portrait build of the same app for phones, in the same repo: the same services (connection,
teams, formats, settings, themes) and the same one-canvas rendering, with its own screens.

- `npm run start:mobile` serves it on port 4300; a desktop window shows a 390x844 phone in its
  middle (Chrome's device toolbar, Ctrl+Shift+M, emulates a real one, touch included).
- `npm run build:mobile` builds it into `dist/mobile`.

## How it differs from the console build

- **Entry**: `src/main.mobile.ts` (the `mobile` build configuration) sets the stage's size before
  the app starts and uses `app/mobile/mobile.routes.ts` instead of `app.routes.ts`.
- **Stage**: `core/gl/stage-size.ts` holds the stage's size. The console keeps 1280x720; the phone's
  is 390 wide (CSS pixels, so sizes read as on the web) and as tall as the screen's shape
  (`mobile/phone-stage.ts`), with the notch and gesture bar as insets. GlStage, GlStageHost and
  PointerInput read it; console scenes keep their own 1280x720 layout constants.
- **Screens**: `src/app/mobile/`. Top-level screens show the tab bar (`mobile/ui/tab-bar.ts`: Home,
  Battle, Teams, Live, More); a screen opened from them (a battle, a team being edited) has a back
  arrow instead. Everything is portrait, battles included. Touch only.
- **Touch**: with `STAGE.touchScroll` a tap counts when the finger lifts without moving, and a
  moving finger drags (lists scroll, sliders slide). Taps leave no focus ring (`mobile/ui/touch.ts`).
- **Typing**: the one exception to the canvas-only rule. The phone types with the device's own
  keyboard, not CanvasKeyboard: `mobile/ui/device-keyboard.ts` keeps one invisible text input,
  focused from the tap on a canvas field (`mobile/ui/text-field.ts`), and the canvas draws its text.
  A phone only opens its keyboard from a finger's own tap, so a field never opens it on its own.

## State of the prototype

Home (mockup B), Teams (the team list and the Pokémon editor: Details, Stats with sliders,
searchable lists, the team's menu) and Battle (the lobby: formats, team, ladder search, challenges
sent and received) are built; Live and More are placeholders. A battle found opens a provisional
screen (who, the turn, forfeit) until the portrait battle screen exists. To try it on a
phone on the same network: `npm run preview:mobile` (the production build, a tenth of the dev build's
JavaScript) and open the PC's address on port 4300.

**Installable (PWA)**: the phone build has its own page (`src/index.mobile.html`) and files
(`src/mobile-public/`: manifest, icons, `sw.js`), so the console build doesn't carry them. The
service worker is network first, with the cache only as a fallback. Browsers only install from a
secure origin (https, or localhost): from the PC's address on plain http the page runs as a page.

On the phone, images decode in the browser (off the main thread), not with the console's JavaScript
decoder, which froze the screen for a whole sprite sheet (1.6 s at 6x CPU throttling); and the page
takes no gestures of its own (`touch-action: none`), so a finger's moves all reach the canvas. In a browser a guest connects but gets
no name: Showdown's login server only answers its own site. A packaged app (Capacitor) would ask it
natively.
