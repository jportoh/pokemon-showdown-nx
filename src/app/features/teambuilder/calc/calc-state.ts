import { Service, signal } from '@angular/core';
import { CalcField, CalcSide } from './damage-calc';
import { toId } from '@shared/utils/to-id';
import { RivalSet } from './rival-sets';

/** Who hits whom: your Pokémon the rival, or the rival yours. */
export type CalcMode = 'attack' | 'defend';

export function freshSide(): CalcSide {
  return { reflect: false, lightScreen: false, auroraVeil: false, friendGuard: false, helpingHand: false, tailwind: false, boosts: { atk: 0, spa: 0, def: 0, spd: 0, spe: 0 }, hp: 100 };
}

/** Doubles for VGC, Singles for Battle Stadium Singles. */
export function freshField(format: string): CalcField {
  return { doubles: format.includes('vgc'), weather: 'auto', terrain: 'auto', crit: false, trickRoom: false, yours: freshSide(), rival: freshSide(), variants: {} };
}

/**
 * The Calcs tab's choices, kept while the teambuilder is open: the rival and its set, who attacks,
 * and the field. They stay when you switch tabs or Pokémon, so the same rival can be checked against
 * the whole team.
 */
@Service()
export class CalcState {
  readonly rival = signal<RivalSet | null>(null);
  /** The set you edited for each species (by ID), kept while the teambuilder is open. */
  readonly customs = signal<Readonly<Record<string, RivalSet>>>({});
  readonly mode = signal<CalcMode>('attack');
  /** Null until the tab first opens on a team (its format says Doubles or Singles). */
  readonly field = signal<CalcField | null>(null);

  /** The field for a team of `format`, made the first time. */
  fieldFor(format: string): CalcField {
    let field = this.field();
    if (!field) {
      field = freshField(format);
      this.field.set(field);
    }
    return field;
  }

  /** The rival as you edited it: it becomes the rival and its species' edited set. */
  setCustom(set: RivalSet): void {
    this.customs.update((customs) => ({ ...customs, [toId(set.species)]: set }));
    this.rival.set(set);
  }

  /** The field as it starts, keeping the formes and the moves' variants chosen (they're the Pokémon's, not the field's). */
  reset(format: string): void {
    const field = this.field();
    const fresh = freshField(format);
    this.field.set(field ? { ...fresh, yours: { ...fresh.yours, forme: field.yours.forme }, rival: { ...fresh.rival, forme: field.rival.forme }, variants: field.variants } : fresh);
  }

  /** The forme chosen for your Pokémon or the rival (CalcSide.forme). */
  forme(side: 'yours' | 'rival'): string | undefined {
    return this.field()?.[side].forme;
  }

  setForme(side: 'yours' | 'rival', format: string, forme: string): void {
    this.fieldFor(format);
    this.update((field) => ({ ...field, [side]: { ...field[side], forme } }));
  }

  /** A variable move's variant (moveVariants), by its index. */
  setVariant(move: string, index: number): void {
    this.update((field) => ({ ...field, variants: { ...field.variants, [toId(move)]: index } }));
  }

  update(change: (field: CalcField) => CalcField): void {
    const field = this.field();
    if (field) this.field.set(change(field));
  }
}
