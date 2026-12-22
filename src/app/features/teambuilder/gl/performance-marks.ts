import { Rgba, rgba } from '@core/gl/gl-renderer';
import type { UiContext } from '@core/gl/ui/retro-kit';
import type { Tally } from '@features/tracking/data/team-stats';
import type { BattleOutcome } from '@features/tracking/models/tracking';

/** The results' colours, green and red as the replays' pills (lighter over dark panels); a letter or a number always goes with them. */
const RESULT_FILL: Readonly<Record<'light' | 'dark', Readonly<Record<BattleOutcome, Rgba>>>> = {
  light: { win: rgba('#1e7b3c'), loss: rgba('#a3271f'), tie: rgba('#5b5b58') },
  dark: { win: rgba('#43b26d'), loss: rgba('#ea6a5e'), tie: rgba('#9ca3af') },
};

export const resultFill = (ctx: UiContext, outcome: BattleOutcome): Rgba => RESULT_FILL[ctx.palette.appearance][outcome];

export const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** "12–8", with ties only when there are ("12–8–1"). */
export const score = ({ wins, losses, ties }: Tally): string => `${wins}–${losses}${ties > 0 ? `–${ties}` : ''}`;
