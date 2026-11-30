/**
 * How a move looks to the player's own bot (`src/games/go/ownBot.ts`): numbers for the moves the network
 * likes best, and the network's liking itself. Pure, like the rules it reads.
 */
import type { NetReading } from './katago';
import { chainAt, EMPTY, GameState, legalPoints, neighbors, play } from './rules';

/** A point, or null for a pass. */
export type Candidate = number | null;

/** The moves considered at each position: the network's likeliest, which hold nearly every move a player makes. */
export const TOP = 30;

export const STYLE_NAMES = [
  'line1',
  'line2',
  'line3',
  'line4',
  'near',
  'region',
  'captures',
  'own',
  'enemy',
  'liberties',
  'selfAtari',
  'atari',
  'pass',
] as const;

/** The style numbers and then the network's log-probability of the move. */
export const FEATURES = STYLE_NAMES.length + 1;

/** Where the weights start: no style, and the network's opinion taken as it is. */
export const PRIOR: readonly number[] = [...new Array<number>(STYLE_NAMES.length).fill(0), 1];

const at = (name: (typeof STYLE_NAMES)[number]) => STYLE_NAMES.indexOf(name);

/** The point of the last stone played, or null at the start and after a pass. */
export function lastPoint(state: GameState): number | null {
  const m = state.moves[state.moves.length - 1];
  return m?.kind === 'play' ? m.point : null;
}

/** The network's likeliest moves, a pass among them, most liked first. */
export function candidates(state: GameState, reading: NetReading, top = TOP): Candidate[] {
  const pass = state.size * state.size;
  const liked = (c: Candidate) => reading.policy[c === null ? pass : c];
  return [...legalPoints(state), null].sort((a, b) => liked(b) - liked(a)).slice(0, top);
}

/** The points the own bot may play: the network's likeliest, none ruled out by how little the network likes it, which the learned weights settle. */
export function playable(state: GameState, reading: NetReading): number[] {
  return candidates(state, reading).filter((c): c is number => c !== null);
}

/** The numbers describing `move` for the player to move in `state`. */
export function styleOf(state: GameState, move: Candidate, last: number | null): number[] {
  const f = new Array<number>(STYLE_NAMES.length).fill(0);
  if (move === null) {
    f[at('pass')] = 1;
    return f;
  }
  const n = state.size;
  const [row, col] = [Math.floor(move / n), move % n];
  const line = Math.min(row, col, n - 1 - row, n - 1 - col) + 1;
  if (line <= 4) f[line - 1] = 1;
  if (last !== null) {
    const d = Math.abs(Math.floor(last / n) - row) + Math.abs((last % n) - col);
    f[at('near')] = d <= 2 ? 1 : 0;
    f[at('region')] = d <= 5 ? 1 : 0;
  }
  const played = play(state, move);
  if (!played.ok) return f;
  const after = played.state;
  const stones = (s: GameState) => s.board.filter((x) => x !== EMPTY).length;
  f[at('captures')] = Math.min(5, Math.max(0, stones(state) + 1 - stones(after))) / 5;
  let own = 0;
  let enemy = 0;
  let atari = 0;
  for (const q of neighbors(n, move)) {
    const s = after.board[q];
    if (s === EMPTY) continue;
    if (s === after.board[move]) own++;
    else {
      enemy++;
      if (chainAt(after.board, n, q).liberties.size === 1) atari = 1;
    }
  }
  f[at('own')] = own / 4;
  f[at('enemy')] = enemy / 4;
  const liberties = chainAt(after.board, n, move).liberties.size;
  f[at('liberties')] = Math.min(liberties, 6) / 6;
  f[at('selfAtari')] = liberties === 1 ? 1 : 0;
  f[at('atari')] = atari;
  return f;
}

/** Each candidate as its style numbers and then the log of the network's probability for it. */
export function candidateFeatures(state: GameState, reading: NetReading, list: readonly Candidate[], last = lastPoint(state)): number[][] {
  const pass = state.size * state.size;
  return list.map((c) => [...styleOf(state, c, last), Math.log(Math.max(reading.policy[c === null ? pass : c], 1e-9))]);
}

/**
 * A decision of the player's at `state`: the candidates and the index of the move they played. A move
 * the network ranked lower than the candidates is added, so it still counts.
 */
export function decisionAt(state: GameState, reading: NetReading, played: Candidate): { candidates: number[][]; chosen: number } {
  const list = candidates(state, reading);
  let chosen = list.indexOf(played);
  if (chosen < 0) chosen = list.push(played) - 1;
  return { candidates: candidateFeatures(state, reading, list), chosen };
}
