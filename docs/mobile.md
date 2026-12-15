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

## State of the prototype

Home (mockup B) is built; the other tabs are placeholders. In a browser a guest connects but gets
no name: Showdown's login server only answers its own site. A packaged app (Capacitor) would ask it
natively.
