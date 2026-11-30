// Chess: the bot at each budget plays Stockfish's UCI_Elo mode (`stockfish` on the PATH), and each
// budget's Elo is read off its score against each Stockfish level. Offline analysis only.
// UCI_Elo is calibrated for longer games than these, so the numbers place the bot on Stockfish's
// scale for this move time; they are not a rating on any server.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import * as rules from '../src/games/chess/rules/rules.ts';
import * as bot from '../src/games/chess/rules/bot.ts';

const MAX_PLIES = 300;
const uci = (t) => `${rules.squareName(t.from)}${rules.squareName(t.to)}${t.promotion ?? ''}`;

function engine(elo) {
  const p = spawn('stockfish', [], { stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '';
  let waiting = null;
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (waiting && waiting.until(line)) {
        const w = waiting;
        waiting = null;
        w.resolve(line);
      }
    }
  });
  const send = (s) => p.stdin.write(`${s}\n`);
  const ask = (cmd, until) => new Promise((resolve) => ((waiting = { until, resolve }), send(cmd)));
  send('uci');
  send('setoption name Threads value 1');
  send('setoption name UCI_LimitStrength value true');
  send(`setoption name UCI_Elo value ${elo}`);
  send('isready');
  return {
    ready: ask('isready', (l) => l === 'readyok'),
    move: async (moves, ms) =>
      (await ask(`position startpos moves ${moves.join(' ')}\ngo movetime ${ms}`, (l) => l.startsWith('bestmove'))).split(' ')[1],
    quit: () => (send('quit'), p.kill()),
  };
}

async function game(budget, elo, ms, botWhite, seed, sf) {
  let state = rules.newGame();
  const played = [];
  for (let ply = 0; !state.result && ply < MAX_PLIES; ply++) {
    const botsTurn = (state.toPlay === 'white') === botWhite;
    let turn;
    if (botsTurn) turn = bot.botTurn(state, seed * 1009 + ply, budget);
    else {
      const name = await sf.move(played, ms);
      turn = rules.legalTurns(state).find((t) => uci(t) === name);
      if (!turn) throw new Error(`Stockfish played ${name}, not a legal move here`);
    }
    const r = rules.play(state, turn);
    if (!r.ok) throw new Error(r.reason);
    state = r.state;
    played.push(uci(turn));
  }
  if (!state.result || state.result.winner === null) return 0.5;
  return (state.result.winner === 'white') === botWhite ? 1 : 0;
}

export async function run(args) {
  const budgets = String(args.budgets ?? '50,190,750,3000,12000,48000')
    .split(',')
    .map(Number);
  const levels = String(args.levels ?? '1320,1600,1900,2200,2500')
    .split(',')
    .map(Number);
  const per = Number(args.games ?? 20);
  const ms = Number(args.movetime ?? 100);
  const jobs = [];
  for (const b of budgets) for (const e of levels) for (let k = 0; k < per; k++) jobs.push({ b, e, k });
  const scores = {};
  let next = 0;
  const worker = async () => {
    const engines = new Map();
    for (let j = next++; j < jobs.length; j = next++) {
      const { b, e, k } = jobs[j];
      if (!engines.has(e)) {
        const sf = engine(e);
        await sf.ready;
        engines.set(e, sf);
      }
      const sf = engines.get(e);
      const s = await game(b, e, ms, k % 2 === 0, k + 1, sf);
      ((scores[b] ??= {})[e] ??= []).push(s);
    }
    for (const sf of engines.values()) sf.quit();
  };
  await Promise.all(Array.from({ length: Math.min(jobs.length, Math.max(1, Math.floor(availableParallelism() / 2))) }, worker));

  const rows = budgets.map((b) => {
    const per = levels.map((e) => {
      const xs = scores[b][e];
      const s = Math.min(0.98, Math.max(0.02, xs.reduce((a, x) => a + x, 0) / xs.length));
      return { level: e, score: +s.toFixed(2), elo: e - 400 * Math.log10(1 / s - 1), weight: s * (1 - s) };
    });
    // Levels that decide nothing (all won or all lost) say little, so each counts by s(1 - s).
    const wsum = per.reduce((a, x) => a + x.weight, 0);
    return { budget: b, elo: Math.round(per.reduce((a, x) => a + x.elo * x.weight, 0) / wsum), per };
  });
  if (args.out) writeFileSync(args.out, JSON.stringify({ movetime: ms, levels, rows }));
  console.log(`\nchess against Stockfish UCI_Elo (${ms} ms a move, ${per} games per level)`);
  console.log(`budget   Elo   ${levels.map((l) => String(l).padStart(5)).join('')}   (score at each level)`);
  for (const r of rows)
    console.log(
      `${String(r.budget).padStart(6)}${String(r.elo).padStart(7)}   ${r.per.map((x) => x.score.toFixed(2).padStart(5)).join('')}`,
    );
}
