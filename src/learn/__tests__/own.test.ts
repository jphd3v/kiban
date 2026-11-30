import {
  MAX_GAMES,
  countLearned,
  fitQuality,
  learnFrom,
  lessonDecisions,
  measureFit,
  ownTurn,
  pickRate,
  withValues,
  type Learnable,
} from '../own';

/** A toy game: players A and B alternately pick a number from the numbers left; the game ends when none are. */
type G = { left: number[]; moves: number[] };
const toy: Learnable<number, G> = {
  newGame: () => ({ left: [1, 2, 3, 4, 5, 6], moves: [] }),
  play: (g, t) =>
    g.left.includes(t) ? { ok: true, state: { left: g.left.filter((x) => x !== t), moves: [...g.moves, t] } } : { ok: false },
  toPlay: (g) => (g.moves.length % 2 === 0 ? 'a' : 'b'),
  turns: (g) => g.left,
  style: (_, t) => [t / 6],
  value: (_, t) => t,
  turnOf: (m) => (typeof m === 'number' ? m : null),
};

describe('withValues', () => {
  it('adds how far below the best each turn is, and which is best', () => {
    expect(withValues([[0], [0], [0]], [10, 4, 7])).toEqual([
      [0, 0, 1],
      [0, -1, 0],
      [0, -0.5, 0],
    ]);
  });
  it('stays finite when all values tie', () => {
    expect(withValues([[1], [2]], [3, 3])).toEqual([
      [1, 0, 1],
      [2, 0, 1],
    ]);
  });
});

describe('lessonDecisions', () => {
  it('takes only the player’s own turns, and not forced ones', () => {
    const { decisions } = lessonDecisions(toy, { you: 'a', moves: [6, 1, 5, 2, 4, 3] });
    // a chose among 6, 4 and 2 numbers; the last of b's turns and a's decisions have one choice left only for the last move.
    expect(decisions).toHaveLength(3);
    expect(decisions[0].candidates).toHaveLength(6);
    expect(decisions[0].chosen).toBe(5);
  });

  it('stops at a move that is not legal or no turn', () => {
    expect(lessonDecisions(toy, { you: 'a', moves: [6, 1, 'resign', 5] }).decisions).toHaveLength(1);
    expect(lessonDecisions(toy, { you: 'a', moves: [6, 6, 5] }).decisions).toHaveLength(1);
  });

  it('reads think times from the gaps, leaving out the app away in the background', () => {
    const { thinks } = lessonDecisions(toy, { you: 'a', moves: [6, 1, 5, 2], moveTimes: [0, 1000, 5000, 5000 + 999_999] });
    expect(thinks).toEqual([4000]);
  });
});

describe('a turn the game does not list as a candidate', () => {
  it('teaches nothing but does not end the game’s lesson', () => {
    const narrow: Learnable<number, G> = { ...toy, turns: (g) => g.left.filter((x) => x !== 6) };
    expect(lessonDecisions(narrow, { you: 'a', moves: [6, 1, 5, 2, 4, 3] }).decisions).toHaveLength(2);
  });
});

describe('the own bot', () => {
  it('learns a player who always plays the highest number, and plays like them', () => {
    const lessons = Array.from({ length: 30 }, () => ({ you: 'a', moves: [6, 1, 5, 2, 4, 3] }));
    expect(countLearned(toy, lessons)).toEqual({ decisions: 90, games: 30, total: 30 });
    const model = learnFrom(toy, lessons);
    expect(model.decisions).toBe(90);
    let top = 0;
    for (let s = 0; s < 50; s++) if (ownTurn(toy, model, toy.newGame(), s) === 6) top++;
    expect(top).toBeGreaterThan(40);
  });

  it('learns from the newest games only, up to a number of them', () => {
    const lessons = Array.from({ length: 400 }, () => ({ you: 'a', moves: [6, 1, 5, 2, 4, 3] }));
    expect(countLearned(toy, lessons)).toEqual({ decisions: 3 * MAX_GAMES, games: MAX_GAMES, total: 400 });
    expect(learnFrom(toy, lessons).decisions).toBe(3 * MAX_GAMES);
  });

  it('takes every few moves of the newest games when they hold more than it learns from', () => {
    const left = Array.from({ length: 30 }, (_, i) => i + 1);
    const big: Learnable<number, G> = { ...toy, newGame: () => ({ left, moves: [] }) };
    // Each game: the player takes the highest numbers, the other the lowest: 15 moves each.
    const moves = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 30 - i / 2 : (i + 1) / 2));
    const lessons = Array.from({ length: 100 }, () => ({ you: 'a', moves }));
    const counted = countLearned(big, lessons);
    expect(counted).toEqual({ decisions: 5 * MAX_GAMES, games: MAX_GAMES, total: 100 });
    expect(learnFrom(big, lessons).decisions).toBe(5 * MAX_GAMES);
    expect(lessonDecisions(big, lessons[0], 3).decisions).toHaveLength(5);
    expect(lessonDecisions(big, lessons[0], 1).decisions).toHaveLength(15);
  });

  it('plays the same turn for the same seed', () => {
    const model = learnFrom(toy, [{ you: 'a', moves: [3, 1, 5, 2, 4, 6] }]);
    const g = toy.newGame();
    expect(ownTurn(toy, model, g, 9)).toBe(ownTurn(toy, model, g, 9));
  });

  it('plays soundly without a lesson, on the game’s own value, with no style yet', () => {
    const model = learnFrom(toy, []);
    expect(model.decisions).toBe(0);
    expect(model.thinkMs).toBeNull();
    const best = Array.from({ length: 60 }, (_, s) => ownTurn(toy, model, toy.newGame(), s)).filter((t) => t === 6).length;
    expect(best).toBeGreaterThan(30);
  });

  it('moves from that toward the player as their decisions come', () => {
    // A player who takes the second-best number at the start.
    const lessons = Array.from({ length: 100 }, () => ({ you: 'a', moves: [5, 1, 4, 2, 3, 6] }));
    const fives = (model: ReturnType<typeof learnFrom>) =>
      Array.from({ length: 60 }, (_, s) => ownTurn(toy, model, toy.newGame(), s)).filter((t) => t === 5).length;
    expect(fives(learnFrom(toy, lessons))).toBeGreaterThan(fives(learnFrom(toy, [])) + 10);
  });

  it('has no weights to speak of without a lesson, so it chooses at random', () => {
    const model = learnFrom(toy, []);
    expect(model.decisions).toBe(0);
    expect(model.thinkMs).toBeNull();
    expect(
      new Set(Array.from({ length: 40 }, (_, s) => ownTurn(toy, { ...model, weights: [0, 0, 0] }, toy.newGame(), s))).size,
    ).toBeGreaterThan(2);
  });

  it('measures the usual think time once enough moves are timed', () => {
    const lesson = { you: 'a', moves: [1, 2, 3, 4, 5, 6], moveTimes: [0, 1000, 4000, 5000, 9000, 10_000] };
    expect(learnFrom(toy, [lesson]).thinkMs).toBeNull();
    expect(learnFrom(toy, [lesson, lesson, lesson]).thinkMs).toBe(4000);
  });
});

describe('how well the bot knows the player', () => {
  const highest = { you: 'a', moves: [6, 1, 5, 2, 4, 3] };

  it('picks the player’s move more often after learning a player with a taste than before', () => {
    const fit = fitQuality(
      toy,
      Array.from({ length: 20 }, () => highest),
    )!;
    expect(fit.tested).toBeGreaterThanOrEqual(15);
    expect(fit.own).toBeGreaterThan(fit.start);
    expect(fit.own).toBeGreaterThan(0.6);
    expect(fit.own).toBeLessThanOrEqual(1);
  });

  it('is unknown while there are too few games to try it on and teach it from', () => {
    expect(fitQuality(toy, [])).toBeNull();
    expect(fitQuality(toy, [highest, highest])).toBeNull();
  });

  it('tries the newest games and teaches with the older ones', () => {
    const lowest = { you: 'a', moves: [1, 6, 2, 5, 3, 4] };
    const older = Array.from({ length: 12 }, () => highest);
    const fit = fitQuality(toy, [...older, ...Array.from({ length: 5 }, () => lowest)])!;
    // The newest games are the other taste, which the older ones did not teach.
    expect(fit.own).toBeLessThan(fit.start);
  });

  it('is the mean probability of the player’s moves', () => {
    const d = {
      candidates: [
        [0, 0, 0],
        [0, 0, 0],
      ],
      chosen: 0,
    };
    expect(pickRate([0, 0, 0], [d])).toBeCloseTo(0.5);
    expect(measureFit([[d]], 3, [0, 0, 0])).toBeNull();
  });
});

describe('how the bot chooses', () => {
  const lowest = { you: 'a', moves: [1, 6, 2, 5, 3, 4] };
  const taught = learnFrom(
    toy,
    Array.from({ length: 30 }, () => lowest),
  );

  it('always plays the same turn when steady, the one it likes most', () => {
    const picks = new Set(Array.from({ length: 30 }, (_, seed) => ownTurn(toy, taught, toy.newGame(), seed, true)));
    expect(picks.size).toBe(1);
  });

  it('draws among turns when varied, keeping to those the game’s own bot values while it has learned nothing', () => {
    const picks = Array.from({ length: 80 }, (_, seed) => ownTurn(toy, learnFrom(toy, []), toy.newGame(), seed));
    expect(new Set(picks).size).toBeGreaterThan(1);
    // The toy's values are the numbers themselves, from 1 to 6.
    expect(picks.reduce((n, x) => n + x, 0) / picks.length).toBeGreaterThan(4);
  });

  it('plays poor turns as often as the player does, none ruled out', () => {
    const poor = learnFrom(
      toy,
      Array.from({ length: 40 }, () => lowest),
    );
    const picks = Array.from({ length: 60 }, (_, seed) => ownTurn(toy, poor, toy.newGame(), seed));
    expect(picks.filter((x) => x <= 2).length).toBeGreaterThan(30);
  });

  it('measures how often the steady bot plays the player’s move, and how often the varied one would', () => {
    const lessons = Array.from({ length: 20 }, () => lowest);
    const steady = fitQuality(toy, lessons, true)!;
    const varied = fitQuality(toy, lessons, false)!;
    expect(steady.own).toBeGreaterThan(steady.start);
    expect(steady.own).toBeGreaterThan(0.9);
    expect(varied.own).toBeLessThan(steady.own);
  });
});
