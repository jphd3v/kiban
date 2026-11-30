import { chooseIndex, gradient, loss, probabilities, seededRandom, softmax, train, type Decision } from '../policy';

describe('softmax', () => {
  it('sums to one and orders like the scores', () => {
    const p = softmax([1, 2, 3]);
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(p[2]).toBeGreaterThan(p[1]);
    expect(p[1]).toBeGreaterThan(p[0]);
  });

  it('stays finite for huge scores', () => {
    const p = softmax([1000, 1001, -1000]);
    expect(p.every(Number.isFinite)).toBe(true);
    expect(p[1]).toBeGreaterThan(0.7);
    expect(p[2]).toBe(0);
  });

  it('gives tied scores equal shares', () => {
    expect(softmax([5, 5, 5, 5])).toEqual([0.25, 0.25, 0.25, 0.25]);
  });

  it('is a single certain choice for one candidate', () => {
    expect(softmax([-7])).toEqual([1]);
  });
});

describe('the policy', () => {
  it('scores each candidate by dot(weights, features)', () => {
    const p = probabilities(
      [1, 0],
      [
        [0, 9],
        [1, 9],
        [2, 9],
      ],
    );
    expect(p[2]).toBeGreaterThan(p[1]);
    expect(p[1]).toBeGreaterThan(p[0]);
    expect(
      probabilities(
        [0, 0],
        [
          [1, 2],
          [3, 4],
        ],
      ),
    ).toEqual([0.5, 0.5]);
  });

  it('chooses by the draw, deterministically for a seed', () => {
    const f = [[0], [1], [2]];
    expect(chooseIndex([50], f, () => 0.5)).toBe(2);
    expect(chooseIndex([0], f, () => 0)).toBe(0);
    expect(chooseIndex([0], f, () => 0.999999)).toBe(2);
    const a = seededRandom(7);
    const b = seededRandom(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

describe('training', () => {
  const decisions: Decision[] = [
    {
      candidates: [
        [1, 0, 2],
        [0, 1, 0],
        [1, 1, 1],
      ],
      chosen: 0,
    },
    {
      candidates: [
        [0, 2, 1],
        [2, 0, 0],
      ],
      chosen: 1,
    },
    {
      candidates: [
        [1, 1, 0],
        [0, 0, 3],
        [2, 1, 1],
        [0, 1, 0],
      ],
      chosen: 2,
    },
  ];

  it('has a gradient that matches finite differences', () => {
    const w = [0.3, -0.2, 0.5];
    const l2 = 0.1;
    const g = gradient(w, decisions, l2);
    w.forEach((_, i) => {
      const h = 1e-6;
      const up = w.map((x, j) => (j === i ? x + h : x));
      const down = w.map((x, j) => (j === i ? x - h : x));
      expect(near(g[i], (loss(up, decisions, l2) - loss(down, decisions, l2)) / (2 * h))).toBe(true);
    });
  });

  it('lowers the loss', () => {
    const w = train(decisions, 3, { l2: 0.01 });
    expect(loss(w, decisions, 0.01)).toBeLessThan(loss([0, 0, 0], decisions, 0.01));
  });

  it('learns nothing from no decisions, and from one-candidate decisions', () => {
    expect(train([], 3)).toEqual([0, 0, 0]);
    expect(train([{ candidates: [[1, 2, 3]], chosen: 0 }], 3)).toEqual([0, 0, 0]);
  });

  it('recovers the preferences of a synthetic player', () => {
    const truth = [2, -1, 0.5, 0];
    const rand = seededRandom(1);
    const data: Decision[] = [];
    for (let d = 0; d < 1500; d++) {
      const n = 3 + Math.floor(rand() * 8);
      const candidates = Array.from({ length: n }, () => truth.map(() => rand() * 2 - 1));
      const chosen = chooseIndex(truth, candidates, rand);
      data.push({ candidates, chosen });
    }
    const w = train(data, truth.length, { l2: 0.0001 });
    truth.forEach((t, i) => expect(Math.abs(w[i] - t)).toBeLessThan(0.35));
    expect(Math.sign(w[0])).toBe(1);
    expect(Math.sign(w[1])).toBe(-1);
  });

  it('falls back on the prior without decisions, and is pulled toward it by L2', () => {
    expect(train([], 3, { prior: [1, 2, 3] })).toEqual([1, 2, 3]);
    const distance = (w: number[]) => Math.hypot(w[0] - 1, w[1] - 1, w[2] - 1);
    expect(distance(train(decisions, 3, { prior: [1, 1, 1], l2: 20 }))).toBeLessThan(
      distance(train(decisions, 3, { prior: [1, 1, 1], l2: 0.01 })),
    );
  });

  it('has a gradient that matches finite differences with a prior', () => {
    const w = [0.3, -0.2, 0.5];
    const prior = [1, 0, -1];
    const g = gradient(w, decisions, 0.4, prior);
    w.forEach((_, i) => {
      const h = 1e-6;
      const up = w.map((x, j) => (j === i ? x + h : x));
      const down = w.map((x, j) => (j === i ? x - h : x));
      expect(near(g[i], (loss(up, decisions, 0.4, prior) - loss(down, decisions, 0.4, prior)) / (2 * h))).toBe(true);
    });
  });

  it('shrinks the weights with a stronger L2', () => {
    const norm = (w: number[]) => Math.hypot(...w);
    expect(norm(train(decisions, 3, { l2: 5 }))).toBeLessThan(norm(train(decisions, 3, { l2: 0.001 })));
  });
});
