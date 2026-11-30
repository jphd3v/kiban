/**
 * A bot that plays like one player, learned from that player's own games. Each game says how to list
 * the turns a position allows, describe one as numbers, and value it the way its search bot does; this
 * rebuilds every decision of the player in their kept games, fits the policy of `policy.ts` to them and
 * plays from it. The value of a turn is one of the features, so its weight sets how sound the bot plays
 * and the style weights how it plays.
 */
import { chooseIndex, likeliest, probabilities, seededRandom, train, type Decision, type Features } from './policy';

/** The most decisions the bot learns from: more costs time on a phone and adds little. */
export const MAX_DECISIONS = 400;
/** The newest games it draws them from; with more moves than the cap, every few moves of them are taken, so each game still counts. */
export const MAX_GAMES = 60;

/** What a game gives for the bot to learn it. */
export interface Learnable<T, G> {
  newGame: () => G;
  play: (game: G, turn: T) => { ok: true; state: G } | { ok: false };
  /** The colour to move. */
  toPlay: (game: G) => string;
  turns: (game: G) => T[];
  /** The turn described as numbers of about the same size; the same count every time. */
  style: (game: G, turn: T) => number[];
  /** What the game's own bot thinks of the turn, in points for the player making it. */
  value: (game: G, turn: T) => number;
  /** The turn a kept move was; null for a move that is no turn, a resignation. */
  turnOf: (move: unknown) => T | null;
}

/** The part of a kept game that teaches. */
export interface Lesson {
  /** The player's colour. */
  you: string;
  moves: readonly unknown[];
  moveTimes?: readonly number[];
}

/** What the player's own bot had to learn from when its game began: the player's moves it took, from how many of their games, of how many they had. */
export interface OwnLearned {
  decisions: number;
  games: number;
  available: number;
}

/** The learned bot: the weights, how many decisions they come from, and how long the player takes over one. */
export interface OwnModel {
  weights: number[];
  decisions: number;
  /** The player's usual time per move in ms, or null when too few moves were timed. */
  thinkMs: number | null;
}

/**
 * Where the weights start and fall back to: no style, and a clear liking for the turns the game's own bot
 * values most. With few of the player's decisions the bot plays soundly, and each decision moves it toward them.
 */
const PRIOR_GAP = 4;
const PRIOR_BEST = 2;
/** Evidence the prior counts for, in decisions: the pull toward it is this over the number of decisions. */
const PRIOR_WEIGHT = 5;

function prior<T, G>(l: Learnable<T, G>): number[] {
  const game = l.newGame();
  const styles = l.style(game, l.turns(game)[0]).length;
  return [...new Array<number>(styles).fill(0), PRIOR_GAP, PRIOR_BEST];
}

const key = (turn: unknown) => JSON.stringify(turn);
/** A time between moves longer than this is the app in the background, not thought. */
const MAX_THINK_MS = 120_000;
const MIN_TIMED = 5;

/** The style numbers with the value as two more: how far below the best turn it is, and whether it is the best. */
export function withValues(style: readonly Features[], values: readonly number[]): Features[] {
  const best = Math.max(...values);
  const spread = best - Math.min(...values) || 1;
  return style.map((s, i) => [...s, (values[i] - best) / spread, values[i] === best ? 1 : 0]);
}

/**
 * The positions of the player's game where they chose among several turns, and how long each took: every
 * `every`th of their moves, the first one included. A turn outside the candidates the game lists teaches
 * nothing, and the game goes on from it.
 */
export function lessonDecisions<T, G>(l: Learnable<T, G>, lesson: Lesson, every = 1): { decisions: Decision[]; thinks: number[] } {
  const decisions: Decision[] = [];
  const thinks: number[] = [];
  let game = l.newGame();
  let mine = 0;
  for (let i = 0; i < lesson.moves.length; i++) {
    const turn = l.turnOf(lesson.moves[i]);
    if (turn === null) break;
    if (l.toPlay(game) === lesson.you) {
      const sampled = mine++ % every === 0;
      const turns = sampled ? l.turns(game) : [];
      const chosen = turns.findIndex((t) => key(t) === key(turn));
      const t = lesson.moveTimes;
      if (t && i > 0 && t.length === lesson.moves.length) {
        const gap = t[i] - t[i - 1];
        if (gap > 0 && gap <= MAX_THINK_MS) thinks.push(gap);
      }
      if (sampled && chosen >= 0 && turns.length > 1) {
        decisions.push({
          candidates: withValues(
            turns.map((x) => l.style(game, x)),
            turns.map((x) => l.value(game, x)),
          ),
          chosen,
        });
      }
    }
    const r = l.play(game, turn);
    if (!r.ok) break;
    game = r.state;
  }
  return { decisions, thinks };
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/** How many moves the player made in a game: those their colour was to play. */
function movesIn<T, G>(l: Learnable<T, G>, lesson: Lesson): number {
  let game = l.newGame();
  let n = 0;
  for (const m of lesson.moves) {
    const turn = l.turnOf(m);
    if (turn === null) break;
    if (l.toPlay(game) === lesson.you) n++;
    const r = l.play(game, turn);
    if (!r.ok) break;
    game = r.state;
  }
  return n;
}

/**
 * The games the bot learns from, newest first, and how many of the player's moves to skip between those it
 * takes: none while they fit in `budget`.
 */
function plan<T, G>(l: Learnable<T, G>, lessons: readonly Lesson[], budget: number) {
  const used = lessons.slice(-MAX_GAMES).reverse();
  const moves = used.map((lesson) => movesIn(l, lesson));
  const every = Math.max(1, Math.ceil(moves.reduce((n, m) => n + m, 0) / budget));
  return { used, every, taken: moves.reduce((n, m) => n + Math.ceil(m / every), 0) };
}

/** The decisions and think times of the newest games, spread over them up to `limit` decisions. */
function recent<T, G>(l: Learnable<T, G>, lessons: readonly Lesson[], limit: number) {
  const { used, every } = plan(l, lessons, limit);
  const decisions: Decision[] = [];
  const thinks: number[] = [];
  for (const lesson of used) {
    const d = lessonDecisions(l, lesson, every);
    decisions.push(...d.decisions);
    thinks.push(...d.thinks);
  }
  return { decisions: decisions.slice(0, limit), thinks };
}

/** The bot learned from the player's games, the newest of them first. */
export function learnFrom<T, G>(l: Learnable<T, G>, lessons: readonly Lesson[]): OwnModel {
  const { decisions, thinks } = recent(l, lessons, MAX_DECISIONS);
  const start = prior(l);
  const l2 = Math.max(0.01, PRIOR_WEIGHT / Math.max(decisions.length, 1));
  return {
    weights: train(decisions, start.length, { prior: start, l2 }),
    decisions: decisions.length,
    thinkMs: thinks.length >= MIN_TIMED ? median(thinks) : null,
  };
}

/** How many of the player's moves the bot learns from, from how many of their games, of how many there are. */
export function countLearned<T, G>(l: Learnable<T, G>, lessons: readonly Lesson[]): { decisions: number; games: number; total: number } {
  const { used, taken } = plan(l, lessons, MAX_DECISIONS);
  return { decisions: Math.min(taken, MAX_DECISIONS), games: used.length, total: lessons.length };
}

/**
 * The turn the bot plays in `game`: the one the player would most likely play when `steady`, otherwise one drawn
 * by their likings, the same for a seed. No turn is ruled out: how often it plays a poor one is what it learned,
 * so a player who plays poor moves gets a bot that does, and with little learned the prior keeps it sound.
 */
export function ownTurn<T, G>(l: Learnable<T, G>, model: OwnModel, game: G, seed: number, steady = false): T {
  const turns = l.turns(game);
  const rows = withValues(
    turns.map((x) => l.style(game, x)),
    turns.map((x) => l.value(game, x)),
  );
  return turns[steady ? likeliest(model.weights, rows) : chooseIndex(model.weights, rows, seededRandom(seed))];
}

/** How well the bot knows the player, on games it has not learned from. */
export interface OwnFit {
  /** The player's decisions it was tried on. */
  tested: number;
  /** The share of the time the bot, learned from the games before them, would play the move the player played. */
  own: number;
  /** The same for the bot before it has learned anything. */
  start: number;
}

const FIT_MIN_TEST = 15;
const FIT_MIN_TRAIN = 30;
const FIT_MAX_TEST = 50;
/** Decisions rebuilt to measure with: enough to try the bot on and to teach it, and quick on a phone. */
export const FIT_BUDGET = 200;

/**
 * The share of the time a bot with these weights plays the move the player played, over their decisions: the
 * chance it draws it, or, when `steady`, whether it is the one it plays.
 */
export function pickRate(weights: readonly number[], decisions: readonly Decision[], steady = false): number {
  let sum = 0;
  for (const d of decisions)
    sum += steady ? (likeliest(weights, d.candidates) === d.chosen ? 1 : 0) : probabilities(weights, d.candidates)[d.chosen];
  return sum / decisions.length;
}

/**
 * Tries the bot on the newest of the player's games and teaches it with those before them, as it would have
 * been when they played: the games, newest first, each with its decisions. Null when either part is too small.
 */
export function measureFit(games: readonly (readonly Decision[])[], size: number, prior: readonly number[], steady = false): OwnFit | null {
  const total = games.reduce((n, g) => n + g.length, 0);
  const want = Math.min(FIT_MAX_TEST, Math.max(FIT_MIN_TEST, Math.floor(total / 4)));
  const test: Decision[] = [];
  let at = 0;
  while (at < games.length && test.length < want) test.push(...games[at++]);
  const older = games.slice(at).flat().slice(0, MAX_DECISIONS);
  if (test.length < FIT_MIN_TEST || older.length < FIT_MIN_TRAIN) return null;
  const weights = train(older, size, { prior, l2: Math.max(0.01, PRIOR_WEIGHT / older.length) });
  return { tested: test.length, own: pickRate(weights, test, steady), start: pickRate(prior, test, steady) };
}

/** How well a game's own bot knows the player, from their lessons, oldest first. */
export function fitQuality<T, G>(l: Learnable<T, G>, lessons: readonly Lesson[], steady = false): OwnFit | null {
  const { used, every } = plan(l, lessons, FIT_BUDGET);
  const start = prior(l);
  return measureFit(
    used.map((lesson) => lessonDecisions(l, lesson, every).decisions),
    start.length,
    start,
    steady,
  );
}
