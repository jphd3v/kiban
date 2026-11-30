import { finishedGame, type FinishedGame } from '../../../go/finished';
import type { NetReading } from '../../../go/katago';
import { newGame, pointFromName, resign, type GameState } from '../../../go/rules';
import { playAll } from '../../../go/__tests__/helpers';
import { STYLE_NAMES } from '../../../go/style';
import { addFinished } from '../prefs';
import {
  unlearnedFor,
  countLearned,
  fitOwn,
  forgetOwn,
  learnOwn,
  lessonsFor,
  MAX_DECISIONS,
  ownDecision,
  ownPoint,
  UNLEARNED,
} from '../ownBot';

const p = (name: string) => pointFromName(9, name);
const line1 = STYLE_NAMES.indexOf('line1');
const ctx = { mode: 'bot' as const, rules: 4, startedAt: null, endedAt: '2026-11-29T10:00:00.000Z', you: 'black' as const };

/** A network that likes every point alike, so only the player's own taste can tell the moves apart. */
const flat = (state: GameState): Promise<NetReading> =>
  Promise.resolve({
    policy: new Float64Array(state.size * state.size + 1).fill(0.01),
    win: 0.5,
    lead: 0,
    ownership: new Float64Array(state.size * state.size),
  });

/** Black plays along the edge, White in the middle: a player who likes the first line. */
function edgePlayer(id: string, endedAt = ctx.endedAt): FinishedGame {
  const g = playAll(newGame(9), 'A1', 'E5', 'A3', 'E6', 'A5', 'E7', 'A7', 'E3', 'A9', 'E2');
  return finishedGame(resign(g, 'black'), { ...ctx, id, endedAt })!;
}
const id = (n: number) => `0a6f3c1e-2b4d-4c8a-9e1f-3d5b7a9c1e${String(n).padStart(2, '0')}`;

describe('the own bot for Go', () => {
  beforeEach(() => {
    localStorage.clear();
    forgetOwn();
  });

  it('learns what the player likes from their decisions, the network read at each one', async () => {
    const games = [1, 2, 3].map((n) => edgePlayer(id(n)));
    const model = await learnOwn(games, flat);
    expect(model.decisions).toBe(15);
    expect(model.weights[line1]).toBeGreaterThan(0.5);
  });

  it('plays the network’s own choice weighted by nothing without lessons', async () => {
    const model = await learnOwn([], flat);
    expect(model.decisions).toBe(0);
    expect(model.weights.slice(0, -1).every((w) => w === 0)).toBe(true);
    expect(model.weights[model.weights.length - 1]).toBe(1);
  });

  it('draws the move from the likeliest ones, favouring what it learned, and never passes', async () => {
    const model = await learnOwn(
      [1, 2, 3, 4].map((n) => edgePlayer(id(n))),
      flat,
    );
    const reading = await flat(newGame(9));
    const picks = Array.from({ length: 40 }, (_, seed) => ownPoint(model, newGame(9), reading, seed));
    expect(picks.every((x) => x !== null)).toBe(true);
    const onEdge = picks.filter(
      (x) => [p('A1'), p('J1'), p('A9'), p('J9')].includes(x!) || x! % 9 === 0 || x! % 9 === 8 || x! < 9 || x! > 71,
    );
    expect(onEdge.length).toBeGreaterThan(25);
    expect(ownPoint(model, newGame(9), reading, 7)).toBe(ownPoint(model, newGame(9), reading, 7));
  });

  it('learns from at most the newest decisions', async () => {
    const games = Array.from({ length: 40 }, (_, n) => edgePlayer(id(n)));
    expect((await learnOwn(games, flat)).decisions).toBe(MAX_DECISIONS);
    expect(countLearned(games)).toEqual({ decisions: MAX_DECISIONS, games: 40, total: 40 });
    expect(countLearned([games[0]])).toEqual({ decisions: 5, games: 1, total: 1 });
    expect(countLearned([])).toEqual({ decisions: 0, games: 0, total: 0 });
  });

  it('takes the player’s own finished games of the board, newest first, and no others', () => {
    addFinished(edgePlayer(id(1), '2026-11-28T10:00:00.000Z'));
    addFinished(edgePlayer(id(2), '2026-11-29T10:00:00.000Z'));
    const faceToFace = finishedGame(resign(playAll(newGame(9), 'E5'), 'black'), { ...ctx, id: id(3), mode: 'face_to_face', you: null })!;
    addFinished(faceToFace);
    const other = finishedGame(resign(playAll(newGame(13), 'G7'), 'black'), { ...ctx, id: id(4) })!;
    addFinished(other);
    expect(lessonsFor(9).map((g) => g.id)).toEqual([id(2), id(1)]);
    expect(lessonsFor(13).map((g) => g.id)).toEqual([id(4)]);
    expect(lessonsFor(19)).toEqual([]);
  });
});

describe('how well the own bot knows the player in Go', () => {
  it('is tried on the newest games and taught by the older, and unknown with too few', async () => {
    const games = Array.from({ length: 12 }, (_, n) => edgePlayer(id(n)));
    const fit = await fitOwn(games, flat);
    expect(fit).not.toBeNull();
    expect(fit!.tested).toBeGreaterThanOrEqual(15);
    expect(fit!.own).toBeGreaterThan(fit!.start);
    expect(await fitOwn(games.slice(0, 3), flat)).toBeNull();
    expect(await fitOwn([], flat)).toBeNull();
  });
});

describe('what the own bot plays', () => {
  it('plays on where the network would resign, and passes only without a move', () => {
    expect(ownDecision({ kind: 'resign', winRate: 0.01 }, 40)).toEqual({ kind: 'play', point: 40, winRate: 0.01 });
    expect(ownDecision({ kind: 'play', point: 3, winRate: 0.6 }, 40)).toEqual({ kind: 'play', point: 40, winRate: 0.6 });
    expect(ownDecision({ kind: 'resign', winRate: 0.01 }, null)).toEqual({ kind: 'pass', winRate: 0.01 });
  });

  it('plays in proportion to the network’s liking before it has learned anything, so seldom a move it thinks little of', () => {
    const g = newGame(9);
    const policy = new Float64Array(82).fill(0.0001);
    [p('E5'), p('C3'), p('G7')].forEach((point, i) => (policy[point] = [0.5, 0.3, 0.15][i]));
    const reading = { policy, win: 0.5, lead: 0, ownership: new Float64Array(81) };
    const picks = Array.from({ length: 200 }, (_, seed) => ownPoint(UNLEARNED, g, reading, seed));
    expect(picks.filter((x) => [p('E5'), p('C3'), p('G7')].includes(x!)).length).toBeGreaterThan(185);
    expect(new Set(picks).size).toBeGreaterThan(1);
  });
});

describe('what the own bot starts from', () => {
  it('takes the human-like network as it is, and flattens KataGo the weaker the player’s level', () => {
    const logProb = (net: 'human' | 'kata', level: 1 | 4 | 7) => unlearnedFor({ net, level }).weights.at(-1)!;
    expect(logProb('human', 1)).toBe(1);
    expect(logProb('kata', 7)).toBe(1);
    expect(logProb('kata', 1)).toBeLessThan(logProb('kata', 4));
    expect(logProb('kata', 4)).toBeLessThan(logProb('kata', 7));
  });

  it('lets a flatter start play more of the network’s lesser moves', () => {
    const g = newGame(9);
    const policy = new Float64Array(82).fill(0.002);
    policy[p('E5')] = 0.5;
    const reading = { policy, win: 0.5, lead: 0, ownership: new Float64Array(81) };
    const best = (level: 1 | 7) =>
      Array.from({ length: 300 }, (_, seed) => ownPoint(unlearnedFor({ net: 'kata', level }), g, reading, seed)).filter(
        (x) => x === p('E5'),
      ).length;
    expect(best(1)).toBeLessThan(best(7) - 20);
  });
});
