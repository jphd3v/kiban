#!/usr/bin/env node
// Measures the seated games' search bots: each budget plays every other in both colours, a rating
// is fitted per budget (Bradley-Terry, shown as Elo, a random mover at 0), and the time per move
// is kept. Offline analysis only; nothing here ships.
//
//   node --import tsx scripts/ladder.mjs --game chess [--games 40] [--budgets 100,400,...] [--jobs 8] [--out file.json]
//   node --import tsx scripts/ladder.mjs --game chess --stockfish [--games 20]   (Stockfish UCI_Elo on the PATH)
//
// Every game is a list of moves the game's own `play` accepted, so it replays with the rules.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MAX_PLIES = 400;

async function adapter(id) {
  const rules = await import(`../src/games/${id}/rules/rules.ts`);
  const bot = await import(`../src/games/${id}/rules/bot.ts`);
  const common = { id, newGame: rules.newGame, play: (s, m) => rules.play(s, m), BUDGET: bot.BUDGET };
  const turns = id === 'reversi' ? rules.legalSquares : rules.legalTurns;
  const choose = id === 'reversi' ? bot.botMove : bot.botTurn;
  return { ...common, legal: (s) => turns(s), choose: (s, seed, budget) => choose(s, seed, budget) };
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One game: `white` moves first and `black` second, each a budget (0 = a random mover). Returns 1, 0.5 or 0 for the first mover. */
function playGame(g, white, black, seed, times) {
  let state = g.newGame();
  // The side that moves first: white, except Black in Checkers and Reversi and Red in Xiangqi.
  const first = state.toPlay;
  const random = rng(seed ^ 0x9e3779b9);
  let plies = 0;
  while (!state.result && plies < MAX_PLIES) {
    const budget = state.toPlay === first ? white : black;
    let move;
    if (budget === 0) {
      const all = g.legal(state);
      move = all[Math.floor(random() * all.length)];
    } else {
      const t0 = performance.now();
      move = g.choose(state, seed * 1009 + plies, budget);
      (times[budget] ??= []).push(performance.now() - t0);
    }
    const r = g.play(state, move);
    if (!r.ok) throw new Error(`${g.id}: bot played an illegal move (${r.reason}) at ply ${plies}`);
    state = r.state;
    plies++;
  }
  if (!state.result || state.result.winner === null) return { score: 0.5, plies };
  return { score: state.result.winner === first ? 1 : 0, plies };
}

if (!isMainThread) {
  const g = await adapter(workerData.game);
  parentPort.on('message', (job) => {
    if (job === 'done') return process.exit(0);
    const times = {};
    const { score, plies } = playGame(g, job.white, job.black, job.seed, times);
    parentPort.postMessage({ job, score, plies, times });
  });
  parentPort.postMessage('ready');
} else {
  await main();
}

async function main() {
  const args = Object.fromEntries(
    process.argv
      .slice(2)
      .reduce(
        (acc, a, i, all) =>
          a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? true : all[i + 1]]] : acc,
        [],
      ),
  );
  const id = args.game;
  if (!id) throw new Error('--game <chess|checkers|reversi|mill|xiangqi>');
  if (args.stockfish) return (await import('./ladder-stockfish.mjs')).run(args);
  const g = await adapter(id);
  const perPair = Number(args.games ?? 40);
  const budgets = (args.budgets ? String(args.budgets).split(',').map(Number) : defaultBudgets(g.BUDGET)).sort((a, b) => a - b);
  const players = [0, ...budgets];
  const pairs = [];
  for (let i = 0; i < players.length; i++)
    for (let j = i + 1; j < players.length; j++) if (j - i <= 3 || i === 0) pairs.push([players[i], players[j]]);
  const jobs = [];
  for (const [a, b] of pairs)
    for (let k = 0; k < perPair; k++) jobs.push(k % 2 ? { white: a, black: b, seed: k + 1 } : { white: b, black: a, seed: k + 1 });
  // Biggest budgets first, so the long games do not end up last.
  jobs.sort((x, y) => y.white + y.black - (x.white + x.black));
  console.error(`${id}: ${jobs.length} games over ${players.length} settings`);

  const results = [];
  const times = {};
  const n = Math.min(Number(args.jobs ?? Math.max(1, availableParallelism() - 1)), jobs.length);
  const file = fileURLToPath(import.meta.url);
  await new Promise((resolve) => {
    let next = 0;
    let live = n;
    for (let w = 0; w < n; w++) {
      const worker = new Worker(file, { workerData: { game: id }, execArgv: ['--import', 'tsx'] });
      const feed = () => (next < jobs.length ? worker.postMessage(jobs[next++]) : (worker.postMessage('done'), void 0));
      worker.on('message', (m) => {
        if (m !== 'ready') {
          results.push(m);
          for (const [b, ts] of Object.entries(m.times)) (times[b] ??= []).push(...ts);
          if (results.length % 50 === 0) console.error(`  ${results.length}/${jobs.length}`);
        }
        feed();
      });
      worker.on('exit', () => --live === 0 && resolve());
      worker.on('error', (e) => {
        console.error(e);
        process.exit(1);
      });
    }
  });

  const games = results.map((r) => ({ white: r.job.white, black: r.job.black, score: r.score, plies: r.plies }));
  const elo = rate(players, games);
  const boots = Array.from({ length: 100 }, (_, b) => {
    const r = rng(b + 1);
    return rate(
      players,
      games.map(() => games[Math.floor(r() * games.length)]),
    );
  });
  const rows = players.map((p, i) => {
    const xs = boots.map((e) => e[i]).sort((a, b) => a - b);
    const ts = (times[p] ?? []).sort((a, b) => a - b);
    return {
      budget: p,
      elo: Math.round(elo[i]),
      lo: Math.round(xs[5]),
      hi: Math.round(xs[94]),
      games: games.filter((x) => x.white === p || x.black === p).length,
      msMean: ts.length ? +(ts.reduce((a, b) => a + b, 0) / ts.length).toFixed(1) : 0,
      msP95: ts.length ? +ts[Math.floor(ts.length * 0.95)].toFixed(1) : 0,
    };
  });
  const out = {
    game: id,
    current: g.BUDGET,
    perPair,
    rows,
    avgPlies: Math.round(games.reduce((a, x) => a + x.plies, 0) / games.length),
    draws: games.filter((x) => x.score === 0.5).length,
    total: games.length,
    games,
  };
  if (args.out) writeFileSync(args.out, JSON.stringify(out));
  console.log(`\n${id} (current budget ${g.BUDGET}; ${out.total} games, ${out.draws} draws, ${out.avgPlies} plies on average)`);
  console.log('budget    elo   (90% range)   games  ms/move mean  p95');
  for (const r of rows)
    console.log(
      `${String(r.budget || 'random').padStart(6)}${String(r.elo).padStart(7)}   (${r.lo}..${r.hi})`.padEnd(32) +
        `${String(r.games).padStart(6)}${String(r.msMean).padStart(12)}${String(r.msP95).padStart(8)}`,
    );
}

function defaultBudgets(current) {
  const out = new Set();
  for (const f of [1 / 128, 1 / 64, 1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4])
    out.add(Math.max(20, Math.round((current * f) / 10) * 10));
  return [...out];
}

/** Bradley-Terry strengths by minorisation-maximisation; draws count half a win each. Elo, random = 0. */
export function rate(players, games, iterations = 300) {
  const idx = new Map(players.map((p, i) => [p, i]));
  const n = players.length;
  const wins = new Array(n).fill(0);
  const played = Array.from({ length: n }, () => new Array(n).fill(0));
  for (const { white, black, score } of games) {
    const a = idx.get(white);
    const b = idx.get(black);
    wins[a] += score;
    wins[b] += 1 - score;
    played[a][b]++;
    played[b][a]++;
  }
  let gamma = new Array(n).fill(1);
  for (let it = 0; it < iterations; it++) {
    gamma = gamma.map((gi, i) => {
      let denom = 0;
      for (let j = 0; j < n; j++) if (j !== i && played[i][j]) denom += played[i][j] / (gi + gamma[j]);
      // A drawn game against an average player keeps a setting that never lost, or never won, finite.
      return denom ? (wins[i] + 0.5) / (denom + 1 / (gi + 1)) : gi;
    });
    const geo = Math.exp(gamma.reduce((a, x) => a + Math.log(x), 0) / n);
    gamma = gamma.map((x) => x / geo);
  }
  const elo = gamma.map((x) => 400 * Math.log10(x));
  const base = elo[0];
  return elo.map((e) => e - base);
}
