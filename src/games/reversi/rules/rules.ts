/**
 * Reversi, by the World Othello Federation's rules. The game starts from the fixed cross in the centre,
 * and Black moves first. A move puts a disc on an empty square so that it flanks one or more straight
 * lines of the opponent's discs, in any of the eight directions, and every disc so flanked turns over.
 * A player with no such move passes, and only then. The game ends when neither player can move; the
 * player with more discs wins, and the empty squares are counted for the winner. Equal counts draw.
 * A player may resign. There is no draw by agreement.
 */

export type Color = 'black' | 'white';
export const other = (c: Color): Color => (c === 'black' ? 'white' : 'black');

/** A square's disc. */
export type Disc = number;
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;

export const discOf = (c: Color): Disc => (c === 'black' ? BLACK : WHITE);
export const colorOf = (d: Disc): Color | null => (d === BLACK ? 'black' : d === WHITE ? 'white' : null);

/**
 * The rules a game is played under, by number. Online games carry it, so an app meeting a higher
 * number knows a newer app made the game. Bump it when a rules change would replay a game differently.
 */
export const RULES_VERSION = 1;

/*
 * The 64 squares, named as game records do: columns a to h from the left, rows 1 to 8 from the top,
 * with Black's first discs on d5 and e4. Square s is row s / 8 and column s % 8, so a1 is 0 and h8 63.
 */
export const SQUARES = 64;
export const rowOf = (s: number) => s >> 3;
export const colOf = (s: number) => s & 7;
export const squareName = (s: number) => 'abcdefgh'[colOf(s)] + String(rowOf(s) + 1);

export function squareFromName(name: string): number {
  const m = /^([a-h])([1-8])$/.exec(name.toLowerCase());
  if (!m) throw new Error(`Not a square: ${name}`);
  return (Number(m[2]) - 1) * 8 + 'abcdefgh'.indexOf(m[1]);
}

export type Move = { color: Color; square: number } | { color: Color; kind: 'resign' };

/**
 * How the game ended, with each side's score: its discs, and for the winner the empty squares too.
 * A resignation has no score.
 */
export type Result = { winner: Color | null; reason: 'count'; black: number; white: number } | { winner: Color; reason: 'resignation' };

export interface Position {
  board: readonly Disc[];
  toPlay: Color;
}

export interface GameState extends Position {
  /** The moves played; a pass is no move, since it follows from the rules. */
  moves: readonly Move[];
  /** The player who had to pass after the last move, so the same player moves again. */
  passed?: Color;
  result?: Result;
}

export type IllegalReason = 'over' | 'outOfBounds' | 'occupied' | 'noFlip';

export type PlayResult = { ok: true; state: GameState } | { ok: false; reason: IllegalReason };

const DIRECTIONS = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];
/*
 * From each square, the squares along each direction to the edge, nearest first, in flat typed arrays:
 * direction d of square s has RAY_LENGTH[s * 8 + d] squares, from RAY[(s * 8 + d) * 8]. The bot asks
 * these questions hundreds of times a position, and plain indexed loops over typed arrays are what
 * the phone's interpreter runs fastest.
 */
const RAY_LENGTH = new Int8Array(SQUARES * 8);
const RAY = new Int8Array(SQUARES * 64);
for (let s = 0; s < SQUARES; s++) {
  DIRECTIONS.forEach(([dr, dc], d) => {
    let n = 0;
    for (let r = rowOf(s) + dr, c = colOf(s) + dc; r >= 0 && r < 8 && c >= 0 && c < 8; r += dr, c += dc)
      RAY[(s * 8 + d) * 8 + n++] = r * 8 + c;
    RAY_LENGTH[s * 8 + d] = n;
  });
}

/** How many of `theirs` a disc of `mine` on the empty `square` closes in along direction `d`. */
function run(board: readonly Disc[], mine: Disc, theirs: Disc, square: number, d: number): number {
  const length = RAY_LENGTH[square * 8 + d];
  const base = (square * 8 + d) * 8;
  let i = 0;
  while (i < length && board[RAY[base + i]] === theirs) i++;
  return i > 0 && i < length && board[RAY[base + i]] === mine ? i : 0;
}

function legalFor(board: readonly Disc[], mine: Disc, theirs: Disc, square: number): boolean {
  if (board[square] !== EMPTY) return false;
  for (let d = 0; d < 8; d++) {
    const length = RAY_LENGTH[square * 8 + d];
    if (length < 2) continue;
    const base = (square * 8 + d) * 8;
    if (board[RAY[base]] !== theirs) continue;
    let i = 1;
    while (i < length && board[RAY[base + i]] === theirs) i++;
    if (i < length && board[RAY[base + i]] === mine) return true;
  }
  return false;
}

/** The discs a disc of `color` on `square` would turn over: none when the move isn't legal. */
export function flips(board: readonly Disc[], color: Color, square: number): number[] {
  if (board[square] !== EMPTY) return [];
  const mine = discOf(color);
  const theirs = discOf(other(color));
  const out: number[] = [];
  for (let d = 0; d < 8; d++) {
    const n = run(board, mine, theirs, square, d);
    for (let i = 0; i < n; i++) out.push(RAY[(square * 8 + d) * 8 + i]);
  }
  return out;
}

/** Whether a disc of `color` on `square` would turn any over: `flips` without building the list. */
export const isLegal = (board: readonly Disc[], color: Color, square: number) =>
  legalFor(board, discOf(color), discOf(other(color)), square);

/** How many squares `color` could play on. */
export function mobility(board: readonly Disc[], color: Color): number {
  const mine = discOf(color);
  const theirs = discOf(other(color));
  let n = 0;
  for (let s = 0; s < SQUARES; s++) if (legalFor(board, mine, theirs, s)) n++;
  return n;
}

function canMove(board: readonly Disc[], color: Color): boolean {
  const mine = discOf(color);
  const theirs = discOf(other(color));
  for (let s = 0; s < SQUARES; s++) if (legalFor(board, mine, theirs, s)) return true;
  return false;
}

/** The squares the player to move may play on, in order. */
export function legalSquares(p: Position | GameState): number[] {
  if ('result' in p && p.result) return [];
  const mine = discOf(p.toPlay);
  const theirs = discOf(other(p.toPlay));
  const out: number[] = [];
  for (let s = 0; s < SQUARES; s++) if (legalFor(p.board, mine, theirs, s)) out.push(s);
  return out;
}

/** Each side's discs on the board. */
export function counts(board: readonly Disc[]): { black: number; white: number } {
  let black = 0;
  let white = 0;
  for (const d of board) {
    if (d === BLACK) black++;
    else if (d === WHITE) white++;
  }
  return { black, white };
}

/** The result of a board where neither player can move: the empty squares go to the winner. */
export function countResult(board: readonly Disc[]): Result {
  const { black, white } = counts(board);
  const empty = SQUARES - black - white;
  if (black === white) return { winner: null, reason: 'count', black: black + empty / 2, white: white + empty / 2 };
  const winner: Color = black > white ? 'black' : 'white';
  return winner === 'black'
    ? { winner, reason: 'count', black: black + empty, white }
    : { winner, reason: 'count', black, white: white + empty };
}

/**
 * The position after a legal move, with the turn passed on: to the opponent if they can move, else
 * back to the mover, who then moves again. `over` when neither can.
 */
export function advance(p: Position, square: number): { position: Position; passed: boolean; over: boolean } {
  const board = p.board.slice();
  const mine = discOf(p.toPlay);
  const theirs = discOf(other(p.toPlay));
  for (let d = 0; d < 8; d++) {
    const n = run(p.board, mine, theirs, square, d);
    for (let i = 0; i < n; i++) board[RAY[(square * 8 + d) * 8 + i]] = mine;
  }
  board[square] = mine;
  const them = other(p.toPlay);
  if (canMove(board, them)) return { position: { board, toPlay: them }, passed: false, over: false };
  const again = canMove(board, p.toPlay);
  return { position: { board, toPlay: again ? p.toPlay : them }, passed: again, over: !again };
}

export function play(state: GameState, square: number): PlayResult {
  if (state.result) return { ok: false, reason: 'over' };
  if (!(Number.isInteger(square) && square >= 0 && square < SQUARES)) return { ok: false, reason: 'outOfBounds' };
  if (state.board[square] !== EMPTY) return { ok: false, reason: 'occupied' };
  if (!isLegal(state.board, state.toPlay, square)) return { ok: false, reason: 'noFlip' };
  const { position, passed, over } = advance(state, square);
  const moves = [...state.moves, { color: state.toPlay, square }];
  return {
    ok: true,
    state: {
      ...position,
      moves,
      ...(passed && { passed: other(state.toPlay) }),
      ...(over && { result: countResult(position.board) }),
    },
  };
}

export function resign(state: GameState, color: Color): GameState {
  if (state.result) return state;
  return {
    ...state,
    passed: undefined,
    moves: [...state.moves, { color, kind: 'resign' }],
    result: { winner: other(color), reason: 'resignation' },
  };
}

/** The board as 64 characters from a1 to h8, X for Black, O for White and - for empty, then the side to move. */
export function toText(p: Position): string {
  return p.board.map((d) => (d === BLACK ? 'X' : d === WHITE ? 'O' : '-')).join('') + ' ' + (p.toPlay === 'black' ? 'X' : 'O');
}

/** A game starting from a position written as `toText` writes it. */
export function fromText(text: string): GameState {
  const m = /^([-XO]{64}) ([XO])$/.exec(text.trim());
  if (!m) throw new Error(`Not a position: ${text}`);
  const board = [...m[1]].map((ch) => (ch === 'X' ? BLACK : ch === 'O' ? WHITE : EMPTY));
  return { board, toPlay: m[2] === 'X' ? 'black' : 'white', moves: [] };
}

export const START = '---------------------------OX------XO--------------------------- X';

export const newGame = (): GameState => fromText(START);

/** The game the moves make; throws on a move the rules refuse, or one out of turn. */
export function replay(moves: readonly Move[]): GameState {
  return moves.reduce((state, move) => {
    if ('kind' in move) {
      if (state.result) throw new Error('Resigned after the end');
      return resign(state, move.color);
    }
    if (move.color !== state.toPlay) throw new Error(`Out of turn: ${move.color}`);
    const r = play(state, move.square);
    if (!r.ok) throw new Error(`Refused move ${squareName(move.square)}: ${r.reason}`);
    return r.state;
  }, newGame());
}

/** The moves as a game record writes them, such as `f5d6c3`: passes leave no mark. */
export const toTranscript = (moves: readonly Move[]) => moves.map((m) => ('square' in m ? squareName(m.square) : '')).join('');

/** The game a transcript makes from the start, with each pass taken as the rules require. */
export function fromTranscript(transcript: string): GameState {
  const text = transcript.replace(/\s+/g, '');
  if (!/^([a-hA-H][1-8])*$/.test(text)) throw new Error(`Not a transcript: ${transcript}`);
  let state = newGame();
  for (let i = 0; i < text.length; i += 2) {
    const name = text.slice(i, i + 2);
    const r = play(state, squareFromName(name));
    if (!r.ok) throw new Error(`Move ${i / 2 + 1}, ${name}: ${r.reason}`);
    state = r.state;
  }
  return state;
}
