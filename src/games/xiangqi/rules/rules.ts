/**
 * Xiangqi, Chinese chess. Red moves first; a player may make only moves that leave their own general
 * out of check, and the two generals may never face each other on a file with nothing between them.
 * A player with no legal move loses, in check or not. A position that comes for the third time ends
 * the game: the player who gave check with every move since it first came loses, and otherwise it is
 * a draw. Sixty moves by each side with no capture is a draw, and so is a board where neither side has
 * a piece that can cross the river. There is no draw by agreement and no rule about chasing.
 */

export type Color = 'red' | 'black';
export const other = (c: Color): Color => (c === 'red' ? 'black' : 'red');

/** A point's piece: its kind, plus BLACK for Black's; EMPTY for none. */
export type Piece = number;
export const EMPTY = 0;
export const SOLDIER = 1;
export const ADVISOR = 2;
export const ELEPHANT = 3;
export const HORSE = 4;
export const CHARIOT = 5;
export const CANNON = 6;
export const GENERAL = 7;
export const BLACK = 8;

export const kindOf = (p: Piece) => p & 7;
export const colorOf = (p: Piece): Color | null => (p === EMPTY ? null : p & BLACK ? 'black' : 'red');
const side = (c: Color) => (c === 'red' ? 0 : BLACK);

/**
 * The rules a game is played under, by number. Online games carry it, so an app meeting a higher
 * number knows a newer app made the game. Bump it when a rules change would replay a game differently.
 */
export const RULES_VERSION = 1;

/** Sixty moves by each side. */
export const QUIET_LIMIT = 120;

/* Point p is file p % 9 (a–i, from Red's left) and rank p / 9 (0–9, from Red's side): a0 is 0, i9 89. */
export const POINTS = 90;
const FILES = 'abcdefghi';
export const fileOf = (p: number) => p % 9;
export const rankOf = (p: number) => Math.floor(p / 9);
export const pointName = (p: number) => `${FILES[fileOf(p)]}${rankOf(p)}`;

export function pointFromName(name: string): number {
  const m = /^([a-i])([0-9])$/.exec(name.toLowerCase());
  if (!m) throw new Error(`Not a point: ${name}`);
  return FILES.indexOf(m[1]) + Number(m[2]) * 9;
}

/** Whether a point is on Red's side of the river. */
const redHalf = (p: number) => p < 45;
const inPalace = (p: number) => fileOf(p) >= 3 && fileOf(p) <= 5 && (rankOf(p) <= 2 || rankOf(p) >= 7);

export interface Turn {
  from: number;
  to: number;
}

export type Move = (Turn & { color: Color }) | { color: Color; kind: 'resign' };

export type Result =
  | { winner: Color; reason: 'checkmate' | 'stalemate' | 'perpetualCheck' | 'resignation' }
  | { winner: null; reason: 'material' | 'repetition' | 'moveLimit' };

export interface Position {
  board: readonly Piece[];
  toPlay: Color;
  /** Half-moves since the last capture. */
  halfmoves: number;
  fullmoves: number;
}

/** A position a game passed through: its key, and whether the move into it gave check. */
export interface Seen {
  key: string;
  check: boolean;
}

export interface GameState extends Position {
  moves: readonly Move[];
  /** The positions since the last capture or soldier moving forward, this one last. */
  history: readonly Seen[];
  result?: Result;
}

export type IllegalReason = 'over' | 'outOfBounds' | 'notYours' | 'illegal';

export type PlayResult = { ok: true; state: GameState } | { ok: false; reason: IllegalReason };

/* Precomputed reach from every point. */
const ALL = [...Array(POINTS).keys()];
const offset = (p: number, df: number, dr: number) => {
  const f = fileOf(p) + df;
  const r = rankOf(p) + dr;
  return f >= 0 && f < 9 && r >= 0 && r < 10 ? r * 9 + f : -1;
};
const ray = (p: number, df: number, dr: number) => {
  const out: number[] = [];
  for (let t = offset(p, df, dr); t >= 0; t = offset(t, df, dr)) out.push(t);
  return out;
};
const ORTHOGONAL = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const DIAGONAL = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const HORSE_STEPS = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];

/** The four lines from each point: along the rank, then along the file (up, then down). */
export const LINES: readonly (readonly number[])[][] = ALL.map((p) => ORTHOGONAL.map(([df, dr]) => ray(p, df, dr)));

/** A horse's moves from each point, each with the point next to it that blocks the move when taken. */
export const HORSE_MOVES: readonly (readonly [number, number])[][] = ALL.map((p) =>
  HORSE_STEPS.flatMap(([df, dr]): [number, number][] => {
    const to = offset(p, df, dr);
    return to < 0 ? [] : [[to, offset(p, Math.abs(df) === 2 ? df / 2 : 0, Math.abs(dr) === 2 ? dr / 2 : 0)]];
  }),
);

/** The points a horse checks each point from, each with the point that blocks it. */
const HORSE_ATTACKS: readonly (readonly [number, number])[][] = ALL.map((s) =>
  ALL.flatMap((h) => HORSE_MOVES[h].filter(([to]) => to === s).map(([, leg]): [number, number] => [h, leg])),
);

/** An elephant's moves, kept on its own side of the river, each with the point between that blocks it. */
export const ELEPHANT_MOVES: readonly (readonly [number, number])[][] = ALL.map((p) =>
  DIAGONAL.flatMap(([df, dr]): [number, number][] => {
    const to = offset(p, 2 * df, 2 * dr);
    return to < 0 || redHalf(to) !== redHalf(p) ? [] : [[to, offset(p, df, dr)]];
  }),
);

const steps = (moves: number[][]) =>
  ALL.map((p) => moves.map(([df, dr]) => offset(p, df, dr)).filter((t) => t >= 0 && inPalace(p) && inPalace(t)));
export const ADVISOR_MOVES: readonly (readonly number[])[] = steps(DIAGONAL);
export const GENERAL_MOVES: readonly (readonly number[])[] = steps(ORTHOGONAL);

/** Whether a soldier of `c` on `p` has crossed the river, and may move sideways. */
const crossed = (p: number, c: Color) => redHalf(p) === (c === 'black');

export const generalPoint = (board: readonly Piece[], c: Color) => board.indexOf(GENERAL | side(c));

/**
 * Whether `by` attacks the general on `s`. A general on the same file with nothing between counts as an
 * attack, which is what keeps the generals from facing; so this answers only for a general's point.
 */
function attacked(board: readonly Piece[], s: number, by: Color): boolean {
  const own = side(by);
  const lines = LINES[s];
  for (let d = 0; d < 4; d++) {
    const line = lines[d];
    let i = 0;
    for (; i < line.length; i++) {
      const p = board[line[i]];
      if (p === EMPTY) continue;
      if (p === (CHARIOT | own) || (d >= 2 && p === (GENERAL | own))) return true;
      break;
    }
    for (i++; i < line.length; i++) {
      const p = board[line[i]];
      if (p === EMPTY) continue;
      if (p === (CANNON | own)) return true;
      break;
    }
  }
  for (const [h, leg] of HORSE_ATTACKS[s]) if (board[h] === (HORSE | own) && board[leg] === EMPTY) return true;
  const soldier = SOLDIER | own;
  const behind = by === 'red' ? s - 9 : s + 9;
  if (behind >= 0 && behind < POINTS && board[behind] === soldier) return true;
  const f = fileOf(s);
  if (f > 0 && board[s - 1] === soldier && crossed(s - 1, by)) return true;
  if (f < 8 && board[s + 1] === soldier && crossed(s + 1, by)) return true;
  // Advisors and elephants never leave their own side, so they never reach the other general.
  return false;
}

/** Whether the player to move is in check. */
export const inCheck = (p: Position) => attacked(p.board, generalPoint(p.board, p.toPlay), other(p.toPlay));

/** Moves that follow how the pieces move, before checking that the general is left safe. */
function pseudoTurns(p: Position, capturesOnly = false): Turn[] {
  const { board, toPlay } = p;
  const own = side(toPlay);
  const out: Turn[] = [];
  const isThem = (t: number) => board[t] !== EMPTY && (board[t] & BLACK) !== own;
  const step = (from: number, to: number) => {
    if (board[to] === EMPTY ? !capturesOnly : isThem(to)) out.push({ from, to });
  };
  for (let from = 0; from < POINTS; from++) {
    const piece = board[from];
    if (piece === EMPTY || (piece & BLACK) !== own) continue;
    switch (kindOf(piece)) {
      case SOLDIER: {
        const ahead = toPlay === 'red' ? from + 9 : from - 9;
        if (ahead >= 0 && ahead < POINTS) step(from, ahead);
        if (crossed(from, toPlay)) {
          if (fileOf(from) > 0) step(from, from - 1);
          if (fileOf(from) < 8) step(from, from + 1);
        }
        break;
      }
      case ADVISOR:
        for (const to of ADVISOR_MOVES[from]) step(from, to);
        break;
      case GENERAL:
        for (const to of GENERAL_MOVES[from]) step(from, to);
        break;
      case ELEPHANT:
        for (const [to, eye] of ELEPHANT_MOVES[from]) if (board[eye] === EMPTY) step(from, to);
        break;
      case HORSE:
        for (const [to, leg] of HORSE_MOVES[from]) if (board[leg] === EMPTY) step(from, to);
        break;
      case CHARIOT:
        for (const line of LINES[from]) {
          for (const to of line) {
            if (board[to] === EMPTY) {
              if (!capturesOnly) out.push({ from, to });
            } else {
              if (isThem(to)) out.push({ from, to });
              break;
            }
          }
        }
        break;
      case CANNON:
        for (const line of LINES[from]) {
          let i = 0;
          for (; i < line.length && board[line[i]] === EMPTY; i++) if (!capturesOnly) out.push({ from, to: line[i] });
          for (i++; i < line.length; i++) {
            if (board[line[i]] === EMPTY) continue;
            if (isThem(line[i])) out.push({ from, to: line[i] });
            break;
          }
        }
        break;
    }
  }
  return out;
}

/** The position after a legal turn. */
export function apply(p: Position, t: Turn): Position {
  const board = p.board.slice();
  const capture = board[t.to] !== EMPTY;
  board[t.to] = board[t.from];
  board[t.from] = EMPTY;
  return {
    board,
    toPlay: other(p.toPlay),
    halfmoves: capture ? 0 : p.halfmoves + 1,
    fullmoves: p.fullmoves + (p.toPlay === 'black' ? 1 : 0),
  };
}

/** Every move the player to move may make. */
export function legalTurns(p: Position | GameState): Turn[] {
  if ('result' in p && p.result) return [];
  return legal(p, pseudoTurns(p));
}

/** The legal captures: what a search looks at to settle an exchange. */
export const legalCaptures = (p: Position) => legal(p, pseudoTurns(p, true));

function legal(p: Position, turns: Turn[]): Turn[] {
  const them = other(p.toPlay);
  const board = p.board.slice();
  const general = generalPoint(board, p.toPlay);
  return turns.filter((t) => {
    // Try the move on the board and take it back.
    const piece = board[t.from];
    const taken = board[t.to];
    board[t.from] = EMPTY;
    board[t.to] = piece;
    const safe = !attacked(board, t.from === general ? t.to : general, them);
    board[t.from] = piece;
    board[t.to] = taken;
    return safe;
  });
}

/** The points the piece on `from` may move to, for the player to move. */
export function targets(state: GameState, from: number): number[] {
  return legalTurns(state).flatMap((t) => (t.from === from ? [t.to] : []));
}

/** FEN's first two fields, the pieces and the side to move: what makes positions the same. */
export const positionKey = (p: Position) => fenFields(p).slice(0, 2).join(' ');

/** Whether neither side has a piece that can cross the river: no chariot, horse, cannon or soldier. */
function insufficient(board: readonly Piece[]): boolean {
  for (const piece of board) {
    const k = kindOf(piece);
    if (k === SOLDIER || k === HORSE || k === CHARIOT || k === CANNON) return false;
  }
  return true;
}

/**
 * How a repetition ends, if the last position of `history` is there for the third time: the player
 * who gave check with every move since that position first came loses; when both or neither did, it
 * is a draw. A key ends in the side to move, so the player who moved into a position is the other.
 */
export function repetition(history: readonly Seen[]): Result | undefined {
  const last = history[history.length - 1];
  const first = history.findIndex((s) => s.key === last.key);
  if (history.filter((s) => s.key === last.key).length < 3) return undefined;
  const since = history.slice(first + 1);
  const checkedAll = (mover: Color) => since.filter((s) => (s.key.endsWith(' w') ? 'black' : 'red') === mover).every((s) => s.check);
  const red = checkedAll('red');
  const black = checkedAll('black');
  if (red !== black) return { winner: red ? 'black' : 'red', reason: 'perpetualCheck' };
  return { winner: null, reason: 'repetition' };
}

/** How the game stands after a move to `p`, with the moves now open and the history including `p`. */
function judge(p: Position, turns: Turn[], history: readonly Seen[]): Result | undefined {
  if (turns.length === 0) return { winner: other(p.toPlay), reason: inCheck(p) ? 'checkmate' : 'stalemate' };
  if (insufficient(p.board)) return { winner: null, reason: 'material' };
  const repeated = repetition(history);
  if (repeated) return repeated;
  if (p.halfmoves >= QUIET_LIMIT) return { winner: null, reason: 'moveLimit' };
  return undefined;
}

export function play(state: GameState, turn: Turn): PlayResult {
  if (state.result) return { ok: false, reason: 'over' };
  const onBoard = (s: number) => Number.isInteger(s) && s >= 0 && s < POINTS;
  if (!onBoard(turn.from) || !onBoard(turn.to)) return { ok: false, reason: 'outOfBounds' };
  const piece = state.board[turn.from];
  if (colorOf(piece) !== state.toPlay) return { ok: false, reason: 'notYours' };
  if (!legalTurns(state).some((t) => t.from === turn.from && t.to === turn.to)) return { ok: false, reason: 'illegal' };
  const clean: Turn = { from: turn.from, to: turn.to };
  const next = apply(state, clean);
  const turns = legalTurns(next);
  const seen: Seen = { key: positionKey(next), check: inCheck(next) };
  const forward = kindOf(piece) === SOLDIER && fileOf(turn.from) === fileOf(turn.to);
  const history = next.halfmoves === 0 || forward ? [seen] : [...state.history, seen];
  const result = judge(next, turns, history);
  const moves = [...state.moves, { ...clean, color: state.toPlay }];
  return { ok: true, state: { ...next, moves, history, ...(result && { result }) } };
}

export function resign(state: GameState, color: Color): GameState {
  if (state.result) return state;
  return { ...state, moves: [...state.moves, { color, kind: 'resign' }], result: { winner: other(color), reason: 'resignation' } };
}

export const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

/** UCCI's letters by kind; WXF's `e` and `h` for the elephant and horse are read too. */
const LETTERS = 'pabnrck';
const WXF: Record<string, number> = { e: ELEPHANT, h: HORSE };

function fenFields(p: Position): string[] {
  const ranks: string[] = [];
  for (let r = 9; r >= 0; r--) {
    let row = '';
    let gap = 0;
    for (let f = 0; f < 9; f++) {
      const piece = p.board[r * 9 + f];
      if (piece === EMPTY) gap++;
      else {
        if (gap) row += gap;
        gap = 0;
        const letter = LETTERS[kindOf(piece) - 1];
        row += piece & BLACK ? letter : letter.toUpperCase();
      }
    }
    ranks.push(gap ? row + gap : row);
  }
  return [ranks.join('/'), p.toPlay === 'red' ? 'w' : 'b', '-', '-', String(p.halfmoves), String(p.fullmoves)];
}

/** The position in Forsyth–Edwards Notation, as UCCI writes it for xiangqi. */
export const toFen = (p: Position) => fenFields(p).join(' ');

/** A game starting from a position in FEN, with UCCI's or WXF's letters. */
export function fromFen(fen: string): GameState {
  const [placement, toPlay, , , half = '0', full = '1'] = fen.trim().split(/\s+/);
  const ranks = placement?.split('/') ?? [];
  if (ranks.length !== 10) throw new Error(`Not a FEN: ${fen}`);
  const board = Array<Piece>(POINTS).fill(EMPTY);
  ranks.forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/[1-9]/.test(ch)) f += Number(ch);
      else {
        const lower = ch.toLowerCase();
        const k = WXF[lower] ?? LETTERS.indexOf(lower) + 1;
        if (k < 1 || f > 8) throw new Error(`Not a FEN: ${fen}`);
        board[(9 - i) * 9 + f++] = k | (ch === lower ? BLACK : 0);
      }
    }
    if (f !== 9) throw new Error(`Not a FEN: ${fen}`);
  });
  if (toPlay !== 'w' && toPlay !== 'b') throw new Error(`Not a FEN: ${fen}`);
  const position: Position = { board, toPlay: toPlay === 'w' ? 'red' : 'black', halfmoves: Number(half), fullmoves: Number(full) };
  return { ...position, moves: [], history: [{ key: positionKey(position), check: inCheck(position) }] };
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
    const r = play(state, { from: move.from, to: move.to });
    if (!r.ok) throw new Error(`Refused move ${pointName(move.from)}-${pointName(move.to)}: ${r.reason}`);
    return r.state;
  }, newGame());
}
