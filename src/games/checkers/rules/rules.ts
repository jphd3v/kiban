/**
 * Checkers, English draughts. Black moves first. A man steps one square diagonally forward and a king one
 * square either way. Capturing is compulsory, but the player chooses which capture; a capturing piece
 * keeps jumping while it can, jumps each piece once, and the jumped pieces leave the board when the
 * turn ends. A man reaching the far row is crowned, and that ends the turn. A player with no move, or no
 * piece, loses. The same position a third time with the same player to move is a draw, and so are forty
 * moves by each side with no capture and no man moved. There is no draw by agreement.
 */

export type Color = 'black' | 'white';
export const other = (c: Color): Color => (c === 'black' ? 'white' : 'black');

/** A square's piece: MAN or KING, plus WHITE for White's; EMPTY for none. */
export type Piece = number;
export const EMPTY = 0;
export const MAN = 1;
export const KING = 2;
export const WHITE = 4;

export const kindOf = (p: Piece) => p & 3;
export const colorOf = (p: Piece): Color | null => (p === EMPTY ? null : p & WHITE ? 'white' : 'black');

/**
 * The rules a game is played under, by number. Online games carry it, so an app meeting a higher
 * number knows a newer app made the game. Bump it when a rules change would replay a game differently.
 */
export const RULES_VERSION = 1;

/** Forty moves by each side. */
export const QUIET_LIMIT = 80;

/*
 * The 32 dark squares, numbered as game records do: square s is 1 + s, counted along the rows from
 * Black's back row (row 0, at the top seen from White) and, within a row, from White's left. Row 0's
 * squares are in columns 1, 3, 5, 7; the next row's in 0, 2, 4, 6.
 */
export const SQUARES = 32;
export const rowOf = (s: number) => s >> 2;
export const colOf = (s: number) => 2 * (s & 3) + (rowOf(s) % 2 === 0 ? 1 : 0);
export const squareName = (s: number) => String(s + 1);
const squareAt = (row: number, col: number) => (row < 0 || row > 7 || col < 0 || col > 7 ? -1 : row * 4 + (col >> 1));

export function squareFromName(name: string): number {
  const n = /^\d{1,2}$/.test(name) ? Number(name) : NaN;
  if (!(n >= 1 && n <= SQUARES)) throw new Error(`Not a square: ${name}`);
  return n - 1;
}

/** A turn: the square the piece starts on, then each square it lands on, one for a step. */
export interface Turn {
  path: readonly number[];
}

export type Move = (Turn & { color: Color }) | { color: Color; kind: 'resign' };

export type Result =
  { winner: Color; reason: 'captured' | 'blocked' | 'resignation' } | { winner: null; reason: 'repetition' | 'moveLimit' };

export interface Position {
  board: readonly Piece[];
  toPlay: Color;
  /** Half-moves since the last capture or man's move. */
  quiet: number;
}

export interface GameState extends Position {
  moves: readonly Move[];
  /** The keys of the positions since the last capture or man's move, this one last. */
  history: readonly string[];
  result?: Result;
}

export type IllegalReason = 'over' | 'outOfBounds' | 'notYours' | 'mustCapture' | 'unfinished' | 'illegal';

export type PlayResult = { ok: true; state: GameState } | { ok: false; reason: IllegalReason };

/* Directions: up-left, up-right (toward row 0, White's way), down-left, down-right (Black's way). */
const DIRECTIONS = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];
const ALL = [...Array(SQUARES).keys()];
/** The square next to each square in each direction, or -1. */
const STEP: readonly (readonly number[])[] = ALL.map((s) => DIRECTIONS.map(([dr, dc]) => squareAt(rowOf(s) + dr, colOf(s) + dc)));
/** The square two away in each direction, where a jump lands, or -1. */
const JUMP: readonly (readonly number[])[] = ALL.map((s) => DIRECTIONS.map(([dr, dc]) => squareAt(rowOf(s) + 2 * dr, colOf(s) + 2 * dc)));

/** The directions a piece moves in: a man only forward. */
function directionsOf(piece: Piece): readonly number[] {
  if (kindOf(piece) === KING) return [0, 1, 2, 3];
  return piece & WHITE ? [0, 1] : [2, 3];
}

const crowningRow = (c: Color) => (c === 'black' ? 7 : 0);

/** The square jumped between two squares a jump apart, or -1 when they are not. */
function between(from: number, to: number): number {
  const d = JUMP[from].indexOf(to);
  return d < 0 ? -1 : STEP[from][d];
}

/** The squares a capturing path jumps, in order. */
export function jumped(path: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < path.length; i++) {
    const over = between(path[i - 1], path[i]);
    if (over >= 0) out.push(over);
  }
  return out;
}

/** Every complete capture of the piece on `from`, each path appended to `out`. */
function captures(board: Piece[], from: number, out: Turn[]) {
  const piece = board[from];
  const mine = colorOf(piece);
  const dirs = directionsOf(piece);
  const taken = new Set<number>();
  const path = [from];
  // The piece leaves its square for the turn, so a king may jump round and land where it began.
  board[from] = EMPTY;
  const extend = (at: number) => {
    let further = false;
    if (path.length === 1 || kindOf(piece) === KING || rowOf(at) !== crowningRow(mine!)) {
      for (const d of dirs) {
        const over = STEP[at][d];
        const land = JUMP[at][d];
        if (land < 0 || board[land] !== EMPTY || taken.has(over)) continue;
        const victim = board[over];
        if (victim === EMPTY || colorOf(victim) === mine) continue;
        further = true;
        taken.add(over);
        path.push(land);
        extend(land);
        path.pop();
        taken.delete(over);
      }
    }
    if (!further && path.length > 1) out.push({ path: path.slice() });
  };
  extend(from);
  board[from] = piece;
}

function captureTurns(p: Position): Turn[] {
  const board = p.board.slice();
  const out: Turn[] = [];
  for (let s = 0; s < SQUARES; s++) if (colorOf(board[s]) === p.toPlay) captures(board, s, out);
  return out;
}

function stepTurns(p: Position): Turn[] {
  const out: Turn[] = [];
  for (let s = 0; s < SQUARES; s++) {
    const piece = p.board[s];
    if (colorOf(piece) !== p.toPlay) continue;
    for (const d of directionsOf(piece)) {
      const to = STEP[s][d];
      if (to >= 0 && p.board[to] === EMPTY) out.push({ path: [s, to] });
    }
  }
  return out;
}

/** Every turn the player to move may make: only captures when there is one. */
export function legalTurns(p: Position | GameState): Turn[] {
  if ('result' in p && p.result) return [];
  const caps = captureTurns(p);
  return caps.length > 0 ? caps : stepTurns(p);
}

/** The squares of the pieces that can move now. */
export function movable(p: Position | GameState): number[] {
  return [...new Set(legalTurns(p).map((t) => t.path[0]))].sort((a, b) => a - b);
}

const startsWith = (path: readonly number[], prefix: readonly number[]) =>
  prefix.length <= path.length && prefix.every((s, i) => path[i] === s);

/** Where the piece can land next after the squares of `path` so far: how a turn is built tap by tap. */
export function nextSquares(p: Position | GameState, path: readonly number[]): number[] {
  const next = legalTurns(p).flatMap((t) => (t.path.length > path.length && startsWith(t.path, path) ? [t.path[path.length]] : []));
  return [...new Set(next)];
}

/** The position after a legal turn. */
export function apply(p: Position, t: Turn): Position {
  const board = p.board.slice();
  const from = t.path[0];
  const to = t.path[t.path.length - 1];
  let piece = board[from];
  const over = jumped(t.path);
  for (const s of over) board[s] = EMPTY;
  board[from] = EMPTY;
  if (kindOf(piece) === MAN && rowOf(to) === crowningRow(p.toPlay)) piece = KING | (piece & WHITE);
  board[to] = piece;
  const irreversible = over.length > 0 || kindOf(p.board[from]) === MAN;
  return { board, toPlay: other(p.toPlay), quiet: irreversible ? 0 : p.quiet + 1 };
}

/** The pieces and the side to move, as FEN: what makes positions the same. */
export const positionKey = (p: Position) => toFen(p);

/** How the game stands after a move to `p`, with the history including `p`. */
function judge(p: Position, history: readonly string[]): Result | undefined {
  if (legalTurns(p).length === 0) {
    const left = p.board.some((piece) => colorOf(piece) === p.toPlay);
    return { winner: other(p.toPlay), reason: left ? 'blocked' : 'captured' };
  }
  const last = history[history.length - 1];
  if (history.filter((k) => k === last).length >= 3) return { winner: null, reason: 'repetition' };
  if (p.quiet >= QUIET_LIMIT) return { winner: null, reason: 'moveLimit' };
  return undefined;
}

export function play(state: GameState, turn: Turn): PlayResult {
  if (state.result) return { ok: false, reason: 'over' };
  const path = turn.path;
  if (!path.every((s) => Number.isInteger(s) && s >= 0 && s < SQUARES)) return { ok: false, reason: 'outOfBounds' };
  if (path.length < 2) return { ok: false, reason: 'illegal' };
  if (colorOf(state.board[path[0]]) !== state.toPlay) return { ok: false, reason: 'notYours' };
  const turns = legalTurns(state);
  if (!turns.some((t) => t.path.length === path.length && startsWith(t.path, path))) {
    if (turns.some((t) => startsWith(t.path, path))) return { ok: false, reason: 'unfinished' };
    const isStep = path.length === 2 && STEP[path[0]].includes(path[1]) && state.board[path[1]] === EMPTY;
    const stepOk = stepTurns(state).some((t) => t.path[0] === path[0] && t.path[1] === path[1]);
    return { ok: false, reason: isStep && stepOk ? 'mustCapture' : 'illegal' };
  }
  const clean: Turn = { path: [...path] };
  const next = apply(state, clean);
  const key = positionKey(next);
  const history = next.quiet === 0 ? [key] : [...state.history, key];
  const result = judge(next, history);
  const moves = [...state.moves, { ...clean, color: state.toPlay }];
  return { ok: true, state: { ...next, moves, history, ...(result && { result }) } };
}

export function resign(state: GameState, color: Color): GameState {
  if (state.result) return state;
  return { ...state, moves: [...state.moves, { color, kind: 'resign' }], result: { winner: other(color), reason: 'resignation' } };
}

export const START_FEN = 'B:W21,22,23,24,25,26,27,28,29,30,31,32:B1,2,3,4,5,6,7,8,9,10,11,12';

/** The position in PDN's FEN: the side to move, then each side's squares, K before a king's. */
export function toFen(p: Position): string {
  const side = (c: Color) =>
    ALL.filter((s) => colorOf(p.board[s]) === c)
      .map((s) => (kindOf(p.board[s]) === KING ? 'K' : '') + squareName(s))
      .join(',');
  return `${p.toPlay === 'black' ? 'B' : 'W'}:W${side('white')}:B${side('black')}`;
}

/** A game starting from a position in PDN's FEN, which may list squares as ranges (`1-12`). */
export function fromFen(fen: string): GameState {
  const bad = () => new Error(`Not a FEN: ${fen}`);
  const text = /^\[FEN "(.*)"\]$/.exec(fen.trim())?.[1] ?? fen.trim();
  const [turn, ...sides] = text.replace(/\.$/, '').split(':');
  if ((turn !== 'B' && turn !== 'W') || sides.length !== 2) throw bad();
  const board = Array<Piece>(SQUARES).fill(EMPTY);
  for (const field of sides) {
    const white = field[0] === 'W';
    if (!white && field[0] !== 'B') throw bad();
    for (const item of field.slice(1).split(',').filter(Boolean)) {
      const m = /^(K?)(\d{1,2})(?:-(\d{1,2}))?$/.exec(item);
      if (!m) throw bad();
      const first = squareFromName(m[2]);
      const last = m[3] ? squareFromName(m[3]) : first;
      for (let s = first; s <= last; s++) {
        if (board[s] !== EMPTY) throw bad();
        board[s] = (m[1] ? KING : MAN) | (white ? WHITE : 0);
      }
    }
  }
  const position: Position = { board, toPlay: turn === 'B' ? 'black' : 'white', quiet: 0 };
  return { ...position, moves: [], history: [positionKey(position)] };
}

export const newGame = (): GameState => fromFen(START_FEN);

/** The game the moves make; throws on a move the rules refuse, or one out of turn. */
export function replay(moves: readonly Move[]): GameState {
  return moves.reduce((state, move) => {
    if ('kind' in move) {
      if (state.result) throw new Error('Resigned after the end');
      return resign(state, move.color);
    }
    if (move.color !== state.toPlay) throw new Error(`Out of turn: ${move.color}`);
    const r = play(state, { path: move.path });
    if (!r.ok) throw new Error(`Refused move ${move.path.map(squareName).join('-')}: ${r.reason}`);
    return r.state;
  }, newGame());
}
