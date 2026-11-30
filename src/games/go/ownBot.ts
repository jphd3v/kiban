/**
 * The player's own bot for Go: the network's moves, nudged toward how the player plays. The network is read at
 * the positions of the player's recorded games, the weights of `src/go/style.ts` are fitted to their moves and
 * the bot then draws among the network's likeliest moves by them. Nothing is stored: the weights are made
 * when wanted and kept in memory until a game ends.
 */
import { BOT_NET, evaluateNet, HUMAN_NET, humanNetAvailable } from '../../../modules/go-net';
import { isNewer, startPosition, type FinishedGame } from '../../go/finished';
import { humanMeta, humanStyleAt } from '../../go/human';
import type { BotNet } from '../../go/rating';
import { BOT_LEVELS, type BotLevel } from '../../go/session';
import { encode, read, type AiDecision, type NetReading } from '../../go/katago';
import { replayMove } from '../../go/replay';
import { RULES_VERSION, type Color, type GameState } from '../../go/rules';
import { PASS } from '../../go/saved';
import { candidateFeatures, decisionAt, FEATURES, lastPoint, playable, PRIOR } from '../../go/style';
import { MAX_GAMES, measureFit, type OwnFit } from '../../learn/own';
import { chooseIndex, likeliest, seededRandom, train, type Decision } from '../../learn/policy';
import { ownBotOptions } from '../../results/ownBot';
import { listed } from './history';
import { loadFinished, loadHistoryHolder } from './prefs';

/** The most recent decisions the bot learns from: each takes one run of the network. */
export const MAX_DECISIONS = 120;
/** Evidence the starting weights count for, in decisions. */
const PRIOR_WEIGHT = 5;

export interface GoOwnModel {
  weights: number[];
  decisions: number;
}

/** The games on a board of `size` that teach, newest first: the player's own, finished, under today's rules. */
export function lessonsFor(size: number): FinishedGame[] {
  return listed(loadFinished(), loadHistoryHolder()).flatMap(({ game }) =>
    !isNewer(game) && game.core.size === size && game.core.rules === RULES_VERSION && game.meta.you ? [game] : [],
  );
}

/** The positions of a game where the player moved, every `every`th of them, and the move they played (null for a pass). */
function* decisionsOf(game: FinishedGame, every = 1): Generator<{ state: GameState; played: number | null }> {
  const you = game.meta.you as Color;
  let state = startPosition(game.core);
  let mine = 0;
  for (const m of game.core.moves) {
    const move = m === PASS ? ({ kind: 'pass' } as const) : ({ kind: 'play', point: m } as const);
    if (state.toPlay === you && mine++ % every === 0) yield { state, played: m === PASS ? null : m };
    const r = replayMove(state, move);
    if (!r.ok) return;
    state = r.state;
  }
}

/** How many moves the player made in a game: the ones of their colour, which passes and a handicap don't upset. */
const movesIn = (g: FinishedGame) => g.core.moves.filter((_, i) => (i % 2 === 0) === (g.core.first === g.meta.you)).length;

/**
 * The newest games the bot learns from, and how many of the player's moves to skip between those it takes, so
 * that they come to about `budget` decisions: none while they fit.
 */
function plan(games: readonly FinishedGame[], budget: number) {
  const used = games.slice(0, MAX_GAMES);
  const moves = used.map(movesIn);
  const every = Math.max(1, Math.ceil(moves.reduce((n, m) => n + m, 0) / budget));
  return { used, every, taken: moves.reduce((n, m) => n + Math.ceil(m / every), 0) };
}

/** How many of the player's moves the bot learns from, from how many of their games, of how many there are. */
export function countLearned(games: readonly FinishedGame[]): { decisions: number; games: number; total: number } {
  const { used, taken } = plan(games, MAX_DECISIONS);
  return { decisions: Math.min(taken, MAX_DECISIONS), games: used.length, total: games.length };
}

/** Fits the weights to the player's decisions in `games`, reading the network at each position. */
export async function learnOwn(
  games: readonly FinishedGame[],
  evaluate: (state: GameState) => Promise<NetReading>,
  base: OwnBase = { net: 'kata', level: BOT_LEVELS[BOT_LEVELS.length - 1] },
): Promise<GoOwnModel> {
  const { used, every } = plan(games, MAX_DECISIONS);
  const decisions: Decision[] = [];
  for (const game of used) {
    for (const { state, played } of decisionsOf(game, every)) {
      if (decisions.length >= MAX_DECISIONS) break;
      decisions.push(decisionAt(state, await evaluate(state), played));
    }
    if (decisions.length >= MAX_DECISIONS) break;
  }
  const weights = train(decisions, FEATURES, { prior: priorFor(base), l2: Math.max(0.01, PRIOR_WEIGHT / Math.max(decisions.length, 1)) });
  return { weights, decisions: decisions.length };
}

/**
 * What the own bot starts from: the network read as it is, which is a human's play at the player's rank with the
 * human-like network, and, with KataGo, whose raw play is strong at any rank, flattened the more the weaker the
 * level that suits the player, so a beginner's bot may also play poor moves. What it learns replaces this.
 */
export interface OwnBase {
  net: BotNet;
  /** The level that suits the player on the board: their rank, as the bots measure it. */
  level: BotLevel;
}

const priorFor = ({ net, level }: OwnBase): number[] => {
  const weight = net === 'human' ? 1 : 0.5 + (0.5 * (level - 1)) / (BOT_LEVELS.length - 1);
  return [...PRIOR.slice(0, -1), weight];
};

/** What the own bot plays with before it has learned anything, or when it can't: the base network's own preferences. */
export const unlearnedFor = (base: OwnBase): GoOwnModel => ({ weights: priorFor(base), decisions: 0 });
export const UNLEARNED: GoOwnModel = unlearnedFor({ net: 'kata', level: BOT_LEVELS[BOT_LEVELS.length - 1] });

/** The point the own bot plays instead of the network's choice, among the moves the network doesn't think little of; it never passes, which the network's judgement settles. */
export function ownPoint(model: GoOwnModel, state: GameState, reading: NetReading, seed: number, steady = false): number | null {
  const list = playable(state, reading);
  if (list.length === 0) return null;
  const rows = candidateFeatures(state, reading, list);
  return list[steady ? likeliest(model.weights, rows) : chooseIndex(model.weights, rows, seededRandom(seed))];
}

/** A position's own seed, so it always gets the same move. */
export const ownSeed = (state: GameState) => (state.moves.length + 1) * 7919 + (lastPoint(state) ?? 0);

/** Decisions rebuilt to measure with, each a network pass: the newest to try the bot on and the older to teach it. */
const FIT_BUDGET = 120;

/** How well the own bot knows the player, from games on one board, newest first. */
export async function fitOwn(
  games: readonly FinishedGame[],
  evaluate: (state: GameState) => Promise<NetReading>,
  steady = false,
  base: OwnBase = { net: 'kata', level: BOT_LEVELS[BOT_LEVELS.length - 1] },
): Promise<OwnFit | null> {
  const { used, every } = plan(games, FIT_BUDGET);
  const perGame: Decision[][] = [];
  let total = 0;
  for (const game of used) {
    if (total >= FIT_BUDGET) break;
    const decisions: Decision[] = [];
    for (const { state, played } of decisionsOf(game, every)) {
      if (total + decisions.length >= FIT_BUDGET) break;
      decisions.push(decisionAt(state, await evaluate(state), played));
    }
    perGame.push(decisions);
    total += decisions.length;
  }
  return measureFit(perGame, FEATURES, priorFor(base), steady);
}

/** The base network at a position: the human-like network at the player's rank where the phone has it, otherwise KataGo. */
const readerFor =
  ({ net, level }: OwnBase) =>
  (state: GameState): Promise<NetReading> => {
    const style = net === 'human' && humanNetAvailable ? humanStyleAt(state.size, level) : null;
    const inputs = encode(state);
    return style
      ? evaluateNet(HUMAN_NET, state.size, inputs, humanMeta(style.inverse, state.size)).then((out) => read(state.size, out))
      : evaluateNet(BOT_NET, state.size, inputs).then((out) => read(state.size, out));
  };

/** The base the player's newest game against their own bot had, or KataGo's at the top level. */
function lastBase(): OwnBase {
  const own = listed(loadFinished(), loadHistoryHolder()).find(({ game }) => !isNewer(game) && game.meta.bot?.model === 'own');
  const bot = own && !isNewer(own.game) ? own.game.meta.bot : undefined;
  const level = BOT_LEVELS.find((l) => l === bot?.level) ?? BOT_LEVELS[BOT_LEVELS.length - 1];
  return { net: bot?.net === 'human' && humanNetAvailable ? 'human' : 'kata', level };
}

/** For Stats: how well the own bot knows the player on the board they played last. */
export async function ownFit(): Promise<OwnFit | null> {
  const newest = listed(loadFinished(), loadHistoryHolder()).find(({ game }) => !isNewer(game) && game.meta.you);
  if (!newest || isNewer(newest.game)) return null;
  const base = lastBase();
  return fitOwn(lessonsFor(newest.game.core.size), readerFor(base), !!ownBotOptions('go')?.steady, base);
}

/** The own bot's move in place of the network's play or resignation: it plays on, and passes only when it has no move. */
export const ownDecision = (decision: AiDecision, point: number | null): AiDecision =>
  point === null ? { kind: 'pass', winRate: decision.winRate } : { kind: 'play', point, winRate: decision.winRate };

const models = new Map<string, Promise<GoOwnModel | null>>();

/** The own bot for a board and base, made once until a game ends; null when the network can't be read. */
export function ownModelFor(size: number, base: OwnBase): Promise<GoOwnModel | null> {
  const key = `${size}:${base.net}:${base.level}`;
  let model = models.get(key);
  if (!model) {
    const made = learnOwn(lessonsFor(size), readerFor(base), base)
      .catch(() => null)
      .then((m) => {
        if (!m && models.get(key) === made) models.delete(key);
        return m;
      });
    model = made;
    models.set(key, made);
  }
  return model;
}

/** Forgets the models, as after a game ends: the next time they are made from every game there is. */
export const forgetOwn = () => models.clear();
