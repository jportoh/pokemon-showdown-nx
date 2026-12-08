import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { OFFICIAL_SOUNDTRACKS, OfficialTrack } from '@core/audio/official-music';
import { Soundtrack } from '@core/audio/soundtrack';
import { CanvasFocus, focusInput } from '@core/gl/canvas-ui';
import { Rgba, Texture, mixRgba, rgba, withAlpha } from '@core/gl/gl-renderer';
import { GlStage, STAGE_W, StageFrame } from '@core/gl/gl-stage';
import { iconTexture, maskTexture } from '@core/gl/gl-textures';
import { GlTheme, themeSwatch } from '@core/gl/ui/gl-theme';
import { Chip, drawGround, drawKeyButton, drawSlantedButton, drawSprite, menuModal } from '@core/gl/ui/menu-kit';
import { PageBar } from '@core/gl/ui/page-bar';
import { PixelIconName } from '@core/gl/ui/pixel-icons';
import { UiContext, keysLegend, label, paragraph, pressed } from '@core/gl/ui/retro-kit';
import { CanvasAction } from '@core/input/keyboard-navigation';
import { APPEARANCES, AppSettings, SOUNDTRACKS, SoundtrackId, THEMES, VOLUME_STEP } from '@core/settings/app-settings';
import { codeSource } from '@core/runtime/code-source';
import { ISSUES_ADDRESS, LOG_FILE, bugReportUrl, qrRows } from '@core/runtime/report-link';
import { UpdateChannelKind, readUpdateChannel, setBetaUpdates } from '@core/runtime/update-channel';
import { SavedLogin } from '@features/connection/saved-login';
import { ShowdownLogin } from '@features/connection/showdown-login';
import { HOME_MENU_ITEMS } from '@features/home/state/home-menu';
import { avatarUrl } from '@features/trainer-card/data/avatar-url';
import { BATTLEFIELD_CHOICES } from '@shared/data/battlefields';
import { PLAYABLE_FORMATS, TEAM_FORMATS, TEAM_PLAY_FORMATS, formatLabel } from '@shared/data/formats';

type SettingId =
  | 'appearance'
  | 'theme'
  | 'battlefield'
  | 'soundtrack'
  | 'musicVolume'
  | 'soundVolume'
  | 'battleFormat'
  | 'teamFormat'
  | 'allowSpectators'
  | 'saveReplays'
  | 'rememberName'
  | 'autoLogin'
  | 'history'
  | 'replays'
  | 'appVersion'
  | 'reportProblem'
  | 'betaUpdates';

interface SettingRow {
  id: SettingId;
  label: string;
  detail: string;
  value: string;
  /** Cycles through values (A, left/right), switches on and off, opens a page, or does something (A). */
  kind: 'cycle' | 'toggle' | 'link' | 'action';
  /** An action's name, for the footer (A). */
  actionText?: string;
  /** A switch that's on. */
  on?: boolean;
  /** More than one value to step through (the ◀ ▶ triangles show). */
  steppable?: boolean;
  /** Can't be changed here (the reason is its detail). */
  disabled?: boolean;
}

/** The settings' groups, as the slanted buttons on the left: each its rows, its colours (a menu item's) and its Pokémon. */
const GROUPS: readonly { title: string; icon: PixelIconName; colours: PixelIconName; art: string; rows: readonly SettingId[] }[] = [
  { title: 'LOOK', icon: 'settings', colours: 'live', art: 'gardevoir', rows: ['appearance', 'theme', 'battlefield'] },
  { title: 'SOUND', icon: 'chats', colours: 'chats', art: 'primarina', rows: ['soundtrack', 'musicVolume', 'soundVolume'] },
  { title: 'BATTLES', icon: 'battle', colours: 'battle', art: 'garchomp', rows: ['battleFormat', 'teamFormat', 'allowSpectators', 'saveReplays'] },
  { title: 'ACCOUNT', icon: 'teambuilder', colours: 'random', art: 'lucario', rows: ['rememberName', 'autoLogin'] },
  { title: 'MORE', icon: 'replays', colours: 'teambuilder', art: 'rotom', rows: ['history', 'replays', 'appVersion', 'reportProblem', 'betaUpdates'] },
];
const GROUP = { x: 40, y: 98, w: 420, h: 94, step: 106 };
const PANEL = { x: 500, y: 98, w: 732, h: 518 };
const ROW = { x: 512, y: 168, w: 708, h: 80, step: 90 };
/** The groups slide in one after another on arrival; the page fades out on leaving. */
const INTRO_MS = 380;
const LEAVE_MS = 180;
/** The value's ◀ ▶: 4x7 pixels each, drawn 3 times bigger. */
const LEFT_ROWS = ['...x', '..xx', '.xxx', 'xxxx', '.xxx', '..xx', '...x'];
const RIGHT_ROWS = ['x...', 'xx..', 'xxx.', 'xxxx', 'xxx.', 'xx..', 'x...'];

/** The row focused when coming back from a page Settings opened (the battle history, the replays). */
let returnRow: SettingId | null = null;

/** Report a problem's box: the QR to the bug form on the left, what to do on the right. */
const REPORT = { x: 190, y: 100, w: 900, h: 520 };
const REPORT_QR_SCALE = 6;
const REPORT_CLOSE_ID = 'report-close';

/**
 * Settings, drawn on the stage in the menu's style: the groups (Look, Sound, Battles, Account, History)
 * as slanted buttons on the left, each with a chip that sums up its values, and the focused group's
 * settings in a panel on the right, each with its own control (a switch, a volume's bars, the themes'
 * swatches, ◀ value ▶). Right (or A) goes into the group's settings; left/right change a value; A flips
 * a switch or opens a page (the battle history, the replays, whose B comes back here); left on a switch
 * or B goes back to the groups. B on the groups goes back to the menu.
 */
@Component({
  selector: 'app-settings-scene',
  template: '',
})
export class SettingsScene {
  private readonly router = inject(Router);
  private readonly stage = inject(GlStage);
  private readonly theme = inject(GlTheme);
  private readonly bar = inject(PageBar);
  private readonly appSettings = inject(AppSettings);
  private readonly login = inject(ShowdownLogin);
  private readonly saved = inject(SavedLogin);
  private readonly soundtrack = inject(Soundtrack);

  private readonly focus = new CanvasFocus();
  /** The group whose settings the panel shows: the focused one, or the one last focused. */
  private readonly shown = signal(0);

  /** The update channel (null off the console). The beta one is hidden: four taps on the app version turn it on. */
  private readonly channel = signal<UpdateChannelKind | null>(readUpdateChannel());
  /** The beta switch shows while the beta channel is on, and stays for this visit once it's been turned off. */
  private readonly betaShown = signal(this.channel() === 'beta');
  /** What the version row says after a tap ("2 more taps…"); null before any. */
  private readonly versionHint = signal<string | null>(null);
  /** The taps on the version row in a row (each within VERSION_TAP_MS of the last). */
  private versionTaps = { count: 0, at: 0 };

  private readonly rows = computed((): SettingRow[] => {
    const settings = this.appSettings.settings();
    const theme = THEMES.find((t) => t.id === settings.theme) ?? THEMES[0];
    const savedFor = this.saved.savedFor();
    const rememberedName = this.saved.name();
    const login = this.login.state();
    const registered = login.status === 'named' && login.registered;
    return [
      {
        id: 'appearance',
        label: 'Appearance',
        detail: settings.appearance === 'light' ? 'Light colours with dark text. It changes as you pick it.' : 'Dark colours with light text. It changes as you pick it.',
        value: APPEARANCES.find((a) => a.id === settings.appearance)?.name ?? APPEARANCES[0].name,
        kind: 'cycle',
        steppable: true,
      },
      {
        id: 'theme',
        label: 'Theme',
        detail: `The app's colours, ${THEMES.indexOf(theme) + 1} of ${THEMES.length}. They change as you pick them.`,
        value: theme.name,
        kind: 'cycle',
        steppable: true,
      },
      {
        id: 'battlefield',
        label: 'Battlefield',
        detail: settings.battlefield === 'random' ? 'A different place each battle, the same for everyone in it.' : 'Every battle is fought here.',
        value: BATTLEFIELD_CHOICES.find((field) => field.id === settings.battlefield)?.name ?? BATTLEFIELD_CHOICES[0].name,
        kind: 'cycle',
        steppable: true,
      },
      {
        id: 'soundtrack',
        label: 'Soundtrack',
        detail: soundtrackDetail(settings.soundtrack, this.soundtrack.current()),
        value: soundtrackName(settings.soundtrack),
        kind: 'cycle',
        steppable: SOUNDTRACKS.length > 1,
      },
      {
        id: 'musicVolume',
        label: 'Music',
        detail: settings.musicVolume ? 'The soundtrack and the battle music.' : 'No music.',
        value: volumeLabel(settings.musicVolume),
        kind: 'cycle',
        steppable: true,
      },
      {
        id: 'soundVolume',
        label: 'Sound effects',
        detail: settings.soundVolume ? 'The buttons\' sounds and the Pokémon\'s cries.' : 'No sounds or cries.',
        value: volumeLabel(settings.soundVolume),
        kind: 'cycle',
        steppable: true,
      },
      {
        id: 'battleFormat',
        label: 'Battle format',
        detail: 'The format the Battle page starts on.',
        value: formatLabel(settings.battleFormat),
        kind: 'cycle',
        steppable: TEAM_PLAY_FORMATS.length > 1,
      },
      {
        id: 'teamFormat',
        label: 'Teambuilder format',
        detail: TEAM_FORMATS.length > 1 ? 'The format new teams are built for.' : 'The format new teams are built for (the only one for now).',
        value: formatLabel(settings.teamFormat),
        kind: 'cycle',
        steppable: TEAM_FORMATS.length > 1,
      },
      {
        id: 'allowSpectators',
        label: 'Allow spectators',
        detail: settings.allowSpectators
          ? 'Anyone can watch your battles.'
          : 'Your battles are invite-only: only the players (and staff) can join.',
        value: settings.allowSpectators ? 'On' : 'Off',
        kind: 'toggle',
        on: settings.allowSpectators,
      },
      {
        id: 'saveReplays',
        label: 'Save my replays',
        detail: !settings.saveReplays
          ? 'Your battles aren\'t saved: only the ones saved before show in your history.'
          : settings.allowSpectators
            ? 'Each battle you play is saved, public, on Showdown\'s replay server, for your history.'
            : 'Saved as private while spectators are off: they won\'t show in your history.',
        value: settings.saveReplays ? 'On' : 'Off',
        kind: 'toggle',
        on: settings.saveReplays,
      },
      {
        id: 'rememberName',
        label: 'Remember my name',
        detail: !settings.rememberName
          ? 'The login box starts empty.'
          : rememberedName
            ? `The login box starts with ${rememberedName}.`
            : 'Your name is kept the next time you log in.',
        value: settings.rememberName ? 'On' : 'Off',
        kind: 'toggle',
        on: settings.rememberName,
      },
      {
        id: 'autoLogin',
        label: 'Log in automatically',
        detail: !this.saved.canSavePassword
          ? 'Only on the console: the password is kept in a file on its SD card.'
          : !settings.autoLogin
            ? 'For a registered name. Off, your password is never saved.'
            : savedFor
              ? `Logs in as ${savedFor} on start. The password is in a file on the SD card.`
              : 'Log in once with your password to save it (in a file on the SD card).',
        value: settings.autoLogin ? 'On' : 'Off',
        kind: 'toggle',
        on: settings.autoLogin,
        disabled: !this.saved.canSavePassword,
      },
      {
        id: 'history',
        label: 'Battle history',
        detail: registered ? 'The battles you have played, with their replays.' : 'Log in with a registered name to see the battles you have played.',
        value: 'Open',
        kind: 'link',
        disabled: !registered,
      },
      {
        id: 'replays',
        label: 'Replays',
        detail: 'The latest public battles of each format.',
        value: 'Open',
        kind: 'link',
      },
      versionRow(this.channel(), this.versionHint()),
      {
        id: 'reportProblem',
        label: 'Report a problem',
        detail: 'Something wrong? How to tell us from your phone.',
        value: 'Open',
        kind: 'link',
      },
      ...(this.betaShown()
        ? [
            {
              id: 'betaUpdates',
              label: 'Beta updates',
              detail:
                this.channel() === 'beta'
                  ? 'Test versions before everyone else. They may have bugs.'
                  : 'Stable versions only, from the next one that comes out.',
              value: this.channel() === 'beta' ? 'On' : 'Off',
              kind: 'toggle',
              on: this.channel() === 'beta',
            } satisfies SettingRow,
          ]
        : []),
    ];
  });

  /** What each group's chip says: its values at a glance. */
  private readonly summaries = computed((): string[] => {
    const settings = this.appSettings.settings();
    const login = this.login.state();
    const appearance = APPEARANCES.find((a) => a.id === settings.appearance)?.name ?? '';
    const theme = THEMES.find((t) => t.id === settings.theme)?.name ?? '';
    const account = login.status === 'named' ? login.name : 'Not logged in';
    const keep = settings.autoLogin ? 'automatic login' : settings.rememberName ? 'name remembered' : 'nothing kept';
    return [
      `${appearance} · ${theme}`,
      `${soundtrackName(settings.soundtrack)} · Music ${volumeLabel(settings.musicVolume)} · Effects ${volumeLabel(settings.soundVolume)}`,
      `${formatLabel(settings.battleFormat)} · ${settings.allowSpectators ? 'spectators on' : 'invite only'}`,
      `${account} · ${keep}`,
      `Your battles · replays · ${codeSource()?.version ?? 'web'}`,
    ];
  });

  // Drawing state, outside Angular.
  private leftArrow: Texture | null = null;
  private rightArrow: Texture | null = null;
  private readonly icons = new Map<PixelIconName, Texture>();
  private readonly start = performance.now();
  private readonly focusAnim = new Map<string, number>();
  private leaving: { at: number; then: () => void } | null = null;
  /** Report a problem's box is open, its QR made once (a texture, deleted with the page). */
  private reportOpen = false;
  private reportQr: { texture: Texture; size: number } | null = null;

  constructor() {
    const hide = this.stage.show({
      draw: (frame) => this.draw(frame),
      input: (action) => this.onAction(action),
      click: (x, y) => this.focus.click(x, y),
      hover: (x, y) => this.focus.hover(x, y),
    });
    this.stage.whenReady(({ renderer }) => {
      this.leftArrow = maskTexture(renderer, LEFT_ROWS);
      this.rightArrow = maskTexture(renderer, RIGHT_ROWS);
      for (const group of GROUPS) this.icons.set(group.icon, iconTexture(renderer, group.icon, false));
    });
    // Back from a page a row opened: on that row, its group shown.
    if (returnRow) {
      const back = returnRow;
      this.shown.set(Math.max(0, GROUPS.findIndex((g) => g.rows.includes(back))));
      this.focus.focus(`row-${back}`);
    } else {
      this.focus.focus('group-0');
    }
    returnRow = null;
    inject(DestroyRef).onDestroy(() => {
      hide();
      this.stage.whenReady(({ renderer }) => {
        for (const texture of [this.leftArrow, this.rightArrow, this.reportQr?.texture ?? null, ...this.icons.values()]) if (texture) renderer.deleteTexture(texture);
      });
    });
  }

  // ---------------------------------------------------------------- controls

  private onAction(action: CanvasAction): boolean {
    if (this.leaving) return true;
    if (this.reportOpen) {
      // The box's only control is Close: B or A closes it, the rest does nothing under it.
      if (action === 'back' || action === 'accept') this.closeReport();
      return true;
    }
    if (action === 'back') {
      // In a group's settings: back to the group; on the groups: back to the menu.
      if (this.focus.focused?.startsWith('row-')) this.focus.focus(`group-${this.shown()}`);
      else this.leave('/');
      return true;
    }
    return focusInput(this.focus, action) ?? false;
  }

  /** Into a group's settings: its first row. */
  private enterGroup(index: number): void {
    this.shown.set(index);
    this.focus.focus(`row-${GROUPS[index].rows[0]}`);
  }

  private activate(row: SettingRow): void {
    if (row.id === 'appVersion') {
      this.tapVersion();
      return;
    }
    if (row.kind === 'action') {
      return;
    }
    if (row.id === 'reportProblem') {
      this.reportOpen = true;
      this.focus.focus(REPORT_CLOSE_ID);
      return;
    }
    if (row.kind === 'link') {
      if (row.disabled) return;
      returnRow = row.id;
      this.leave(row.id === 'history' ? '/history?from=settings' : '/replays');
      return;
    }
    this.change(row, 1, true);
  }

  /**
   * A tap (or A) on the app version: four in a row turn the beta channel on, as Android's developer
   * options; from the second, the row counts down.
   */
  private tapVersion(): void {
    const channel = this.channel();
    if (channel === null || channel === 'test') return;
    if (channel === 'beta') {
      this.versionHint.set('Beta updates are already on.');
      return;
    }
    const now = performance.now();
    const count = now - this.versionTaps.at <= VERSION_TAP_MS ? this.versionTaps.count + 1 : 1;
    this.versionTaps = { count, at: now };
    if (count < VERSION_TAPS) {
      const left = VERSION_TAPS - count;
      // A first tap (or one too late, which starts again) says nothing: the channel stays hidden.
      this.versionHint.set(count >= 2 ? `${left} more tap${left === 1 ? '' : 's'} to turn on beta updates.` : null);
      return;
    }
    this.versionTaps = { count: 0, at: 0 };
    this.setBeta(true);
  }

  /** The beta channel on or off (the file the update gate reads), and what the rows say. */
  private setBeta(on: boolean): void {
    if (!setBetaUpdates(on)) {
      this.versionHint.set("Couldn't change the update channel on the SD card.");
      return;
    }
    this.channel.set(on ? 'beta' : 'stable');
    this.betaShown.set(true);
    this.versionHint.set(on ? 'Beta updates on: test versions install from the next start.' : null);
  }

  /** Fades out, then opens `path` (the menu focuses the Settings button). */
  private leave(path: string): void {
    if (this.leaving) return;
    this.leaving = {
      at: performance.now(),
      then: () => {
        void this.router.navigateByUrl(path);
      },
    };
  }

  /**
   * Steps a row's value; false when there's nothing to change. `wrap` (A) goes round from the last value
   * to the first; the d-pad stops a volume at its ends.
   */
  private change(row: SettingRow, step: 1 | -1, wrap = false): boolean {
    if (row.disabled || row.kind === 'link' || row.kind === 'action') return false;
    const settings = this.appSettings.settings();
    switch (row.id) {
      case 'appearance':
        this.appSettings.set('appearance', cycle(APPEARANCES.map((a) => a.id), settings.appearance, step));
        break;
      case 'theme':
        this.appSettings.set('theme', cycle(THEMES.map((t) => t.id), settings.theme, step));
        break;
      case 'battlefield':
        this.appSettings.set('battlefield', cycle(BATTLEFIELD_CHOICES.map((f) => f.id), settings.battlefield, step));
        break;
      case 'soundtrack':
        if (SOUNDTRACKS.length < 2) return false;
        this.appSettings.set('soundtrack', cycle(SOUNDTRACKS.map((s) => s.id), settings.soundtrack, step));
        break;
      case 'musicVolume':
      case 'soundVolume': {
        const next = settings[row.id] + step * VOLUME_STEP;
        this.appSettings.set(row.id, wrap ? cycle(VOLUMES, settings[row.id], step) : Math.max(0, Math.min(100, next)));
        break;
      }
      case 'battleFormat':
        this.appSettings.set('battleFormat', cycle(TEAM_PLAY_FORMATS.map((f) => f.id), settings.battleFormat, step));
        break;
      case 'teamFormat':
        if (TEAM_FORMATS.length < 2) return false;
        this.appSettings.set('teamFormat', cycle(TEAM_FORMATS.map((f) => f.id), settings.teamFormat, step));
        break;
      case 'allowSpectators':
        this.appSettings.set('allowSpectators', !settings.allowSpectators);
        break;
      case 'saveReplays':
        this.appSettings.set('saveReplays', !settings.saveReplays);
        break;
      case 'rememberName':
        this.saved.setRememberName(!settings.rememberName);
        break;
      case 'autoLogin':
        this.login.setAutoLogin(!settings.autoLogin);
        break;
      case 'betaUpdates':
        this.setBeta(this.channel() !== 'beta');
        break;
      default:
        return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- drawing

  private draw(frame: StageFrame): void {
    const p = this.theme.palette();
    const ctx: UiContext = { ...frame, focus: this.focus, palette: p };
    const { renderer, now, dt } = frame;
    renderer.begin(now / 1000, p.bg, p.rim);
    this.focus.begin();
    const ease = 1 - Math.exp(-dt * 14);
    const age = now - this.start;
    const intro = (delay: number): number => 1 - Math.pow(1 - clamp01((age - delay) / INTRO_MS), 3);

    drawGround(ctx, 1);
    this.bar.drawHeader(ctx, { title: 'SETTINGS', icon: 'settings', back: () => this.leave('/') });

    // The focused group is the one shown; in its rows, the one last focused stays.
    const focused = this.focus.focused ?? '';
    if (focused.startsWith('group-')) this.shown.set(Number(focused.slice(6)));
    const shown = this.shown();
    const inRows = focused.startsWith('row-');
    const summaries = this.summaries();
    const login = this.login.state();
    const avatar = login.status === 'named' ? ctx.images.pixelArt(avatarUrl(login.avatar)) : null;
    GROUPS.forEach((group, i) => {
      const id = `group-${i}`;
      const box = { x: GROUP.x, y: GROUP.y + i * GROUP.step, w: GROUP.w, h: GROUP.h };
      this.focus.control({
        id,
        ...box,
        accept: () => this.enterGroup(i),
        move: (direction) => {
          if (direction !== 'right') return false;
          this.enterGroup(i);
          return true;
        },
      });
      const arrive = intro(i * 50);
      // The shown group stands out a little while its settings have the focus.
      const nudge = inRows && i === shown ? 14 : 0;
      drawSlantedButton(ctx, {
        ...box,
        x: box.x + nudge - (1 - arrive) * 60,
        f: this.eased(id, ease, inRows && i === shown ? 0.35 : 0),
        press: this.focus.pressAmount(id),
        alpha: arrive,
        title: group.title,
        titleSize: 24,
        // Account's icon is the player's own trainer, once there's one.
        ...(group.title === 'ACCOUNT' && avatar ? { icon: avatar, iconScale: 0.6 } : { icon: this.icons.get(group.icon) }),
        plate: this.plate(group.colours, p.appearance),
        chips: [{ text: summaries[i], tone: 'muted' } satisfies Chip],
        art: (b, artAlpha, grow) => drawSprite(ctx, group.art, b.x + b.w - 20 - 96 * grow, b.y + b.h - 96 * grow + 10, 96 * grow, artAlpha),
      });
    });

    this.drawPanel(ctx, shown, ease, intro(120));
    // Report a problem's box has its own Close: the page's footer would only say what's under it.
    if (this.reportOpen) this.drawReport(ctx);
    else this.drawFooter(ctx);

    if (this.leaving) {
      const t = clamp01((now - this.leaving.at) / LEAVE_MS);
      renderer.rect(0, 0, STAGE_W, 720, { fill: withAlpha(p.bg, t) });
      if (t >= 1) {
        const then = this.leaving.then;
        this.leaving = null;
        then();
      }
    }
    this.focus.end();
    renderer.end();
  }

  /** A control's eased focus (`rest`: where it settles unfocused). */
  private eased(id: string, ease: number, rest = 0): number {
    const previous = this.focusAnim.get(id) ?? 0;
    const value = previous + ((this.focus.focused === id ? 1 : rest) - previous) * ease;
    this.focusAnim.set(id, value);
    return value;
  }

  private plate(item: PixelIconName, appearance: 'light' | 'dark'): Rgba {
    const found = HOME_MENU_ITEMS.find((it) => it.id === item);
    return found ? rgba(found.plate[appearance]) : this.theme.palette().rim;
  }

  /** The shown group's settings, in a panel with the group's colour. */
  private drawPanel(ctx: UiContext, index: number, ease: number, alpha: number): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    const group = GROUPS[index];
    const { x, y, w, h } = PANEL;
    renderer.rect(x, y + 12, w, h, { fill: [0, 0, 0, 0.2 * alpha], radius: 22, softness: 30 });
    renderer.rect(x, y, w, h, {
      fill: withAlpha(mixRgba(this.plate(group.colours, p.appearance), p.panel, 0.35), alpha),
      fillEnd: withAlpha(p.panel, alpha),
      stroke: withAlpha(p.rim, alpha),
      border: 1,
      radius: 22,
    });
    const icon = this.icons.get(group.icon);
    if (icon) renderer.image(icon, x + 26, y + 16, 1.5, [1, 1, 1, alpha]);
    label(ctx, group.title, x + 72, y + 34, { size: 26, bold: true }, withAlpha(p.ink, alpha), { maxWidth: w - 96 });
    const rows = this.rows();
    // A hidden row (the beta switch, until it's found) leaves no gap.
    const shownRows = group.rows.flatMap((id) => rows.find((r) => r.id === id) ?? []);
    shownRows.forEach((row, i) => {
      const y = ROW.y + i * ROW.step;
      const id = `row-${row.id}`;
      // The row sinks for a press on it, or on one of its arrows.
      pressed(ctx, [id, `${id}-less`, `${id}-more`], { x: ROW.x, y, w: ROW.w, h: ROW.h }, () => this.drawRow(ctx, row, y, this.eased(id, ease), alpha));
    });
  }

  /** One setting: its name and detail, its control at the right. Left/right change it; left on a switch goes back to the groups. */
  private drawRow(ctx: UiContext, row: SettingRow, y: number, f: number, alpha: number): void {
    const p = ctx.palette;
    const { renderer, now } = ctx;
    const box = { x: ROW.x, y, w: ROW.w, h: ROW.h };
    ctx.focus.control({
      id: `row-${row.id}`,
      ...box,
      accept: () => this.activate(row),
      move: (direction) => {
        if (direction === 'up' || direction === 'down') return false;
        const steps = row.kind === 'cycle' && !row.disabled;
        if (steps && this.change(row, direction === 'right' ? 1 : -1)) return true;
        if (direction === 'left') {
          ctx.focus.focus(`group-${this.shown()}`);
          return true;
        }
        return true;
      },
    });
    const a = (color: Rgba, extra = 1): Rgba => withAlpha(color, alpha * extra);
    if (f > 0.01) renderer.rect(box.x, y, box.w, box.h, { fill: a(p.select, f), stroke: a(p.accentText, f), border: 3, radius: 14 });
    // The texts get the room the control on the right leaves: a switch or Open is narrow, ◀ value ▶, the volume bars and the swatches wide.
    const textW = box.w - 44 - (row.kind === 'toggle' || row.kind === 'link' ? 140 : 280);
    label(ctx, row.label, box.x + 22, y + 28, { size: 22, bold: true }, a(row.disabled ? p.muted : p.ink), { maxWidth: textW });
    label(ctx, row.detail, box.x + 22, y + 56, { size: 15 }, a(p.muted), { maxWidth: textW, minSize: 13 });

    const right = box.x + box.w - 22;
    const cy = y + box.h / 2;
    const nudge = Math.max(0, Math.sin((now / 1000) * 6)) * 3 * f;
    /** For a finger: a tap on part of the row's control, focusing the row first (its footer then says what's what). */
    const tapTarget = (id: string, box: { x: number; y: number; w: number; h: number }, accept: () => void): void => {
      if (row.disabled) return;
      ctx.focus.control({ id: `row-${row.id}-${id}`, ...box, skip: true, keepFocus: true, accept: () => (ctx.focus.focus(`row-${row.id}`), accept()) });
    };
    const arrows = (left: number, rightEdge: number): void => {
      const color = a(mixRgba(p.muted, p.accentText, f));
      if (this.leftArrow) renderer.image(this.leftArrow, left - nudge, cy - 10.5, 3, color);
      if (this.rightArrow) renderer.image(this.rightArrow, rightEdge - 12 + nudge, cy - 10.5, 3, color);
      // Each arrow steps the value its way (the d-pad's left and right).
      tapTarget('less', { x: left - 16, y: cy - 22, w: 44, h: 44 }, () => this.change(row, -1));
      tapTarget('more', { x: rightEdge - 28, y: cy - 22, w: 44, h: 44 }, () => this.change(row, 1));
    };
    const settings = this.appSettings.settings();
    if (row.id === 'theme') {
      // The six themes' swatches (each its hue over its accent), the chosen one ringed.
      THEMES.forEach((theme, i) => {
        const sx = right - 6 * 40 + i * 40;
        const swatch = themeSwatch(p.appearance, theme.id);
        if (theme.id === settings.theme) renderer.rect(sx - 4, cy - 19, 38, 38, { fill: a(p.accentText), radius: 10 });
        renderer.rect(sx, cy - 15, 30, 30, { fill: a(swatch.accent), radius: 8 });
        renderer.rect(sx, cy - 15, 30, 18, { fill: a(swatch.hue), radius: 8 });
        renderer.rect(sx, cy - 5, 30, 8, { fill: a(swatch.hue) });
        // A swatch tapped picks its theme.
        tapTarget(`swatch-${i}`, { x: sx - 5, y: cy - 22, w: 40, h: 44 }, () => this.appSettings.set('theme', theme.id));
      });
    } else if (row.id === 'musicVolume' || row.id === 'soundVolume') {
      // Ten bars rising left to right, lit up to the volume.
      const volume = settings[row.id];
      label(ctx, volumeLabel(volume), right, cy, { size: 20, bold: true }, a(p.ink), { align: 'right' }); // fits: a percentage
      for (let i = 0; i < 10; i++) {
        const bh = 12 + i * 2;
        renderer.rect(right - 70 - (10 - i) * 18, cy + 15 - bh, 14, bh, { fill: a(i < volume / 10 ? p.accent : p.rim), radius: 3 });
        // A bar tapped sets the volume to it; the top lit one tapped again goes a step down (to Off from the first).
        const level = (i + 1) * VOLUME_STEP;
        const id = row.id;
        tapTarget(`bar-${i}`, { x: right - 72 - (10 - i) * 18, y: cy - 22, w: 18, h: 44 }, () => this.appSettings.set(id, volume === level ? level - VOLUME_STEP : level));
      }
    } else if (row.kind === 'toggle') {
      const on = row.on ?? false;
      const sw = { x: right - 58, y: cy - 16, w: 58, h: 32 };
      renderer.rect(sw.x, sw.y, sw.w, sw.h, { fill: a(on ? p.accent : p.rim, row.disabled ? 0.5 : 1), radius: 16 });
      renderer.rect(sw.x + (on ? 30 : 4), sw.y + 4, 24, 24, { fill: a([1, 1, 1, 1], row.disabled ? 0.6 : 1), radius: 12 });
    } else if (row.kind === 'link') {
      label(ctx, 'Open', right - 24, cy, { size: 19, bold: true }, a(row.disabled ? p.muted : p.accentText), { align: 'right' });
      if (this.rightArrow) renderer.image(this.rightArrow, right - 12 + nudge, cy - 10.5, 3, a(row.disabled ? p.muted : p.accentText));
    } else {
      // ◀ value ▶, the value centred between.
      const mid = right - 130;
      label(ctx, row.value, mid, cy, { size: 20, bold: true }, a(row.disabled ? p.muted : p.accentText), { align: 'center', maxWidth: 220 });
      if (row.steppable) arrows(right - 260, right);
    }
  }

  /** The focused row's buttons in the footer: what A (or the d-pad) does there, if anything. */
  private rowKeys(row: SettingRow): [string, string][] {
    if (row.kind === 'action') return row.disabled || !row.actionText ? [] : [['A', row.actionText]];
    return [[row.kind === 'cycle' ? '◀▶' : 'A', row.kind === 'toggle' ? 'Turn on/off' : row.kind === 'link' ? 'Open' : 'Change']];
  }

  private closeReport(): void {
    this.reportOpen = false;
    this.focus.focus('row-reportProblem');
  }

  /**
   * Report a problem (#123): the console has no browser, so a QR takes the phone to the bug form (the
   * version filled in), with the address written under it, and where the log to attach is.
   */
  private drawReport(ctx: UiContext): void {
    const p = ctx.palette;
    const { renderer } = ctx;
    menuModal(ctx, REPORT);
    const version = codeSource()?.version ?? null;
    if (!this.reportQr) {
      const rows = qrRows(bugReportUrl(version));
      this.reportQr = { texture: maskTexture(renderer, rows), size: rows.length };
    }
    // The code on white with its quiet zone (4 modules), as a phone's camera wants it in either theme.
    const side = this.reportQr.size * REPORT_QR_SCALE;
    const quiet = 4 * REPORT_QR_SCALE;
    const plate = { x: REPORT.x + 40, y: REPORT.y + 60, w: side + quiet * 2, h: side + quiet * 2 };
    renderer.rect(plate.x, plate.y, plate.w, plate.h, { fill: [1, 1, 1, 1], radius: 12 });
    renderer.image(this.reportQr.texture, plate.x + quiet, plate.y + quiet, REPORT_QR_SCALE, [0, 0, 0, 1]);

    const left = plate.x + plate.w + 40;
    const width = REPORT.x + REPORT.w - 40 - left;
    label(ctx, 'Report a problem', left, REPORT.y + 72, { size: 30, bold: true }, p.ink, { maxWidth: width });
    let top = REPORT.y + 110;
    const say = (text: string, color: Rgba, lines: number): void => {
      paragraph(ctx, text, left, top, width, 26, { size: 19 }, color, lines);
      top += lines * 26 + 18;
    };
    say(`Scan the code with your phone: it opens the bug report form${version ? ` with your version (${version}) filled in` : ''}.`, p.ink, 2);
    label(ctx, 'Or open this address:', left, top + 4, { size: 17 }, p.muted, { maxWidth: width });
    label(ctx, ISSUES_ADDRESS, left, top + 32, { size: 19, bold: true }, p.accentText, { maxWidth: width });
    top += 64;
    if (version) {
      say('Attach the log the app keeps on the SD card (it says what went wrong and when):', p.ink, 2);
      label(ctx, LOG_FILE, left, top - 4, { size: 19, bold: true }, p.accentText, { maxWidth: width });
      top += 34;
      say('A screenshot (the capture button) and the steps to make it happen help too.', p.muted, 3);
    } else {
      say('Say what you did and what went wrong, and add a screenshot if you can.', p.ink, 3);
    }
    // Close under the code: the text has the whole column (the console's font is wider than a browser's).
    drawKeyButton(ctx, REPORT_CLOSE_ID, { x: plate.x, y: REPORT.y + REPORT.h - 40 - 44, w: plate.w, h: 44 }, 'B', 'Close', () => this.closeReport(), false);
  }

  /** Under the page: what the focused setting is for (or the group), and the buttons. */
  private drawFooter(ctx: UiContext): void {
    const p = ctx.palette;
    const y = 668;
    const focused = this.focus.focused ?? '';
    const row = focused.startsWith('row-') ? this.rows().find((r) => `row-${r.id}` === focused) : null;
    label(ctx, row ? row.detail : 'Right or A to change these settings.', 48, y, { size: 16 }, p.muted, { maxWidth: 720 });
    const keys: [string, string][] = row ? [...this.rowKeys(row), ['B', 'Groups']] : [['A', 'Open'], ['B', 'Menu']];
    keysLegend(ctx, keys, 1232, y);
  }
}


/** Taps on the app version that turn the beta channel on, each within VERSION_TAP_MS of the last. */
const VERSION_TAPS = 4;
const VERSION_TAP_MS = 2000;

/**
 * The app's version (MORE): which code runs (the .nro's or an online update). The update gate
 * installs each new version before the app starts (docs/updates.md), so there's nothing to do here,
 * but for four taps that turn the beta channel on (it looks inert: the channel is hidden). `hint`:
 * what the last tap said.
 */
function versionRow(channel: UpdateChannelKind | null, hint: string | null): SettingRow {
  const code = codeSource();
  const row = { id: 'appVersion', label: 'App version', kind: 'action', disabled: true } as const;
  if (!code) return { ...row, value: 'Web', detail: 'The web version is always the latest.' };
  if (hint) return { ...row, value: code.version, detail: hint };
  if (channel === 'test') return { ...row, value: code.version, detail: 'On a test update channel (update-channel.txt on the SD card).' };
  if (code.offline) return { ...row, value: code.version, detail: `Offline: ${code.offlineReason ?? 'not checked'}. Open the app again to update.` };
  if (code.fallbackFrom) return { ...row, value: code.version, detail: `Version ${code.fallbackFrom.version} didn't start on this console: this one runs until a newer one comes out.` };
  // A beta (x.y.z-beta.n) says so, on either channel: one turned off stays until a newer release.
  const latest = code.version.includes('-') ? 'A beta' : 'The latest';
  return {
    ...row,
    value: code.version,
    detail: code.source === 'update' ? `${latest}, an online update over the .nro's ${code.builtInVersion}.` : `${latest}: the .nro's own version.`,
  };
}

function soundtrackName(id: SoundtrackId): string {
  return SOUNDTRACKS.find((soundtrack) => soundtrack.id === id)?.name ?? SOUNDTRACKS[0].name;
}

/** Where a soundtrack's music comes from, and its menu track playing when it has several (it changes as it's picked). */
function soundtrackDetail(id: SoundtrackId, track: OfficialTrack | null): string {
  if (id === 'custom') return SOUNDTRACKS.length > 1 ? "The app's own themes. It changes as you pick it." : "The app's own themes (the only ones for now).";
  const playing = track && OFFICIAL_SOUNDTRACKS[id].menu.length > 1 ? ` Now: ${track.title}.` : '';
  return id === 'champions' ? `From Pokémon Champions.${playing}` : `From Pokémon Emerald's Battle Frontier.${playing}`;
}

/** The volumes to step through: 0 (Off) to 100. */
const VOLUMES = Array.from({ length: 100 / VOLUME_STEP + 1 }, (_, i) => i * VOLUME_STEP);

function volumeLabel(volume: number): string {
  return volume ? `${volume}%` : 'Off';
}

/** The value `step` places after `current` in `values`, wrapping around. */
function cycle<T>(values: readonly T[], current: T, step: 1 | -1): T {
  const index = values.indexOf(current);
  return values[(index + step + values.length) % values.length];
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}
