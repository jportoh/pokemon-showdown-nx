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
- **Look**: the phone has its own (canvas mockup 2, "Juego móvil"), whatever the console's theme
  setting says. `mobile/ui/phone-theme.ts` stands in for GlTheme (its palette: pale lavender ground,
  white cards, purple accent) and holds the type colours; `mobile/ui/vivid.ts` draws the pieces
  (gradient header, raised buttons and chips, cards on a soft shadow, type pills). The typeface is
  Nunito (SIL OFL), bundled in `src/mobile-public/fonts/`: the canvas asks for normal and bold, which
  get its 700 and 900 weights; `main.mobile.ts` waits for it before the app starts.
- **Typing**: the one exception to the canvas-only rule. The phone types with the device's own
  keyboard, not CanvasKeyboard: `mobile/ui/device-keyboard.ts` keeps one invisible text input,
  focused from the tap on a canvas field (`mobile/ui/text-field.ts`), and the canvas draws its text.
  A phone only opens its keyboard from a finger's own tap, so a field never opens it on its own.

## State of the prototype

Home (mockup B), Teams (the team list and the Pokémon editor: Details, Stats with sliders,
searchable lists, the team's menu) and Battle (the lobby: formats, team, ladder search, challenges
sent and received; the popular formats as chips, every format in a sheet) are built, and so is Live (`mobile/live/`: the battles being played in a format, or its latest replays, picked with the same format chips); More is a placeholder. A battle found opens the portrait battle screen
(`mobile/battle/`). The field (`phone-field.ts`) is drawn in portrait: the battle's backdrop (the console's, scaled into its top), the ground and platforms, the opponent's Pokémon on the far side and ours from the back at the foot, much bigger than in the landscape field. Its animations are the console's choreography (moves, hits, faints, switches, Mega and Tera, protection, confusion, berries, the signature moves through `MoveStage`, the effects layer `GlEffects`) placed where the phone draws each Pokémon, with labels over them for HP changes, statuses, stat stages, abilities and items, and HP bars that slide. The status boxes run along the field's top (theirs) and foot (ours); the latest message is in a box in the panel under the field, as the games show it. A tap on a Pokémon or its box opens its sheet (`pokemon-sheet.ts`: types, HP, stats with stages, item, ability, moves; ours with their real stats while playing), and Teams lists both sides' teams. Under the field the command panel: the moves in a 2x2 grid, Mega or Tera, Switch as a sheet, targets picked with a tap on the field; team preview with the line-up, the wait and the end. It draws the console's battle services (BattleStore, BattleChoices). A battle watched from Live opens the same screen: both players by name, the panel showing the last messages, and for a replay its controls (Restart, Play or Pause, Speed, Next turn). Replays are also the quickest way to try changes to the battle screen: no battle has to be played. To try it on a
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

Showdown's sprite server sends no CORS header either, so a browser can't read its item icons or the
sprites not bundled. The dev server proxies them (`src/mobile-proxy.json`, used by `preview:mobile`)
and `mobile/sprite-proxy.ts` sends those requests there, except in a packaged app.

## The Android app (Capacitor)

The phone build runs as an installable Android app in Capacitor's WebView (`capacitor.config.ts`,
`android/`). CapacitorHttp sends `fetch` natively, so Showdown's login server (a guest name, logging
in), its ladder and its sprite server answer, which they don't to a browser on another site (CORS).

- `npm run build:android`: `ng build -c production,mobile`, `cap sync android`, then the debug APK
  (`scripts/build-android.mjs`), copied to `dist/android/showdown-mobile.apk`.
- Needs `JAVA_HOME` (Android Studio's `jbr`) and `android/local.properties` with `sdk.dir`.
- Portrait only; the system's back gesture is the back arrow (an Escape key press, see
  `MainActivity.java`). The page goes under the status bar (viewport-fit=cover) and reads the insets
  from `env(safe-area-inset-*)`; WebViews older than Chromium 140 are laid out inside the bars instead.
- Install on a phone with `adb install -r dist/android/showdown-mobile.apk`, or copy the APK to it and
  open it ("install unknown apps" allowed).
