/**
 * Nine Men's Morris. The board is three nested squares joined at their midpoints: 24 points. White
 * and Black each place nine pieces in turn, White first, then move them along the lines to an empty
 * neighbour; a player down to three pieces may fly to any empty point. Three in a row along a line is
 * a mill, and whoever closes one removes one of the other player's pieces, not one in a mill unless
 * all of them are. A player left with two pieces, or with none able to move, loses. Fifty moves in a
 * row without a mill once all pieces are placed make a draw. Either player may resign.
 */

export type Color = 'white' | 'black';
export const EMPTY = 0;
export const WHITE = 1;
export const BLACK = 2;
export type Cell = typeof EMPTY | typeof WHITE | typeof BLACK;

export const POINTS = 24;
export const PIECES = 9;
/** Moves in a row without a mill, after placing, that end the game in a draw. */
export const QUIET_LIMIT = 50;

/**
 * The rules a game is played under, by number. Online games carry it, so an app meeting a higher
 * number knows a newer app made the game. Bump it when a rules change would replay a game differently.
 */
export const RULES_VERSION = 1;

export const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');
export const cellOf = (c: Color): Cell => (c === 'white' ? WHITE : BLACK);

/*
 * Point p is on ring p >> 3 (0 outer, 1 middle, 2 inner) at position p & 7, clockwise from the ring's
 * top-left corner: even positions are corners, odd ones midpoints, and midpoints join the next ring.
 */

/** A point's place on the 7×7 grid the board is drawn on: column from the left, row from the top. */
export function gridOf(p: number): { column: number; row: number } {
  const ring = p >> 3;
  const near = ring;
  const far = 6 - ring;
  const spots = [
    [near, near],
    [3, near],
    [far, near],
    [far, 3],
    [far, far],
    [3, far],
    [near, far],
    [near, 3],
  ];
  const [column, row] = spots[p & 7];
  return { column, row };
}

/** A point's name in the usual notation: column a–g from the left, row 1–7 from the bottom. */
export function pointName(p: number): string {
  const { column, row } = gridOf(p);
  return `${'abcdefg'[column]}${7 - row}`;
}

const NAMES = Array.from({ length: POINTS }, (_, p) => pointName(p));

export function pointFromName(name: string): number {
  const p = NAMES.indexOf(name.toLowerCase());
  if (p < 0) throw new Error(`Not a point: ${name}`);
  return p;
}

export const ADJACENT: readonly (readonly number[])[] = Array.from({ length: POINTS }, (_, p) => {
  const ring = p >> 3;
  const at = p & 7;
  const near = [ring * 8 + ((at + 1) & 7), ring * 8 + ((at + 7) & 7)];
  if (at % 2 === 1) {
    if (ring > 0) near.push(p - 8);
    if (ring < 2) near.push(p + 8);
  }
  return near.sort((a, b) => a - b);
});

export const MILLS: readonly (readonly number[])[] = [
  ...[0, 1, 2].flatMap((ring) => [0, 2, 4, 6].map((at) => [at, at + 1, (at + 2) & 7].map((a) => ring * 8 + a))),
  ...[1, 3, 5, 7].map((at) => [at, at + 8, at + 16]),
];

const MILLS_THROUGH = Array.from({ length: POINTS }, (_, p) => MILLS.filter((m) => m.includes(p)));

/** One player's turn: a placement or a move, and the piece it removes when it closes a mill. */
export type Turn = { kind: 'place'; to: number; remove?: number } | { kind: 'move'; from: number; to: number; remove?: number };

export type Move = (Turn & { color: Color }) | { color: Color; kind: 'resign' };

export type Result = { winner: Color; reason: 'pieces' | 'blocked' | 'resignation' } | { winner: null; reason: 'draw' };

export interface GameState {
  board: readonly Cell[];
  toPlay: Color;
  /** Pieces each player has yet to place. */
  inHand: Readonly<Record<Color, number>>;
  /** Moves in a row, after placing, without a mill. */
  quiet: number;
  moves: readonly Move[];
  result?: Result;
  /** The points of the mill (or two) the last turn closed. */
  mill?: readonly number[];
}

export type IllegalReason =
  | 'over'
  | 'outOfBounds'
  | 'occupied'
  | 'notYours'
  | 'notAdjacent'
  | 'mustPlace'
  | 'mustMove'
  | 'removeRequired'
  | 'cannotRemove'
  | 'noMill';

export type PlayResult = { ok: true; state: GameState } | { ok: false; reason: IllegalReason };

export const newGame = (): GameState => ({
  board: Array<Cell>(POINTS).fill(EMPTY),
  toPlay: 'white',
  inHand: { white: PIECES, black: PIECES },
  quiet: 0,
  moves: [],
});

const count = (board: readonly Cell[], cell: Cell) => board.reduce<number>((n, c) => n + (c === cell ? 1 : 0), 0);

export function phaseOf(state: GameState, color: Color): 'placing' | 'moving' | 'flying' {
  if (state.inHand[color] > 0) return 'placing';
  return count(state.board, cellOf(color)) === 3 ? 'flying' : 'moving';
}

/** Where the player to play may put a piece: anywhere empty when placing, else from `from`. */
export function targets(state: GameState, from?: number): number[] {
  const empty = (p: number) => state.board[p] === EMPTY;
  const phase = phaseOf(state, state.toPlay);
  if (phase === 'placing' || from === undefined) return phase === 'placing' ? [...Array(POINTS).keys()].filter(empty) : [];
  if (state.board[from] !== cellOf(state.toPlay)) return [];
  return phase === 'flying' ? [...Array(POINTS).keys()].filter(empty) : ADJACENT[from].filter(empty);
}

const inMill = (board: readonly Cell[], p: number) => MILLS_THROUGH[p].some((m) => m.every((q) => board[q] === board[p]));

/** The pieces of `color` that may be removed: those outside mills, or all when every one is in a mill. */
export function removable(board: readonly Cell[], color: Color): number[] {
  const mine = [...Array(POINTS).keys()].filter((p) => board[p] === cellOf(color));
  const free = mine.filter((p) => !inMill(board, p));
  return free.length > 0 ? free : mine;
}

export type StepResult = { ok: true; board: Cell[]; mill: number[] | null } | { ok: false; reason: IllegalReason };

/** The board after a turn's placement or move, before its removal, and the mill it closes, if any. */
export function step(state: GameState, turn: Turn): StepResult {
  if (state.result) return { ok: false, reason: 'over' };
  const onBoard = (p: number) => Number.isInteger(p) && p >= 0 && p < POINTS;
  const color = state.toPlay;
  const placing = state.inHand[color] > 0;
  if (turn.kind === 'place' && !placing) return { ok: false, reason: 'mustMove' };
  if (turn.kind === 'move' && placing) return { ok: false, reason: 'mustPlace' };
  if (!onBoard(turn.to) || (turn.kind === 'move' && !onBoard(turn.from))) return { ok: false, reason: 'outOfBounds' };
  if (turn.kind === 'move' && state.board[turn.from] !== cellOf(color)) return { ok: false, reason: 'notYours' };
  if (state.board[turn.to] !== EMPTY) return { ok: false, reason: 'occupied' };
  if (turn.kind === 'move' && phaseOf(state, color) === 'moving' && !ADJACENT[turn.from].includes(turn.to)) {
    return { ok: false, reason: 'notAdjacent' };
  }
  const board = state.board.slice();
  if (turn.kind === 'move') board[turn.from] = EMPTY;
  board[turn.to] = cellOf(color);
  const closed = MILLS_THROUGH[turn.to].filter((m) => m.every((q) => board[q] === board[turn.to]));
  const mill = closed.length > 0 ? [...new Set(closed.flat())].sort((a, b) => a - b) : null;
  return { ok: true, board, mill };
}

const canMove = (state: GameState, color: Color) => {
  if (state.inHand[color] > 0 || count(state.board, cellOf(color)) <= 3) return true;
  return state.board.some((c, p) => c === cellOf(color) && ADJACENT[p].some((q) => state.board[q] === EMPTY));
};

export function play(state: GameState, turn: Turn): PlayResult {
  const s = step(state, turn);
  if (!s.ok) return s;
  const color = state.toPlay;
  const them = other(color);
  const { board, mill } = s;
  if (turn.remove !== undefined) {
    if (!mill) return { ok: false, reason: 'noMill' };
    if (!removable(board, them).includes(turn.remove)) return { ok: false, reason: 'cannotRemove' };
    board[turn.remove] = EMPTY;
  } else if (mill && removable(board, them).length > 0) {
    return { ok: false, reason: 'removeRequired' };
  }
  const inHand = turn.kind === 'place' ? { ...state.inHand, [color]: state.inHand[color] - 1 } : state.inHand;
  const quiet = turn.kind === 'move' && !mill ? state.quiet + 1 : 0;
  const move = { ...turn, color } as Move;
  const next: GameState = { board, toPlay: them, inHand, quiet, moves: [...state.moves, move], ...(mill && { mill }) };
  const result: Result | undefined =
    count(board, cellOf(them)) + inHand[them] < 3
      ? { winner: color, reason: 'pieces' }
      : !canMove(next, them)
        ? { winner: color, reason: 'blocked' }
        : quiet >= QUIET_LIMIT
          ? { winner: null, reason: 'draw' }
          : undefined;
  return { ok: true, state: result ? { ...next, result } : next };
}

/** Every turn the player to play may take, one per removal choice after a mill. */
export function legalTurns(state: GameState): Turn[] {
  if (state.result) return [];
  const color = state.toPlay;
  const steps: Turn[] =
    state.inHand[color] > 0
      ? targets(state).map((to) => ({ kind: 'place', to }))
      : state.board.flatMap((c, from) =>
          c === cellOf(color) ? targets(state, from).map((to) => ({ kind: 'move' as const, from, to })) : [],
        );
  return steps.flatMap((t) => {
    const s = step(state, t);
    if (!s.ok) return [];
    const choices = s.mill ? removable(s.board, other(color)) : [];
    return choices.length > 0 ? choices.map((remove) => ({ ...t, remove })) : [t];
  });
}

export function resign(state: GameState, color: Color): GameState {
  if (state.result) return state;
  return { ...state, moves: [...state.moves, { color, kind: 'resign' }], result: { winner: other(color), reason: 'resignation' } };
}

/** The game the moves make; throws on a move the rules refuse, or one out of turn. */
export function replay(moves: readonly Move[]): GameState {
  return moves.reduce((state, move) => {
    if (move.kind === 'resign') {
      if (state.result) throw new Error('Resigned after the end');
      return resign(state, move.color);
    }
    if (move.color !== state.toPlay) throw new Error(`Out of turn: ${move.color}`);
    const turn: Turn = move.kind === 'place' ? { kind: 'place', to: move.to } : { kind: 'move', from: move.from, to: move.to };
    const r = play(state, move.remove === undefined ? turn : { ...turn, remove: move.remove });
    if (!r.ok) throw new Error(`Refused move ${JSON.stringify(turn)}: ${r.reason}`);
    return r.state;
  }, newGame());
}

/**
 * The 24 points as the server's board writes them (w for White, b for Black, . for empty), then the
 * side to play and the pieces White and Black have yet to place.
 */
export function toText(state: GameState): string {
  const board = state.board.map((c) => (c === WHITE ? 'w' : c === BLACK ? 'b' : '.')).join('');
  return `${board} ${state.toPlay === 'white' ? 'w' : 'b'} ${state.inHand.white} ${state.inHand.black}`;
}
