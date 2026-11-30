/**
 * The bot's levels, weakest first: each searches a number of positions (its budget) and was rated by playing the
 * levels against each other and a random mover (`docs/ladder.md`). The ratings compare the levels of one game
 * only. `DEFAULT_LEVEL` plays as the bot always has.
 */
export const LEVELS = [
  { budget: 380, rating: 985 },
  { budget: 1500, rating: 1184 },
  { budget: 6000, rating: 1374 },
  { budget: 24000, rating: 1516 },
  { budget: 96000, rating: 1595 },
] as const;

export const DEFAULT_LEVEL = 4;

/** The budget of a level; a level outside the range is the nearest one. */
export const budgetOf = (level: number): number => LEVELS[Math.min(LEVELS.length, Math.max(1, Math.round(level))) - 1].budget;
