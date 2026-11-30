/**
 * The bot's levels, weakest first: each searches a number of positions (its budget) and was rated by playing the
 * levels against each other and a random mover (`docs/ladder.md`). The ratings compare the levels of one game
 * only. `DEFAULT_LEVEL` plays as the bot always has.
 */
export const LEVELS = [
  { budget: 310, rating: 894 },
  { budget: 1250, rating: 984 },
  { budget: 5000, rating: 1195 },
  { budget: 20000, rating: 1393 },
  { budget: 40000, rating: 1500 },
] as const;

export const DEFAULT_LEVEL = 4;

/** The budget of a level; a level outside the range is the nearest one. */
export const budgetOf = (level: number): number => LEVELS[Math.min(LEVELS.length, Math.max(1, Math.round(level))) - 1].budget;
