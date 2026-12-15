import { computed, effect, inject, untracked } from '@angular/core';
import { AudioEngine } from '@core/audio/audio-engine';
import { ChampionsDex } from '@core/dex/champions-dex';
import { ImagePriority, SpriteBitmaps } from '@core/gl/sprite-bitmaps';
import { spriteSource } from '@core/gl/sprite-sheets';
import { GlRenderer, Rgba, Texture, mixRgba, rgba, withAlpha } from '@core/gl/gl-renderer';
import { GlSprites } from '@core/gl/gl-sprites';
import { Box, UiContext, label } from '@core/gl/ui/retro-kit';
import { AppSettings } from '@core/settings/app-settings';
import { BattleCries } from '@features/battle/audio/battle-cries';
import { BattleCamera } from '@features/battle/gl/battle-camera';
import { BackdropPainter, scenerySheet } from '@features/battle/gl/backdrops/backdrop';
import { BACKDROPS } from '@features/battle/gl/backdrops/backdrops';
import { GROUND_Y, STAT_NAMES, TERRAIN_COLORS, TERRAIN_SKY, WEATHER_SKY, feetGap } from '@features/battle/gl/field-layout';
import { EffectPoint, EffectTarget, GlEffects, easeOut, effectColor, glowDot, outAndBack } from '@features/battle/gl/gl-effects';
import { drains, isContactMark, movePattern } from '@features/battle/gl/move-patterns';
import { LungeStyle, MoveStage, StageActor, StageTarget, Visual } from '@features/battle/gl/move-stage';
import { BITE_SNAP_MS, contactMark, drainLights, signatureMove } from '@features/battle/gl/signature-moves';
import { BattlePokemon, FieldEvent, MoveAction, SlotKey } from '@features/battle/models/battle';
import { BattleStore } from '@features/battle/state/battle-store';
import { STATUS } from '@features/battle/state/status-conditions';
import { battlefieldFor } from '@shared/data/battlefields';
import { spriteId } from '@shared/utils/sprite-id';
import { toId } from '@shared/utils/to-id';

// The choreography's lengths and distances, as the console's field (battle-field-scene.ts) has them,
// scaled to the phone's sprites where they're in pixels. At normal speed: the replay speed divides them.
const LUNGE_MS = 600;
const RUSH_MS = 400;
const LUNGE_SHARE = 0.3;
const LUNGE_MIN_PX = 40;
const LUNGE_MAX_PX = 110;
const SLAM_MS = 700;
const SLAM_SHARE = 0.5;
const SLAM_MIN_PX = 70;
const SLAM_MAX_PX = 170;
const SLAM_SHAKE_MS = 320;
const SLAM_HIT = 1.3;
const HOP_PX = 16;
const GLOW_MS = 420;
const BLINK_MS = 540;
const BLINKS = 6;
const QUAKE_MS = 520;
const QUAKE_PX = 7;
const QUAKE_SHAKES = 5;
const SHAKE_PX = 7;
const SHAKES = 3;
const FAINT_MS = 500;
const FAINT_DROP_PX = 44;
const SWITCH_MS = 450;
const SWITCH_PX = 110;
/** A send-out waits this long at most for its sprite (the phone's network can be slow). */
const IMAGE_WAIT_MS = 3000;
const TAILWIND_MS = 1600;
const ROOM_MS = 800;
const TRICK_ROOM: Rgba = rgba('#a855f7');
/** Trick Room's grid squares, in phone px. */
const TRICK_ROOM_CELL = 34;
const TAILWIND_STREAKS = 26;
const ENTRY_WAIT_MS = 250;
const MEGA_MS = 900;
const CONFUSED_MS = 1000;
const CONFUSED_SWAYS = 2;
const CONFUSED_SWAY_PX = 10;
const CONFUSED_DIP_PX = 4;
const BERRY_DIP_MS = 160;
const BERRY_DIP_PX = 5;
const BERRY_REACH = 0.36;
const BERRY_HEIGHT = 0.52;
const SUBSTITUTE_ACT_MS = 950;
const SUBSTITUTE_FRONT = 'sprites/substitute.png';
const SUBSTITUTE_BACK = 'sprites/substitute-back.png';
const POPUP_MS = 1400;
const HP_LABEL_MS = 1100;
const STAT_SOUND_GAP_MS = 400;
const POP_MS = 180;
const HP_BAR_MS = 500;
const WHITE: Rgba = [1, 1, 1, 1];

/** Each weather's moving parts, and how many (about one for every 2,000 px² of a phone's field). */
type WeatherKind = 'rain' | 'snow' | 'sand' | 'sun' | 'wind' | null;
const WEATHER_KIND: Record<string, WeatherKind> = {
  RainDance: 'rain',
  PrimordialSea: 'rain',
  Snowscape: 'snow',
  Snow: 'snow',
  Hail: 'snow',
  Sandstorm: 'sand',
  SunnyDay: 'sun',
  DesolateLand: 'sun',
  DeltaStream: 'wind',
};
const WEATHER_COUNT: Record<Exclude<WeatherKind, null>, number> = { rain: 90, snow: 70, sand: 90, sun: 0, wind: 14 };
/** Motes floating up from a terrain, in a brighter shade of its colour. */
const TERRAIN_MOTES: Record<string, Rgba> = {
  'Grassy Terrain': rgba('#8ce060'),
  'Psychic Terrain': rgba('#f080e0'),
  'Electric Terrain': rgba('#ffe650'),
  'Misty Terrain': rgba('#ffc0e6'),
};

interface Mote {
  x: number;
  y: number;
  speed: number;
  phase: number;
  size: number;
}

/** Where the horizon is, as a share of the field's height from its top. */
const HORIZON = 0.4;

/** A Pokémon on the field where the phone draws it: its sprite's box and its feet. */
export interface PhoneSlot {
  key: SlotKey;
  own: boolean;
  pokemon: BattlePokemon | null;
  left: number;
  top: number;
  size: number;
  feetX: number;
  feetY: number;
}

interface SlotAnim {
  start: number | null;
  asked: number;
  duration: number;
  frame: (visual: Visual, progress: number) => void;
  waitFor?: () => boolean;
  done?: () => void;
}

/** A label floating over a Pokémon for a while: an HP change, a status, a stat stage, an ability or item. */
interface FloatLabel {
  id: string;
  slot: SlotKey;
  text: string;
  fill: Rgba;
  ink: Rgba;
  born: number;
  until: number;
  /** Rises a little as it shows (HP changes). */
  rise: boolean;
}

/**
 * The phone's battle field, in portrait: the battle's backdrop (the console's, its sky and what stands
 * beyond the horizon, scaled into the top of the field), the ground and the platforms, the opponent's
 * Pokémon on the far side and ours from the back at the foot, much bigger than in the landscape field.
 * The choreography is the console's (battle-field-scene.ts): the same events and moves, the same
 * effects layer and signature animations through MoveStage, placed where the phone draws each Pokémon.
 * Labels pop up over the Pokémon: HP lost or restored, statuses, stat stages, abilities and items.
 * Made in an injection context (a field of the battle scene); `draw` each frame inside the field's box.
 */
export class PhoneField {
  private readonly store = inject(BattleStore);
  private readonly cries = inject(BattleCries);
  private readonly audio = inject(AudioEngine);
  private readonly settings = inject(AppSettings);
  private readonly dex = inject(ChampionsDex);
  private readonly bitmaps = inject(SpriteBitmaps);
  private readonly preloaded = new Set<string>();
  private weatherKind: WeatherKind = null;
  private weather: Mote[] = [];
  private terrainId: string | null = null;
  private motes: Mote[] = [];

  private readonly backdrop = computed(() => BACKDROPS[battlefieldFor(this.store.battleRoom(), this.settings.settings().battlefield)]);
  /** Never aimed: at rest the console's camera draws the backdrop where its field coordinates say. */
  private readonly camera = new BattleCamera();
  private painter: BackdropPainter | null = null;
  private renderer: GlRenderer | null = null;
  private sprites: GlSprites | null = null;
  private disc: Texture | null = null;

  private readonly effects = new GlEffects();
  private readonly anims = new Map<SlotKey, SlotAnim>();
  private readonly shownIdents = new Map<SlotKey, string>();
  private readonly fainting = new Set<SlotKey>();
  private readonly acting = new Map<SlotKey, number>();
  private readonly withdrawn = new Set<SlotKey>();
  private readonly entering = new Map<SlotKey, number>();
  private readonly bars = new Map<SlotKey, { ident: string; value: number; from: number; to: number; start: number }>();
  private hitEffectiveness: MoveAction['effectiveness'] = {};
  private shake: { start: number; duration: number } | null = null;
  private labels: FloatLabel[] = [];
  private lastAction = -1;
  private lastEvent = -1;
  private box: Box = { x: 0, y: 0, w: 0, h: 0 };
  private slotList: PhoneSlot[] = [];

  constructor() {
    effect(() => {
      this.store.action();
      this.store.fieldEvent();
      untracked(() => this.catchUp());
    });
    this.follow(this.store.hpChanges, (change) => ({
      text: `${change.change > 0 ? '+' : ''}${change.change}%${change.crit ? ' · Critical hit!' : ''}`,
      fill: change.change < 0 ? rgba('#c92a2a') : rgba('#2b8a3e'),
      ms: HP_LABEL_MS,
      rise: true,
    }));
    this.follow(this.store.statusChanges, (change) => {
      const info = STATUS[change.status];
      const name = info?.name ?? change.status;
      return { text: `${name[0]?.toUpperCase() ?? ''}${name.slice(1)}!`, fill: rgba(info?.color ?? '#374151'), ms: POPUP_MS };
    });
    let lastStatSound = 0;
    this.follow(
      this.store.statChanges,
      (change) => ({
        text: `${STAT_NAMES[change.stat] ?? change.stat} ${change.amount > 0 ? '+' : ''}${change.amount}`,
        fill: change.amount > 0 ? rgba('#2b8a3e') : rgba('#c92a2a'),
        ms: POPUP_MS,
      }),
      (change) => {
        const at = this.effectPoint(change.slot);
        if (at) this.effects.statChange(at, change.amount > 0, this.sizeOf(change.slot));
        const now = performance.now();
        if (now - lastStatSound > STAT_SOUND_GAP_MS) this.audio.play(change.amount > 0 ? 'statUp' : 'statDown');
        lastStatSound = now;
      },
    );
    this.follow(this.store.popups, (popup) => ({
      text: popup.name,
      fill: popup.kind === 'item' ? rgba('#0b7285') : popup.kind === 'notice' ? rgba('#495057') : rgba('#5a32c8'),
      ms: POPUP_MS,
    }));
    // Team preview's Pokémon (and their Megas), and their cries, are fetched ahead: a send-out then
    // has its sprite ready rather than waiting for it.
    effect(() => {
      const { p1, p2 } = this.store.sides();
      untracked(() => {
        p1.preview.forEach((species) => this.preloadWithMegas(species, true));
        p2.preview.forEach((species) => this.preloadWithMegas(species, false));
        [...p1.preview, ...p2.preview].forEach((species) => this.cries.preload(species));
      });
    });
  }

  /** A species' sprites (ours from the back too) and its Megas', asked for ahead of the field. */
  private preloadWithMegas(species: string, back: boolean): void {
    const sprite = this.dex.species(species)?.sprite ?? spriteId(species);
    const sprites = [sprite, ...this.dex.allMegas.filter((m) => m.base === toId(species)).map((m) => m.sprite)];
    for (const one of sprites) {
      for (const b of back ? [true, false] : [false]) {
        const url = spriteSource(one, b, this.store.spriteSet());
        if (this.preloaded.has(url)) continue;
        this.preloaded.add(url);
        this.bitmaps.request(url, one === sprite ? ImagePriority.Screen : ImagePriority.Ahead);
      }
    }
  }

  /** The stage's resources, once (the first frame). */
  private attach(ctx: UiContext): void {
    if (this.renderer === ctx.renderer) return;
    this.renderer = ctx.renderer;
    this.sprites = ctx.images;
    this.disc = ctx.disc;
    this.painter = new BackdropPainter(ctx.renderer, scenerySheet(ctx.renderer), this.camera);
    ctx.images.prefetch(SUBSTITUTE_FRONT);
    ctx.images.prefetch(SUBSTITUTE_BACK);
  }

  /** Stops what's playing (the screen closes). */
  stop(): void {
    this.effects.stop();
    this.cries.clear();
  }

  /** Where each Pokémon is drawn this frame (for taps on them, and the target rings). */
  get slots(): readonly PhoneSlot[] {
    return this.slotList;
  }

  /** The slot's Pokémon is on screen now (not mid-faint, not withdrawn). */
  visible(key: SlotKey): boolean {
    const slot = this.slotList.find((s) => s.key === key);
    return !!slot?.pokemon && !this.withdrawn.has(key) && (!slot.pokemon.fainted || this.fainting.has(key));
  }

  /** The HP fraction a status box shows now: it slides to a new value rather than jump. */
  hpShown(key: SlotKey, pokemon: BattlePokemon, now: number): number {
    const target = pokemon.fainted || !pokemon.maxHp ? 0 : pokemon.hp / pokemon.maxHp;
    let bar = this.bars.get(key);
    if (!bar || bar.ident !== pokemon.ident) {
      bar = { ident: pokemon.ident, value: target, from: target, to: target, start: now };
      this.bars.set(key, bar);
    }
    if (bar.to !== target) {
      bar.from = bar.value;
      bar.to = target;
      bar.start = now;
    }
    const p = Math.min(1, (now - bar.start) / (HP_BAR_MS / this.store.speed()));
    bar.value = bar.from + (bar.to - bar.from) * easeOut(p);
    return bar.value;
  }

  // ---------------------------------------------------------------- layout

  /** Every place on the field with whoever is on it, where the phone draws it: theirs first (behind). */
  private layout(field: Box): PhoneSlot[] {
    const sides = this.store.sides();
    const doubles = this.store.gameType() === 'doubles';
    const horizon = field.y + field.h * HORIZON;
    const foeSize = doubles ? 136 : 168;
    const ownSize = doubles ? 196 : 236;
    const foeFeet = horizon + (doubles ? 30 : 38);
    const ownFeet = field.y + field.h - 16;
    // Theirs face us (their first Pokémon on our right); ours are seen from behind (our first on the left).
    const places: [SlotKey, number, boolean][] = doubles
      ? [
          ['p2b', 0.3, false],
          ['p2a', 0.72, false],
          ['p1a', 0.28, true],
          ['p1b', 0.72, true],
        ]
      : [
          ['p2a', 0.66, false],
          ['p1a', 0.34, true],
        ];
    return places.map(([key, share, own]) => {
      const size = own ? ownSize : foeSize;
      const feetX = field.x + field.w * share;
      const feetY = own ? ownFeet : foeFeet;
      const side = sides[own ? 'p1' : 'p2'];
      return {
        key,
        own,
        pokemon: side.active[key[2] === 'b' ? 1 : 0] ?? null,
        size,
        feetX,
        feetY,
        left: Math.round(feetX - size / 2),
        top: Math.round(feetY + feetGap(size) - size),
      };
    });
  }

  // ---------------------------------------------------------------- drawing

  /** Draws the field into `field` (clipped to it): the backdrop, the platforms, the Pokémon and their effects. */
  draw(ctx: UiContext, field: Box, now: number, dt: number): void {
    this.attach(ctx);
    const { renderer } = ctx;
    this.box = field;
    this.slotList = this.layout(field);
    this.effects.update(now, dt);
    this.catchUp();
    this.syncIdents();

    const backdrop = this.backdrop();
    const painter = this.painter!;
    const { weather, terrain } = this.store.field();
    const horizon = Math.round(field.y + field.h * HORIZON);
    renderer.clip(field);

    // The backdrop is the console's, in its field coordinates: scaled so its horizon is the field's,
    // its middle in the middle of the screen.
    const scale = (horizon - field.y) / GROUND_Y;
    const view = renderer.currentView;
    renderer.setView(view[0] * scale, view[1] + (field.x + field.w / 2 - 640 * scale) * view[0], view[2] + field.y * view[0]);
    painter.t = now / 1000;
    painter.groundY = GROUND_Y;
    const stops = backdrop.sky;
    const band = GROUND_Y / (stops.length - 1);
    painter.at(null);
    for (let i = 0; i < stops.length - 1; i++) painter.gradient(-400, i * band, 2080, band + 1, rgba(stops[i]), rgba(stops[i + 1]));
    backdrop.far(painter);
    painter.at(null);
    const washHex = (weather && WEATHER_SKY[weather.id]) || (terrain && TERRAIN_SKY[terrain.id]) || null;
    if (washHex) painter.rect(-400, 0, 2080, GROUND_Y, rgba(washHex, (weather && WEATHER_SKY[weather.id] ? 0.5 : 0.3) * (backdrop.dark ? 0.5 : 1)));
    painter.oval(640, GROUND_Y, 900, 40, [1, 1, 1, backdrop.dark ? 0.05 : 0.1], true);
    renderer.setView(view[0], view[1], view[2]);

    // The ground, in the phone's own coordinates: lighter towards the horizon.
    const colours = (terrain && TERRAIN_COLORS[terrain.id]) || backdrop.ground;
    const ground = terrain ? mixRgba(rgba(backdrop.ground.ground), rgba(colours.ground), 0.5) : rgba(backdrop.ground.ground);
    const bands = 12;
    const groundH = field.y + field.h - horizon;
    for (let i = 0; i < bands; i++) {
      renderer.rect(field.x, horizon + (i * groundH) / bands, field.w, groundH / bands + 1, { fill: mixRgba(mixRgba(ground, WHITE, 0.12), ground, i / (bands - 1)) });
    }
    renderer.rect(field.x, horizon, field.w, 4, { fill: withAlpha(rgba(backdrop.ground.edge), 0.35) });
    const trickRoom = this.store.field().rooms.some((room) => room.id === 'Trick Room');
    if (trickRoom) this.drawTrickRoomGrid(renderer, field, horizon, now);

    let shakeX = 0;
    if (this.shake) {
      const p = (now - this.shake.start) / this.shake.duration;
      if (p >= 1) this.shake = null;
      else shakeX = Math.sin(p * QUAKE_SHAKES * 2 * Math.PI) * QUAKE_PX * (1 - p);
    }
    const baseX = renderer.originX;
    renderer.originX = baseX + shakeX;
    // The platforms, then the Pokémon on them.
    const edge = rgba(colours.edge);
    const platform = rgba(colours.platform);
    for (const slot of this.slotList) {
      const w = slot.size * (slot.own ? 1.05 : 1.1);
      const h = slot.size * (slot.own ? 0.26 : 0.24);
      renderer.rect(slot.feetX - w / 2, slot.feetY - h / 2, w, h, { fill: edge, texture: this.disc! });
      renderer.rect(slot.feetX - w / 2 + 3, slot.feetY - h / 2 + 3, w - 6, h - 6, { fill: platform, texture: this.disc! });
    }
    painter.at(null);
    this.drawMotes(renderer, field, horizon, dt, terrain?.id ?? null, now);
    for (const slot of this.slotList) this.drawPokemon(renderer, slot, now);
    this.effects.draw(renderer);
    renderer.originX = baseX;
    this.drawWeather(renderer, field, dt, weather ? (WEATHER_KIND[weather.id] ?? null) : null, now);
    if (trickRoom) {
      const pulse = 0.75 + 0.25 * Math.sin(now / 300);
      renderer.rect(field.x, field.y, field.w, field.h, { fill: [0, 0, 0, 0], stroke: withAlpha(TRICK_ROOM, pulse), border: 4 });
    }
    renderer.clip(null);
  }

  /**
   * Trick Room's twisted space behind the Pokémon, as the console's for a portrait field: a violet
   * wall of squares over the horizon and a floor in perspective under it, its lines breathing.
   */
  private drawTrickRoomGrid(renderer: GlRenderer, field: Box, horizon: number, now: number): void {
    const color = withAlpha(TRICK_ROOM, 0.3 + 0.08 * Math.sin(now / 600));
    const bottom = field.y + field.h;
    const mid = field.x + field.w / 2;
    renderer.rect(field.x, field.y, field.w, field.h, { fill: withAlpha(TRICK_ROOM, 0.1) });
    for (let x = field.x + ((field.w / 2) % TRICK_ROOM_CELL); x < field.x + field.w; x += TRICK_ROOM_CELL) renderer.rect(x - 1, field.y, 2, horizon - field.y, { fill: color });
    for (let y = horizon - TRICK_ROOM_CELL; y > field.y - TRICK_ROOM_CELL; y -= TRICK_ROOM_CELL) renderer.rect(field.x, y - 1, field.w, 2, { fill: color });
    const depth = bottom - horizon;
    for (let i = 1; i <= 8; i++) renderer.rect(field.x, horizon + depth * (i / 8) * (i / 8) - 1, field.w, 2, { fill: color });
    const vanishY = horizon - depth * 1.5;
    const narrowing = (horizon - vanishY) / (bottom - vanishY);
    for (let i = -8; i <= 8; i++) {
      const bottomX = mid + i * TRICK_ROOM_CELL * 2;
      const topX = mid + (bottomX - mid) * narrowing;
      const length = Math.hypot(bottomX - topX, bottom - horizon);
      renderer.rect((topX + bottomX) / 2 - length / 2, (horizon + bottom) / 2 - 1, length, 2, { fill: color, angle: Math.atan2(bottom - horizon, bottomX - topX) });
    }
  }

  /** A room's move (Trick Room, Wonder Room…): the field pulses twice in its colour, edge to edge. */
  private roomPulse(move: string, type: string): void {
    const box = this.box;
    const color = toId(move) === 'trickroom' ? TRICK_ROOM : effectColor(type);
    this.effects.tween(ROOM_MS, (r, p) => {
      const pulse = Math.abs(Math.sin(p * Math.PI * 2));
      r.rect(box.x, box.y, box.w, box.h, { fill: withAlpha(color, 0.45 * pulse) });
      r.rect(box.x, box.y, box.w, box.h, { fill: [0, 0, 0, 0], stroke: withAlpha(color, pulse), border: 8, softness: 1 });
    });
  }

  /** A terrain's motes, floating up from the ground. */
  private drawMotes(renderer: GlRenderer, field: Box, horizon: number, dt: number, terrain: string | null, now: number): void {
    const color = terrain ? TERRAIN_MOTES[terrain] : null;
    if (terrain !== this.terrainId) {
      this.terrainId = terrain;
      this.motes = color ? Array.from({ length: 22 }, () => this.newMote(field, horizon, true)) : [];
    }
    if (!color) return;
    for (const mote of this.motes) {
      mote.y -= mote.speed * dt;
      if (mote.y < horizon - 30) Object.assign(mote, this.newMote(field, horizon, false));
      const sway = Math.sin(now / 600 + mote.phase) * 6;
      const fade = Math.min(1, (mote.y - (horizon - 30)) / 50);
      glowDot(renderer, mote.x + sway, mote.y, mote.size, color, 0.8 * fade, true);
    }
  }

  private newMote(field: Box, horizon: number, anywhere: boolean): Mote {
    return {
      x: field.x + Math.random() * field.w,
      y: anywhere ? horizon + Math.random() * (field.y + field.h - horizon) : field.y + field.h + 10,
      speed: 16 + Math.random() * 24,
      phase: Math.random() * 10,
      size: 2.5 + Math.random() * 3,
    };
  }

  /** Rain, snow, sand, sun rays or wind across the field, as the console's (scaled to the phone). */
  private drawWeather(renderer: GlRenderer, field: Box, dt: number, kind: WeatherKind, now: number): void {
    if (kind !== this.weatherKind) {
      this.weatherKind = kind;
      this.weather = Array.from({ length: kind ? WEATHER_COUNT[kind] : 0 }, () => ({
        x: field.x + Math.random() * field.w,
        y: field.y + Math.random() * field.h,
        speed: 0.6 + Math.random() * 0.6,
        phase: Math.random() * 10,
        size: 1 + Math.random(),
      }));
    }
    const { x: left, y: top, w, h } = field;
    const t = now / 1000;
    switch (kind) {
      case 'rain':
        renderer.rect(left, top, w, h, { fill: [0.1, 0.15, 0.25, 0.14] });
        for (const drop of this.weather) {
          drop.y += 700 * drop.speed * dt;
          drop.x -= 160 * drop.speed * dt;
          if (drop.y > top + h + 20) {
            drop.y = top - 20;
            drop.x = left + Math.random() * (w + 120);
          }
          if (drop.x < left - 20) drop.x += w + 40;
          renderer.rect(drop.x - 1, drop.y - 10, 2, 18 * drop.speed, { fill: [0.85, 0.9, 1, 0.6], radius: 1, angle: 0.24 });
        }
        return;
      case 'snow':
        for (const flake of this.weather) {
          flake.y += 50 * flake.speed * dt;
          if (flake.y > top + h + 10) {
            flake.y = top - 10;
            flake.x = left + Math.random() * w;
          }
          glowDot(renderer, flake.x + Math.sin(t * 1.5 + flake.phase) * 12, flake.y, 2 * flake.size + 1, WHITE, 0.9, false);
        }
        return;
      case 'sand':
        renderer.rect(left, top, w, h, { fill: [0.85, 0.7, 0.4, 0.16] });
        for (const grain of this.weather) {
          grain.x += 300 * grain.speed * dt;
          grain.y += Math.sin(t * 3 + grain.phase) * 20 * dt;
          if (grain.x > left + w + 10) {
            grain.x = left - 10;
            grain.y = top + Math.random() * h;
          }
          renderer.rect(grain.x, grain.y, 5 * grain.size, 1.6 * grain.size, { fill: [0.7, 0.55, 0.3, 0.7], radius: grain.size });
        }
        return;
      case 'sun':
        renderer.rect(left, top, w, h, { fill: [1, 0.8, 0.4, 0.06], additive: true });
        for (let i = 0; i < 4; i++) {
          const x = left + 30 + i * (w / 3.5) + Math.sin(t * 0.6 + i * 1.7) * 14;
          const alpha = 0.1 + 0.06 * Math.sin(t * 1.3 + i);
          renderer.rect(x - 24, top - 80, 48, h + 160, { fill: [1, 0.95, 0.75, alpha], radius: 24, softness: 24, angle: 0.35, additive: true });
        }
        glowDot(renderer, left + 30, top + 20, 80, [1, 0.95, 0.7, 1], 0.5, true);
        return;
      case 'wind':
        for (const gust of this.weather) {
          gust.x += 420 * gust.speed * dt;
          if (gust.x > left + w + 120) {
            gust.x = left - 120;
            gust.y = top + Math.random() * h;
          }
          renderer.rect(gust.x, gust.y, 100, 3, { fill: [0.85, 0.92, 1, 0.45], radius: 2, softness: 2, additive: true });
        }
        return;
      default:
        return;
    }
  }

  /**
   * Tailwind, drawn for a portrait field (the console's gusts blow sideways across a wide one): streaks
   * of wind rush up the field from our side towards theirs, or down from theirs towards ours.
   */
  private tailwind(side: string): void {
    const box = this.box;
    const up = side === 'p1';
    const streaks = Array.from({ length: TAILWIND_STREAKS }, (_, i) => ({
      x: box.x + ((i * 0.618 + 0.1) % 1) * box.w,
      delay: ((i * 0.37) % 1) * 0.45,
      length: 46 + ((i * 29) % 48),
    }));
    this.effects.tween(TAILWIND_MS, (r, q) => {
      for (const streak of streaks) {
        const p = (q - streak.delay) / 0.55;
        if (p <= 0 || p >= 1) continue;
        const travel = box.h + streak.length * 2;
        const y = up ? box.y + box.h + streak.length - p * travel : box.y - streak.length * 2 + p * travel;
        const alpha = Math.sin(p * Math.PI) * 0.85;
        r.rect(streak.x + (up ? 1 : -1) * p * 24, y, 5, streak.length, { fill: [0.88, 0.94, 1, alpha], radius: 2, softness: 2, angle: up ? 0.12 : -0.12, additive: true });
      }
    });
  }

  /** The labels over the Pokémon: drawn after the boxes, so they go over everything on the field. */
  drawLabels(ctx: UiContext, now: number): void {
    this.labels = this.labels.filter((l) => l.until > now);
    const stacks = new Map<SlotKey, number>();
    for (const item of this.labels) {
      const slot = this.slotList.find((s) => s.key === item.slot);
      if (!slot) continue;
      const level = stacks.get(item.slot) ?? 0;
      stacks.set(item.slot, level + 1);
      const age = now - item.born;
      const pop = Math.min(1, age / POP_MS);
      const style = { size: 14, bold: true };
      const w = Math.min(ctx.text.measure(item.text, style), 220) + 22;
      const h = 28;
      const cx = Math.min(this.box.x + this.box.w - w / 2 - 6, Math.max(this.box.x + w / 2 + 6, slot.left + slot.size / 2));
      const headY = slot.top + slot.size * (slot.own ? 0.25 : 0.2);
      const y = headY - h - level * (h + 4) - (item.rise ? Math.min(1, age / 600) * 10 : 0);
      const k = 0.85 + 0.15 * easeOut(pop);
      const alpha = Math.min(1, (item.until - now) / 200);
      ctx.renderer.rect(cx - (w * k) / 2, y + 3, w * k, h * k, { fill: [0, 0, 0, 0.2 * alpha], radius: 14, softness: 6 });
      ctx.renderer.rect(cx - (w * k) / 2, y, w * k, h * k, { fill: withAlpha(item.fill, alpha), stroke: withAlpha(WHITE, alpha), border: 2, radius: 14 });
      label(ctx, item.text, cx, y + h / 2, style, withAlpha(item.ink, alpha), { align: 'center', maxWidth: 220 });
    }
  }

  private drawPokemon(renderer: GlRenderer, slot: PhoneSlot, now: number): void {
    const visual = this.step(slot, now);
    if (!visual) return;
    const texture = this.spriteOf(slot, now);
    if (!texture || visual.alpha <= 0.01) return;
    const x = slot.left + visual.dx;
    const y = slot.top + visual.dy;
    renderer.rect(x + slot.size * 0.22, slot.top + visual.dy + slot.size * 0.86, slot.size * 0.56, slot.size * 0.1, { fill: [0, 0, 0, 0.18 * visual.alpha], texture: this.disc! });
    renderer.rect(x, y, slot.size, slot.size, { fill: [1, 1, 1, visual.alpha], texture, uv: texture.uv ?? [0, 0, 1, 1] });
    if (visual.bright > 1.01) {
      const extra = visual.bright - 1;
      renderer.rect(x, y, slot.size, slot.size, { fill: [extra, extra, extra, visual.alpha], texture, uv: texture.uv ?? [0, 0, 1, 1], additive: true });
    }
  }

  private spriteOf(slot: PhoneSlot, now: number): Texture | null {
    const pokemon = slot.pokemon;
    if (!pokemon) return null;
    const acting = this.acting.get(slot.key);
    if (acting !== undefined && now >= acting) this.acting.delete(slot.key);
    if (pokemon.substitute && !this.acting.has(slot.key)) {
      const doll = this.sprites?.pixelArt(slot.own ? SUBSTITUTE_BACK : SUBSTITUTE_FRONT) ?? null;
      if (doll) return doll;
    }
    return this.sprites?.get(pokemon.sprite, slot.own, this.store.spriteSet()) ?? null;
  }

  private step(slot: PhoneSlot, now: number): Visual | null {
    const pokemon = slot.pokemon;
    if (!pokemon || (pokemon.fainted && !this.fainting.has(slot.key)) || this.withdrawn.has(slot.key)) return null;
    const entering = this.entering.get(slot.key);
    if (entering !== undefined) {
      if (now - entering < ENTRY_WAIT_MS) return null;
      this.entering.delete(slot.key);
    }
    const visual: Visual = { dx: 0, dy: 0, alpha: 1, bright: 1 };
    const anim = this.anims.get(slot.key);
    if (anim) {
      if (anim.start === null && (!anim.waitFor || anim.waitFor() || now - anim.asked >= IMAGE_WAIT_MS)) anim.start = now;
      const p = anim.start === null ? 0 : Math.min(1, (now - anim.start) / anim.duration);
      anim.frame(visual, p);
      if (p >= 1) {
        this.anims.delete(slot.key);
        anim.done?.();
        if ((pokemon.fainted && !this.fainting.has(slot.key)) || this.withdrawn.has(slot.key)) return null;
        Object.assign(visual, { dx: 0, dy: 0, alpha: 1, bright: 1 });
      }
    }
    return visual;
  }

  // ---------------------------------------------------------------- events (as the console's field)

  private follow<T extends { id: number; slot: SlotKey }>(
    source: () => readonly T[],
    make: (item: T) => { text: string; fill: Rgba; ms: number; rise?: boolean },
    onShown?: (item: T) => void,
  ): void {
    let lastSeen = -1;
    effect(() => {
      const items = source();
      untracked(() => {
        if (items.length === 0) {
          lastSeen = -1;
          return;
        }
        const now = performance.now();
        for (const item of items.filter((i) => i.id > lastSeen)) {
          lastSeen = item.id;
          const { text, fill, ms, rise } = make(item);
          const id = `${item.slot}-${text}`;
          this.labels = [...this.labels.filter((l) => l.id !== id), { id, slot: item.slot, text, fill, ink: WHITE, born: now, until: now + ms / this.store.speed(), rise: !!rise }];
          if (this.renderer) onShown?.(item);
        }
      });
    });
  }

  /**
   * Plays the store's latest move and field event if they're new. Run from an effect too, between
   * frames: the slots are read again first, or a send-out would be matched against the Pokémon the
   * slot held at the last frame, and the next frame (seeing a new Pokémon there) would wipe its
   * animation, the Pokémon then popping up standing in place.
   */
  private catchUp(): void {
    if (this.box.w > 0) this.slotList = this.layout(this.box);
    const action = this.store.action();
    if (action && action.id !== this.lastAction) {
      this.lastAction = action.id;
      this.syncIdents();
      if (this.renderer) this.playMove(action);
    }
    const event = this.store.fieldEvent();
    if (event && event.id !== this.lastEvent) {
      this.lastEvent = event.id;
      this.syncIdents();
      if (this.renderer) this.playEvent(event);
    }
  }

  private syncIdents(): void {
    for (const slot of this.slotList) {
      const ident = slot.pokemon?.ident ?? '';
      if (this.shownIdents.get(slot.key) === ident) continue;
      this.shownIdents.set(slot.key, ident);
      this.anims.delete(slot.key);
      this.fainting.delete(slot.key);
      this.withdrawn.delete(slot.key);
      this.acting.delete(slot.key);
      if (ident) this.entering.set(slot.key, performance.now());
      else this.entering.delete(slot.key);
    }
  }

  private animate(slot: SlotKey, ms: number, frame: SlotAnim['frame'], options: { waitFor?: () => boolean; done?: () => void } = {}): void {
    const now = performance.now();
    this.anims.set(slot, { start: options.waitFor ? null : now, asked: now, duration: ms / this.store.speed(), frame, waitFor: options.waitFor, done: options.done });
  }

  private slotData(key: SlotKey): PhoneSlot | undefined {
    return this.slotList.find((s) => s.key === key);
  }

  private sizeOf(key: SlotKey): number {
    return this.slotData(key)?.size ?? 160;
  }

  private effectPoint(key: SlotKey): EffectPoint | null {
    const slot = this.slotData(key);
    if (!slot?.pokemon) return null;
    return { x: Math.round(slot.left + slot.size / 2), y: Math.round(slot.top + slot.size * 0.55) };
  }

  private headPoint(key: SlotKey): EffectPoint | null {
    const slot = this.slotData(key);
    if (!slot?.pokemon) return null;
    return { x: Math.round(slot.left + slot.size / 2), y: Math.round(slot.top + slot.size * 0.24) };
  }

  /**
   * Whether the slot's sprite is ready, read when asked (not when the event came): the Pokémon a
   * send-out brings can reach the slot after the event, and an empty sprite would count as ready.
   */
  private pending(key: SlotKey): () => boolean {
    return () => {
      const slot = this.slotData(key);
      const sprite = slot?.pokemon?.sprite;
      return !!sprite && !!this.sprites && !this.sprites.pending(sprite, slot.own, this.store.spriteSet());
    };
  }

  private playEvent(event: FieldEvent): void {
    this.effects.speed = this.store.speed();
    const size = this.sizeOf(event.slot);
    const slot = this.slotData(event.slot);
    const k = size / 240;
    switch (event.kind) {
      case 'hit':
        this.blink(event.slot);
        return;
      case 'faint':
        this.cries.play(slot?.pokemon?.species ?? '', true);
        this.fainting.add(event.slot);
        this.animate(
          event.slot,
          FAINT_MS,
          (v, p) => {
            v.dy = FAINT_DROP_PX * p;
            v.alpha = 1 - p;
          },
          { done: () => this.fainting.delete(event.slot) },
        );
        return;
      case 'withdraw':
      case 'send-out': {
        const leaving = event.kind === 'withdraw';
        this.entering.delete(event.slot);
        const away = event.slot.startsWith('p1') ? -SWITCH_PX : SWITCH_PX;
        let burst = false;
        this.animate(
          event.slot,
          SWITCH_MS,
          (v, p) => {
            const out = leaving ? p : 1 - easeOut(p);
            v.dx = away * out;
            v.alpha = 1 - out;
            if (!leaving && !burst && p > 0.6) {
              burst = true;
              this.cries.play(slot?.pokemon?.species ?? '');
              const at = this.effectPoint(event.slot);
              if (at) {
                this.effects.burst(at, WHITE, 18, 260 * k, 8 * k, 500);
                this.effects.tween(300, (r, q) => glowDot(r, at.x, at.y, (40 + 120 * q) * k, WHITE, 0.6 * (1 - q), true));
              }
            }
            if (!leaving) v.bright = 1 + 1.5 * (1 - p);
          },
          leaving ? { done: () => this.withdrawn.add(event.slot) } : { waitFor: this.pending(event.slot) },
        );
        return;
      }
      case 'mega':
      case 'tera': {
        let started = false;
        this.animate(
          event.slot,
          MEGA_MS,
          (v, p) => {
            if (!started) {
              started = true;
              if (event.kind === 'mega') this.cries.play(slot?.pokemon?.species ?? '');
              const at = this.effectPoint(event.slot);
              if (at) {
                this.effects.burst(at, event.kind === 'tera' ? rgba('#7dd3fc') : rgba('#f0abfc'), 40, 420 * k, 9 * k, 700);
                this.effects.tween(600, (r, q) => glowDot(r, at.x, at.y, (60 + 200 * q) * k, WHITE, 0.8 * (1 - q), true));
              }
            }
            const glow = (1 - p) * (0.5 + 0.5 * Math.cos(p * 4 * Math.PI));
            v.bright = 1 + 3 * glow;
          },
          { waitFor: this.pending(event.slot) },
        );
        return;
      }
      case 'protect': {
        const at = this.effectPoint(event.slot);
        if (at) this.effects.shield(at, size);
        return;
      }
      case 'side-guard': {
        const side = event.slot.slice(0, 2);
        const points = this.slotList
          .filter((s) => s.key.startsWith(side))
          .map((s) => this.effectPoint(s.key))
          .filter((p): p is EffectPoint => !!p);
        this.effects.wall(points, size);
        return;
      }
      case 'confused': {
        const head = this.headPoint(event.slot);
        if (head) this.effects.confusion(head, size);
        this.animate(event.slot, CONFUSED_MS, (v, p) => {
          const sway = Math.sin(p * CONFUSED_SWAYS * 2 * Math.PI) * (1 - p * 0.6);
          v.dx = sway * CONFUSED_SWAY_PX;
          v.dy = Math.abs(sway) * CONFUSED_DIP_PX;
        });
        return;
      }
      case 'confusion-hit': {
        const at = this.effectPoint(event.slot);
        if (at) this.effects.impact(at, 'normal', size);
        this.blink(event.slot, true);
        return;
      }
      case 'substitute':
      case 'substitute-end': {
        this.acting.delete(event.slot);
        const at = this.effectPoint(event.slot);
        if (at) this.effects.puff(at, size);
        return;
      }
      case 'confusion-end': {
        const head = this.headPoint(event.slot);
        if (head) this.effects.confusionEnd(head, size);
        return;
      }
      case 'berry': {
        if (!slot?.pokemon || slot.pokemon.fainted) return;
        const facing = event.slot.startsWith('p1') ? 1 : -1;
        const at = { x: Math.round(slot.left + slot.size / 2 + facing * slot.size * BERRY_REACH), y: Math.round(slot.top + slot.size * BERRY_HEIGHT) };
        this.effects.berry(at, facing, size, event.item ?? '', () => {
          this.audio.play('eat');
          this.animate(event.slot, BERRY_DIP_MS, (v, p) => (v.dy = Math.sin(p * Math.PI) * BERRY_DIP_PX));
        });
        return;
      }
    }
  }

  private playMove(action: MoveAction): void {
    const effects = this.effects;
    effects.speed = this.store.speed();
    this.hitEffectiveness = action.effectiveness;
    this.audio.play(action.category === 'Physical' ? 'physical' : action.category === 'Special' ? 'special' : 'status');
    const size = this.sizeOf(action.attacker);
    const sizeAt = (slot: SlotKey) => this.sizeOf(slot);
    if (this.slotData(action.attacker)?.pokemon?.substitute) {
      const at = this.effectPoint(action.attacker);
      if (at) {
        effects.puff(at, size);
        effects.later(SUBSTITUTE_ACT_MS, () => {
          if (this.slotData(action.attacker)?.pokemon?.substitute) effects.puff(at, size);
        });
      }
      this.acting.set(action.attacker, performance.now() + SUBSTITUTE_ACT_MS / this.store.speed());
    }
    const signature = signatureMove(action.move);
    const stage = signature ? this.moveStage(action) : null;
    if (signature && stage) {
      signature(stage);
      return;
    }
    const pattern = movePattern(action.move);
    const drainTo = drains(action.move) ? this.effectPoint(action.attacker) : null;
    const drain = (slot: SlotKey, at: EffectPoint): void => {
      if (drainTo) drainLights(effects, at, drainTo, sizeAt(slot), () => this.glow(action.attacker));
    };
    const aimed = pattern === 'beam' || pattern === 'wave' || pattern === 'erupt' || pattern === 'psywave' ? pattern : null;
    if (action.category === 'Special' || aimed) {
      this.glow(action.attacker);
      const from = this.effectPoint(action.attacker);
      const slots = new Set([...action.targets.filter((t) => t !== action.attacker), ...action.hits]);
      const targets: EffectTarget[] = [...slots].flatMap((slot) => {
        const at = this.effectPoint(slot);
        return at ? [{ slot, at, hit: action.hits.includes(slot) }] : [];
      });
      if (from) {
        effects.projectiles(
          from,
          targets,
          action.type,
          size,
          (target) => {
            if (!target.hit) return;
            this.blink(target.slot, pattern === 'psywave');
            drain(target.slot, target.at);
          },
          aimed ?? 'orb',
        );
      } else {
        action.hits.forEach((slot) => this.blink(slot));
      }
      return;
    }
    if (pattern === 'room') this.roomPulse(action.move, action.type);
    if (pattern === 'tailwind') this.tailwind(action.attacker.slice(0, 2));
    this.lunge(
      action,
      () => {
        if (action.category === 'Status' && pattern !== 'guard' && pattern !== 'room' && pattern !== 'tailwind') {
          for (const slot of action.targets.length > 0 ? action.targets : [action.attacker]) {
            const at = this.effectPoint(slot);
            if (at) effects.aura(at, action.type, sizeAt(slot));
          }
        }
        if (pattern === 'quake') {
          this.shakeField(QUAKE_MS);
          const shaken = [...new Set([...action.targets, ...action.hits])].filter((slot) => slot !== action.attacker);
          effects.dust(shaken.map((slot) => this.effectPoint(slot)).filter((p): p is EffectPoint => !!p), size);
          for (const slot of action.hits) {
            this.blink(slot);
            const at = this.effectPoint(slot);
            if (at) effects.impact(at, action.type, sizeAt(slot), true);
          }
          return;
        }
        if (pattern === 'rocks') {
          for (const slot of new Set([...action.targets.filter((t) => t !== action.attacker), ...action.hits])) {
            const at = this.effectPoint(slot);
            const hit = action.hits.includes(slot);
            if (at) effects.rocks(at, hit, sizeAt(slot), () => this.blink(slot));
            else if (hit) this.blink(slot);
          }
          return;
        }
        for (const slot of action.hits) {
          const at = this.effectPoint(slot);
          if (!at) this.blink(slot);
          else if (pattern === 'flurry') effects.flurry(at, action.type, sizeAt(slot), () => this.blink(slot));
          else if (pattern === 'clap') effects.clap(at, action.type, sizeAt(slot), () => this.blink(slot, true));
          else if (pattern === 'bite') {
            contactMark(effects, pattern, at, sizeAt(slot), action.type);
            effects.later(BITE_SNAP_MS, () => {
              this.blink(slot, true);
              effects.impact(at, action.type, sizeAt(slot));
            });
          } else {
            this.blink(slot, pattern === 'slam');
            effects.impact(at, action.type, sizeAt(slot) * (pattern === 'slam' ? SLAM_HIT : 1));
            if (isContactMark(pattern)) contactMark(effects, pattern, at, sizeAt(slot), action.type);
          }
          if (at) drain(slot, at);
        }
        if (pattern === 'slam' && action.hits.length > 0) this.shakeField(SLAM_SHAKE_MS);
      },
      pattern === 'rush' ? 'rush' : pattern === 'quake' ? 'hop' : pattern === 'slam' ? 'slam' : 'lunge',
    );
  }

  private moveStage(action: MoveAction): MoveStage | null {
    const user = this.actor(action.attacker);
    if (!user) return null;
    const side = action.attacker.slice(0, 2);
    const actors = this.slotList.map((s) => this.actor(s.key)).filter((a): a is StageActor => !!a);
    const targets = [...new Set([...action.targets.filter((t) => t !== action.attacker), ...action.hits])]
      .map((slot) => this.actor(slot))
      .filter((a): a is StageActor => !!a)
      .map((a): StageTarget => ({ ...a, hit: action.hits.includes(a.slot) }));
    return {
      fx: this.effects,
      move: action.move,
      type: action.type,
      user,
      targets,
      allies: actors.filter((a) => a.slot.startsWith(side)),
      foes: actors.filter((a) => !a.slot.startsWith(side)),
      hit: (target, shake = false) => {
        if (target.hit) this.blink(target.slot, shake);
      },
      animate: (slot, ms, frame) => this.animate(slot, ms, frame),
      lunge: (contact, style = 'lunge') => this.lunge(action, contact, style),
      glow: (slot) => this.glow(slot),
      shake: (ms) => this.shakeField(ms),
      sound: (id) => this.audio.play(id),
    };
  }

  private actor(key: SlotKey): StageActor | null {
    const data = this.slotData(key);
    if (!data?.pokemon || data.pokemon.fainted) return null;
    const x = Math.round(data.left + data.size / 2);
    return {
      slot: key,
      at: { x, y: Math.round(data.top + data.size * 0.55) },
      head: { x, y: Math.round(data.top + data.size * 0.24) },
      feet: { x, y: Math.round(data.top + data.size * 0.92) },
      size: data.size,
      k: data.size / 240,
    };
  }

  private shakeField(ms: number): void {
    this.shake = { start: performance.now(), duration: ms / this.store.speed() };
  }

  private lunge(action: MoveAction, contact: () => void, style: LungeStyle): void {
    const from = this.slotData(action.attacker);
    if (!from) return;
    const targets = action.targets
      .filter((t) => t !== action.attacker)
      .map((t) => this.slotData(t))
      .filter((t): t is PhoneSlot => !!t);
    let dx = 0;
    let dy = -HOP_PX;
    const slam = style === 'slam';
    if (targets.length > 0 && style !== 'hop') {
      const x = targets.reduce((sum, t) => sum + t.left + t.size / 2, 0) / targets.length - (from.left + from.size / 2);
      const y = targets.reduce((sum, t) => sum + t.top + t.size / 2, 0) / targets.length - (from.top + from.size / 2);
      const length = Math.hypot(x, y) || 1;
      const distance = slam ? Math.max(SLAM_MIN_PX, Math.min(SLAM_MAX_PX, length * SLAM_SHARE)) : Math.max(LUNGE_MIN_PX, Math.min(LUNGE_MAX_PX, length * LUNGE_SHARE));
      dx = (x / length) * distance;
      dy = (y / length) * distance;
    }
    const ms = style === 'rush' ? RUSH_MS : slam ? SLAM_MS : LUNGE_MS;
    if (style === 'rush') {
      const at = this.effectPoint(action.attacker);
      if (at) this.effects.trail((p) => ({ x: at.x + dx * outAndBack(p), y: at.y + dy * outAndBack(p) }), action.type, from.size, ms);
    }
    let struck = false;
    this.animate(action.attacker, ms, (v, p) => {
      const amount = easeOut(outAndBack(p));
      v.dx = dx * amount;
      v.dy = dy * amount;
      if (!struck && p >= 0.5) {
        struck = true;
        contact();
      }
    });
  }

  private blink(slot: SlotKey, shake = false): void {
    const effectiveness = this.hitEffectiveness[slot];
    this.audio.play(effectiveness === 'super' ? 'hitSuper' : effectiveness === 'resisted' ? 'hitWeak' : 'hit');
    this.animate(slot, BLINK_MS, (v, p) => {
      const phase = Math.min(BLINKS - 1, Math.floor(p * BLINKS));
      v.alpha = p < 1 && phase % 2 === 0 ? 0.2 : 1;
      v.bright = 1 + 1.2 * (1 - p) * (p < 0.15 ? 1 : 0);
      if (shake) v.dx = Math.sin(p * SHAKES * 2 * Math.PI) * SHAKE_PX * (1 - p);
    });
  }

  private glow(slot: SlotKey): void {
    this.animate(slot, GLOW_MS, (v, p) => (v.bright = 1 + 0.9 * outAndBack(p)));
  }
}

