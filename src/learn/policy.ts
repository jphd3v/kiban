/**
 * A conditional-logit policy: each candidate move is a feature vector, its score is dot(weights,
 * features), and the move is drawn by softmax over that decision's candidates. Training is gradient
 * descent on the negative log-likelihood of the move chosen among the legal ones of its own decision,
 * so the sets may differ in size. Pure, no libraries, the same on Hermes and Node.
 */

export type Features = readonly number[];

/** One decision of a player: the legal moves as feature vectors, and the index of the one they chose. */
export interface Decision {
  candidates: readonly Features[];
  chosen: number;
}

export interface TrainOptions {
  /** Weight of the L2 penalty, which pulls the weights toward `prior`. */
  l2?: number;
  /** Where the weights start and what they fall back on without evidence; zeros by default. */
  prior?: readonly number[];
  iterations?: number;
  rate?: number;
}

const dot = (w: readonly number[], f: Features) => {
  let s = 0;
  for (let i = 0; i < w.length; i++) s += w[i] * f[i];
  return s;
};

/** Softmax, shifted by the largest score so big scores don't overflow. */
export function softmax(scores: readonly number[]): number[] {
  const top = Math.max(...scores);
  const e = scores.map((s) => Math.exp(s - top));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / sum);
}

export const probabilities = (weights: readonly number[], candidates: readonly Features[]) =>
  softmax(candidates.map((f) => dot(weights, f)));

/** The index of the likeliest candidate, the first of those that tie. */
export function likeliest(weights: readonly number[], candidates: readonly Features[]): number {
  let best = 0;
  let top = -Infinity;
  candidates.forEach((f, i) => {
    const s = dot(weights, f);
    if (s > top) [best, top] = [i, s];
  });
  return best;
}

/** A small seeded generator (mulberry32): the same seed, the same numbers. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The index drawn for `draw` in [0, 1). */
export function chooseIndex(weights: readonly number[], candidates: readonly Features[], draw: () => number): number {
  const p = probabilities(weights, candidates);
  let at = draw();
  for (let i = 0; i < p.length; i++) {
    at -= p[i];
    if (at < 0) return i;
  }
  return p.length - 1;
}

const usable = (d: Decision) => d.candidates.length > 1;

/** Mean negative log-likelihood of the chosen moves, plus l2/2 times the squared distance of the weights from the prior. */
export function loss(weights: readonly number[], decisions: readonly Decision[], l2 = 0, prior: readonly number[] = []): number {
  const use = decisions.filter(usable);
  const penalty = (l2 / 2) * weights.reduce((a, w, i) => a + (w - (prior[i] ?? 0)) ** 2, 0);
  if (use.length === 0) return penalty;
  let nll = 0;
  for (const d of use) nll -= Math.log(Math.max(probabilities(weights, d.candidates)[d.chosen], 1e-300));
  return nll / use.length + penalty;
}

/** The gradient of `loss` over the usable decisions, without building anything per decision: this runs on a phone, in a loop. */
function gradientOf(
  weights: readonly number[],
  use: readonly Decision[],
  l2: number,
  prior: readonly number[],
  g: number[],
  p: number[],
): void {
  const size = weights.length;
  for (let i = 0; i < size; i++) g[i] = l2 * (weights[i] - (prior[i] ?? 0));
  for (const d of use) {
    const cs = d.candidates;
    const n = cs.length;
    let top = -Infinity;
    for (let c = 0; c < n; c++) {
      const f = cs[c];
      let s = 0;
      for (let i = 0; i < size; i++) s += weights[i] * f[i];
      p[c] = s;
      if (s > top) top = s;
    }
    let sum = 0;
    for (let c = 0; c < n; c++) {
      p[c] = Math.exp(p[c] - top);
      sum += p[c];
    }
    const scale = 1 / use.length;
    for (let c = 0; c < n; c++) {
      const share = (p[c] / sum) * scale;
      const f = cs[c];
      for (let i = 0; i < size; i++) g[i] += share * f[i];
    }
    const chosen = cs[d.chosen];
    for (let i = 0; i < size; i++) g[i] -= scale * chosen[i];
  }
}

/** The gradient of `loss`: expected features minus the chosen move's, averaged over the decisions. */
export function gradient(weights: readonly number[], decisions: readonly Decision[], l2 = 0, prior: readonly number[] = []): number[] {
  const use = decisions.filter(usable);
  const g = new Array<number>(weights.length).fill(0);
  gradientOf(weights, use, l2, prior, g, new Array<number>(Math.max(0, ...use.map((d) => d.candidates.length))));
  return g;
}

/** Weights fitted by gradient descent with momentum; the prior when there is nothing to learn from. */
export function train(decisions: readonly Decision[], size: number, options: TrainOptions = {}): number[] {
  const { l2 = 0.01, iterations = 120, rate: wanted = 0.5, prior = [] } = options;
  // The penalty's curvature is l2, which momentum only tolerates with a step this small.
  const rate = Math.min(wanted, 2 / (l2 + 2));
  const w: number[] = Array.from({ length: size }, (_, i) => prior[i] ?? 0);
  const use = decisions.filter(usable);
  if (use.length === 0) return w;
  const v: number[] = new Array<number>(size).fill(0);
  const g: number[] = new Array<number>(size).fill(0);
  const p: number[] = new Array<number>(Math.max(...use.map((d) => d.candidates.length))).fill(0);
  for (let it = 0; it < iterations; it++) {
    gradientOf(w, use, l2, prior, g, p);
    if (g.every((x) => Math.abs(x) < 1e-5)) break;
    for (let i = 0; i < size; i++) {
      v[i] = 0.9 * v[i] - rate * g[i];
      w[i] += v[i];
    }
  }
  return w;
}
