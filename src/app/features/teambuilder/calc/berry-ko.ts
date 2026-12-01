import type { Field, Move, Pokemon, Result } from '@smogon/calc';

/** How many hits it takes, as @smogon/calc's kochance() says it. */
export interface KoChance {
  n: number;
  chance: number | undefined;
  text: string;
}

/** The turns looked ahead, as the library does. */
const MAX_TURNS = 9;
/** Moves that take the berry away before it can be eaten. */
const BERRY_TAKERS = ['Knock Off', 'Bug Bite', 'Pluck', 'Incinerate'];
const TRAPPING = ['Bind', 'Clamp', 'Fire Spin', 'Infestation', 'Magma Storm', 'Sand Tomb', 'Thunder Cage', 'Whirlpool', 'Wrap'];
/** A chance this close to 1 is a rounding away from sure. */
const SURE = 1 - 1e-9;

/**
 * The KO chance on a target holding a berry that heals it at half its HP (Sitrus, Oran), which the
 * library leaves out: every roll of every hit followed over the HP it leaves, the berry eaten once, as
 * soon as a hit (or the end of a turn) leaves the target alive at half or less, with the end of turn's
 * damage and recovery as the library counts them. Null when there's no berry to eat: the library's
 * answer stands.
 */
export function berryKoChance(result: Result, attacker: Pokemon, target: Pokemon, move: Move, field: Field): KoChance | null {
  const heal = berryHeal(attacker, target, move);
  const maxHp = target.maxHP();
  // At half or less already, it was eaten on the way there.
  if (heal === 0 || target.curHP() * 2 <= maxHp) return null;
  const hits = hitRolls(result.damage);
  const end = endOfTurn(attacker, target, move, field);

  // The chance of each HP left: its berry still held (at `hp`), or eaten (at `hp + size`).
  const size = maxHp + 1;
  let states = new Float64Array(size * 2);
  states[target.curHP()] = 1;
  let ate = false;
  /** The state an HP change leads to; -1 for a KO. */
  const after = (state: number, change: number): number => {
    const eaten = state >= size;
    const hp = Math.min(maxHp, (eaten ? state - size : state) + change);
    if (hp <= 0) return -1;
    if (eaten) return hp + size;
    if (hp * 2 > maxHp) return hp;
    ate = true;
    return Math.min(maxHp, hp + heal) + size;
  };

  let ko = 0;
  for (let turn = 1; turn <= MAX_TURNS; turn++) {
    for (const rolls of hits) {
      const next = new Float64Array(size * 2);
      for (let state = 1; state < states.length; state++) {
        if (states[state] === 0) continue;
        for (const [damage, chance] of rolls) {
          const to = after(state, -damage);
          if (to < 0) ko += states[state] * chance;
          else next[to] += states[state] * chance;
        }
      }
      states = next;
    }
    const koByHits = ko;
    // Recovery can't bring down what's left, only damage can.
    if (end.change !== 0) {
      const next = new Float64Array(size * 2);
      for (let state = 1; state < states.length; state++) {
        if (states[state] === 0) continue;
        const to = after(state, end.change);
        if (to < 0) ko += states[state];
        else next[to] += states[state];
      }
      states = next;
    }
    if (ko <= 0) continue;
    const texts = [...(ate && (turn > 1 || hits.length > 1) ? [`${target.item} recovery`] : []), ...(turn > 1 || ko > koByHits ? end.texts : [])];
    const sure = ko >= SURE;
    const how = sure ? 'guaranteed' : `${Math.max(1, Math.min(999, Math.round(ko * 1000))) / 10}% chance to`;
    return { n: turn, chance: sure ? 1 : ko, text: `${how} ${turn === 1 ? 'OHKO' : `${turn}HKO`}${texts.length ? ` after ${list(texts)}` : ''}` };
  }
  return { n: 0, chance: 0, text: '' };
}

/** What eating its berry heals the target: 0 without one, or when it can't eat it against this move. */
function berryHeal(attacker: Pokemon, target: Pokemon, move: Move): number {
  const maxHp = target.maxHP();
  const base = target.hasItem('Sitrus Berry') ? Math.floor(maxHp / 4) : target.hasItem('Oran Berry') ? 10 : 0;
  if (base === 0 || target.hasAbility('Klutz')) return 0;
  if (attacker.hasAbility('Unnerve', 'As One (Glastrier)', 'As One (Spectrier)')) return 0;
  if (move.named(...BERRY_TAKERS) && !target.hasAbility('Sticky Hold')) return 0;
  if (healBlocked(attacker, target, move)) return 0;
  return base * (target.hasAbility('Ripen') ? 2 : 1) + (target.hasAbility('Cheek Pouch') ? Math.floor(maxHp / 3) : 0);
}

/** Psychic Noise stops the target from healing. */
function healBlocked(attacker: Pokemon, target: Pokemon, move: Move): boolean {
  return move.named('Psychic Noise') && !(attacker.hasAbility('Sheer Force') || target.hasItem('Covert Cloak') || target.hasAbility('Shield Dust', 'Aroma Veil'));
}

/** Each hit's rolls, the equal ones together: the damage and its chance. */
function hitRolls(damage: Result['damage']): (readonly [number, number])[][] {
  if (typeof damage === 'number') return [[[damage, 1]]];
  // One hit's sixteen rolls; or a list per hit; or (two hits of fixed damage) a number per hit.
  const hits = typeof damage[0] !== 'number' ? (damage as number[][]) : damage.length >= 16 ? [damage as number[]] : (damage as number[]).map((hit) => [hit]);
  return hits.map((rolls) => {
    const chances = new Map<number, number>();
    for (const roll of rolls) chances.set(roll, (chances.get(roll) ?? 0) + 1 / rolls.length);
    return [...chances];
  });
}

/** The end of a turn, as the library counts it, for what the Calcs tab's field can have. */
function endOfTurn(attacker: Pokemon, target: Pokemon, move: Move, field: Field): { change: number; texts: string[] } {
  const maxHp = target.maxHP();
  const heals = !healBlocked(attacker, target, move);
  const guarded = target.hasAbility('Magic Guard');
  const texts: string[] = [];
  let change = 0;
  const add = (by: number, text: string): void => {
    change += by;
    texts.push(text);
  };
  if (field.hasWeather('Sun')) {
    if (target.hasAbility('Dry Skin', 'Solar Power')) add(-Math.floor(maxHp / 8), `${target.ability} damage`);
  } else if (field.hasWeather('Rain')) {
    if (heals && target.hasAbility('Dry Skin')) add(Math.floor(maxHp / 8), 'Dry Skin recovery');
    else if (heals && target.hasAbility('Rain Dish')) add(Math.floor(maxHp / 16), 'Rain Dish recovery');
  } else if (field.hasWeather('Sand')) {
    const safe = guarded || target.hasType('Rock', 'Ground', 'Steel') || target.hasAbility('Overcoat', 'Sand Force', 'Sand Rush', 'Sand Veil');
    if (!safe) add(-Math.floor(maxHp / 16), 'sandstorm damage');
  } else if (field.hasWeather('Snow') && heals && target.hasAbility('Ice Body')) add(Math.floor(maxHp / 16), 'Ice Body recovery');
  if (heals && field.hasTerrain('Grassy') && !target.hasType('Flying') && !target.hasAbility('Levitate', 'Eelevate')) {
    add(Math.floor(maxHp / 16), 'Grassy Terrain recovery');
  }
  if (!guarded && move.named(...TRAPPING)) add(-Math.floor(maxHp / (attacker.hasItem('Binding Band') ? 6 : 8)), 'trapping damage');
  return { change, texts };
}

/** "a", "a and b", "a, b, and c" */
function list(texts: readonly string[]): string {
  if (texts.length < 3) return texts.join(' and ');
  return `${texts.slice(0, -1).join(', ')}, and ${texts[texts.length - 1]}`;
}
