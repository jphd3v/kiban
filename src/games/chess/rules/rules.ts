/**
 * Chess. White moves first; a player may make only moves that leave their own king out of check.
 * Castling, en passant and promotion (to a queen, rook, bishop or knight, the player's choice) are in.
 * The game ends in checkmate or resignation, or in a draw, without a claim, by stalemate, by too little
 * material for either side to mate, when a position comes for the third time, or after fifty moves by
 * each side with no capture and no pawn move. There is no draw by agreement.
 */

export type Color = 'white' | 'black';
export const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');

/** A square's piece: its kind, plus BLACK for Black's; EMPTY for none. */
export type Piece = number;
export const EMPTY = 0;
export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;
export const BLACK = 8;

export const kindOf = (p: Piece) => p & 7;
export const colorOf = (p: Piece): Color | null => (p === EMPTY ? null : p & BLACK ? 'black' : 'white');
const side = (c: Color) => (c === 'white' ? 0 : BLACK);
export const KIND_LETTER = ['', 'P', 'N', 'B', 'R', 'Q', 'K'] as const;

export type Promotion = 'q' | 'r' | 'b' | 'n';
const PROMOTIONS: readonly Promotion[] = ['q', 'r', 'b', 'n'];
const PROMOTION_KIND: Record<Promotion, number> = { q: QUEEN, r: ROOK, b: BISHOP, n: KNIGHT };

/**
 * The rules a game is played under, by number. Online games carry it, so an app meeting a higher
 * number knows a newer app made the game. Bump it when a rules change would replay a game differently.
 */
export const RULES_VERSION = 1;

/** Fifty moves by each side. */
export const QUIET_LIMIT = 100;

/* Square s is file s & 7 (a–h) and rank s >> 3 (1–8): a1 is 0, h1 7, a8 56, h8 63. */
const FILES = 'abcdefgh';
export const squareName = (s: number) => `${FILES[s & 7]}${(s >> 3) + 1}`;

export function squareFromName(name: string): number {
  const m = /^([a-h])([1-8])$/.exec(name.toLowerCase());
  if (!m) throw new Error(`Not a square: ${name}`);
  return FILES.indexOf(m[1]) + (Number(m[2]) - 1) * 8;
}

/** Light squares, for the board and for bishops that can never meet. */
export const isLight = (s: number) => ((s & 7) + (s >> 3)) % 2 === 1;

/** The whole turn: a piece's move and, for a pawn reaching the last rank, what it becomes. */
export interface Turn {
  from: number;
  to: number;
  promotion?: Promotion;
}

export type Move = (Turn & { color: Color }) | { color: Color; kind: 'resign' };

export type Result =
  { winner: Color; reason: 'checkmate' | 'resignation' } | { winner: null; reason: 'stalemate' | 'material' | 'repetition' | 'fiftyMoves' };

/** Castling rights, one bit each. */
const WK = 1;
const WQ = 2;
const BK = 4;
const BQ = 8;

export interface Position {
  board: readonly Piece[];
  toPlay: Color;
  /** The castling still allowed: bits for White's and Black's king and queen sides. */
  castling: number;
  /** The square a pawn that just moved two squares passed over. */
  enPassant: number | null;
  /** Half-moves since the last capture or pawn move. */
  halfmoves: number;
  fullmoves: number;
}

export interface GameState extends Position {
  moves: readonly Move[];
  /** The keys of the positions since the last capture or pawn move, this one last. */
  history: readonly string[];
  result?: Result;
}

export type IllegalReason = 'over' | 'outOfBounds' | 'notYours' | 'illegal' | 'promotionRequired' | 'cannotPromote';

export type PlayResult = { ok: true; state: GameState } | { ok: false; reason: IllegalReason };

/* Precomputed reach from every square. */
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
const KNIGHT_STEPS = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];

const SQUARES = [...Array(64).keys()];
const offset = (s: number, df: number, dr: number) => {
  const f = (s & 7) + df;
  const r = (s >> 3) + dr;
  return f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : -1;
};
const ray = (s: number, [df, dr]: number[]) => {
  const out: number[] = [];
  for (let t = offset(s, df, dr); t >= 0; t = offset(t, df, dr)) out.push(t);
  return out;
};
const jumps = (steps: number[][]) => SQUARES.map((s) => steps.map(([df, dr]) => offset(s, df, dr)).filter((t) => t >= 0));

export const ROOK_RAYS: readonly (readonly number[])[][] = SQUARES.map((s) => ORTHOGONAL.map((d) => ray(s, d)));
export const BISHOP_RAYS: readonly (readonly number[])[][] = SQUARES.map((s) => DIAGONAL.map((d) => ray(s, d)));
export const KNIGHT_MOVES: readonly (readonly number[])[] = jumps(KNIGHT_STEPS);
export const KING_MOVES: readonly (readonly number[])[] = jumps([...ORTHOGONAL, ...DIAGONAL]);

/** Whether a piece of `by` attacks square `s`. */
export function attacked(board: readonly Piece[], s: number, by: Color): boolean {
  const own = side(by);
  const pawn = PAWN | own;
  const file = s & 7;
  if (by === 'white') {
    if (file > 0 && s >= 9 && board[s - 9] === pawn) return true;
    if (file < 7 && s >= 7 && board[s - 7] === pawn) return true;
  } else {
    if (file < 7 && s + 9 < 64 && board[s + 9] === pawn) return true;
    if (file > 0 && s + 7 < 64 && board[s + 7] === pawn) return true;
  }
  for (const t of KNIGHT_MOVES[s]) if (board[t] === (KNIGHT | own)) return true;
  for (const t of KING_MOVES[s]) if (board[t] === (KING | own)) return true;
  for (const r of ROOK_RAYS[s]) {
    for (const t of r) {
      const p = board[t];
      if (p === EMPTY) continue;
      if (p === (ROOK | own) || p === (QUEEN | own)) return true;
      break;
    }
  }
  for (const r of BISHOP_RAYS[s]) {
    for (const t of r) {
      const p = board[t];
      if (p === EMPTY) continue;
      if (p === (BISHOP | own) || p === (QUEEN | own)) return true;
      break;
    }
  }
  return false;
}

export const kingSquare = (board: readonly Piece[], c: Color) => board.indexOf(KING | side(c));

/** Whether the player to move is in check. */
export const inCheck = (p: Position) => attacked(p.board, kingSquare(p.board, p.toPlay), other(p.toPlay));

/** Moves that follow how the pieces move, before checking that the king is left safe. */
function pseudoTurns(p: Position, capturesOnly = false): Turn[] {
  const { board, toPlay } = p;
  const own = side(toPlay);
  const them = other(toPlay);
  const out: Turn[] = [];
  const isThem = (t: number) => board[t] !== EMPTY && (board[t] & BLACK) !== own;
  const slide = (from: number, rays: readonly (readonly number[])[]) => {
    for (const r of rays) {
      for (const to of r) {
        if (board[to] === EMPTY) {
          if (!capturesOnly) out.push({ from, to });
        } else {
          if (isThem(to)) out.push({ from, to });
          break;
        }
      }
    }
  };
  const pawnTo = (from: number, to: number) => {
    const last = toPlay === 'white' ? to >= 56 : to < 8;
    if (last) for (const promotion of PROMOTIONS) out.push({ from, to, promotion });
    else out.push({ from, to });
  };
  for (let from = 0; from < 64; from++) {
    const piece = board[from];
    if (piece === EMPTY || (piece & BLACK) !== own) continue;
    switch (kindOf(piece)) {
      case PAWN: {
        const dir = toPlay === 'white' ? 8 : -8;
        const one = from + dir;
        const last = toPlay === 'white' ? one >= 56 : one < 8;
        if (board[one] === EMPTY && (last || !capturesOnly)) pawnTo(from, one);
        if (board[one] === EMPTY && !capturesOnly) {
          const startRank = toPlay === 'white' ? 1 : 6;
          if (from >> 3 === startRank && board[one + dir] === EMPTY) out.push({ from, to: one + dir });
        }
        for (const df of [-1, 1]) {
          const to = offset(from, df, dir / 8);
          if (to >= 0 && (isThem(to) || to === p.enPassant)) pawnTo(from, to);
        }
        break;
      }
      case KNIGHT:
        for (const to of KNIGHT_MOVES[from]) if ((board[to] === EMPTY && !capturesOnly) || isThem(to)) out.push({ from, to });
        break;
      case BISHOP:
        slide(from, BISHOP_RAYS[from]);
        break;
      case ROOK:
        slide(from, ROOK_RAYS[from]);
        break;
      case QUEEN:
        slide(from, ROOK_RAYS[from]);
        slide(from, BISHOP_RAYS[from]);
        break;
      case KING: {
        for (const to of KING_MOVES[from]) if ((board[to] === EMPTY && !capturesOnly) || isThem(to)) out.push({ from, to });
        const home = toPlay === 'white' ? 4 : 60;
        if (capturesOnly || from !== home || attacked(board, home, them)) break;
        const [kSide, qSide] = toPlay === 'white' ? [WK, WQ] : [BK, BQ];
        if (
          p.castling & kSide &&
          board[home + 1] === EMPTY &&
          board[home + 2] === EMPTY &&
          !attacked(board, home + 1, them) &&
          !attacked(board, home + 2, them)
        ) {
          out.push({ from, to: home + 2 });
        }
        if (
          p.castling & qSide &&
          board[home - 1] === EMPTY &&
          board[home - 2] === EMPTY &&
          board[home - 3] === EMPTY &&
          !attacked(board, home - 1, them) &&
          !attacked(board, home - 2, them)
        ) {
          out.push({ from, to: home - 2 });
        }
        break;
      }
    }
  }
  return out;
}

/** Rights lost when a move starts or ends on a king's or rook's home square. */
const KEEPS = SQUARES.map((s) => ~({ 0: WQ, 4: WK | WQ, 7: WK, 56: BQ, 60: BK | BQ, 63: BK }[s] ?? 0) & 15);

/** The board after a move, before deciding whether it is legal. */
function moveBoard(p: Position, t: Turn): Piece[] {
  const board = p.board.slice();
  const piece = board[t.from];
  board[t.from] = EMPTY;
  board[t.to] = t.promotion ? PROMOTION_KIND[t.promotion] | (piece & BLACK) : piece;
  if (kindOf(piece) === PAWN && t.to === p.enPassant) board[t.to + (p.toPlay === 'white' ? -8 : 8)] = EMPTY;
  if (kindOf(piece) === KING && Math.abs(t.to - t.from) === 2) {
    const [rookFrom, rookTo] = t.to > t.from ? [t.from + 3, t.from + 1] : [t.from - 4, t.from - 1];
    board[rookTo] = board[rookFrom];
    board[rookFrom] = EMPTY;
  }
  return board;
}

/** The position after a legal turn. */
export function apply(p: Position, t: Turn): Position {
  const piece = p.board[t.from];
  const pawn = kindOf(piece) === PAWN;
  const capture = p.board[t.to] !== EMPTY || (pawn && t.to === p.enPassant);
  return {
    board: moveBoard(p, t),
    toPlay: other(p.toPlay),
    castling: p.castling & KEEPS[t.from] & KEEPS[t.to],
    enPassant: pawn && Math.abs(t.to - t.from) === 16 ? (t.from + t.to) / 2 : null,
    halfmoves: pawn || capture ? 0 : p.halfmoves + 1,
    fullmoves: p.fullmoves + (p.toPlay === 'black' ? 1 : 0),
  };
}

/** Every move the player to move may make, a promotion once for each piece it may become. */
export function legalTurns(p: Position | GameState): Turn[] {
  if ('result' in p && p.result) return [];
  return legal(p, pseudoTurns(p));
}

/** The legal captures and promotions: what a search looks at to settle an exchange. */
export const legalCaptures = (p: Position) => legal(p, pseudoTurns(p, true));

function legal(p: Position, turns: Turn[]): Turn[] {
  const them = other(p.toPlay);
  const board = p.board.slice();
  const king = kingSquare(board, p.toPlay);
  const checked = attacked(board, king, them);
  return turns.filter((t) => {
    const piece = board[t.from];
    const kingMoves = kindOf(piece) === KING;
    const enPassant = kindOf(piece) === PAWN && t.to === p.enPassant;
    // Out of check, only the king, en passant or a piece in line with the king can expose it.
    if (!checked && !kingMoves && !enPassant && !inLine(king, t.from)) return true;
    // Try the move on the board and take it back; castling's rook can't matter, its squares were checked.
    const taken = board[t.to];
    const passed = enPassant ? t.to + (p.toPlay === 'white' ? -8 : 8) : -1;
    board[t.from] = EMPTY;
    board[t.to] = piece;
    if (passed >= 0) board[passed] = EMPTY;
    const safe = !attacked(board, kingMoves ? t.to : king, them);
    board[t.from] = piece;
    board[t.to] = taken;
    if (passed >= 0) board[passed] = PAWN | (piece & BLACK ? 0 : BLACK);
    return safe;
  });
}

/** Whether two squares share a rank, file or diagonal. */
function inLine(a: number, b: number): boolean {
  const df = (a & 7) - (b & 7);
  const dr = (a >> 3) - (b >> 3);
  return df === 0 || dr === 0 || df === dr || df === -dr;
}

/** The squares the piece on `from` may move to, for the player to move. */
export function targets(state: GameState, from: number): number[] {
  return [...new Set(legalTurns(state).flatMap((t) => (t.from === from ? [t.to] : [])))];
}

/** FEN's first four fields, with en passant only when it can be played: what makes positions the same. */
export function positionKey(p: Position, turns = legalTurns(p)): string {
  const ep = p.enPassant !== null && turns.some((t) => t.to === p.enPassant && kindOf(p.board[t.from]) === PAWN);
  return fenFields(p, ep).slice(0, 4).join(' ');
}

/** Whether neither side has the pieces to mate: lone kings, one minor piece, or bishops on one colour. */
function insufficient(board: readonly Piece[]): boolean {
  const minors: number[] = [];
  for (let s = 0; s < 64; s++) {
    const k = kindOf(board[s]);
    if (k === PAWN || k === ROOK || k === QUEEN) return false;
    if (k === KNIGHT || k === BISHOP) minors.push(s);
  }
  if (minors.length <= 1) return true;
  if (minors.length > 2 || minors.some((s) => kindOf(board[s]) !== BISHOP)) return false;
  const [a, b] = minors;
  return colorOf(board[a]) !== colorOf(board[b]) && isLight(a) === isLight(b);
}

/** How the game stands after a move to `p`, with the moves now open and the history including `p`. */
function judge(p: Position, turns: Turn[], history: readonly string[]): Result | undefined {
  if (turns.length === 0) return inCheck(p) ? { winner: other(p.toPlay), reason: 'checkmate' } : { winner: null, reason: 'stalemate' };
  if (insufficient(p.board)) return { winner: null, reason: 'material' };
  const key = history[history.length - 1];
  if (history.filter((k) => k === key).length >= 3) return { winner: null, reason: 'repetition' };
  if (p.halfmoves >= QUIET_LIMIT) return { winner: null, reason: 'fiftyMoves' };
  return undefined;
}

export function play(state: GameState, turn: Turn): PlayResult {
  if (state.result) return { ok: false, reason: 'over' };
  const onBoard = (s: number) => Number.isInteger(s) && s >= 0 && s < 64;
  if (!onBoard(turn.from) || !onBoard(turn.to)) return { ok: false, reason: 'outOfBounds' };
  if (colorOf(state.board[turn.from]) !== state.toPlay) return { ok: false, reason: 'notYours' };
  if (turn.promotion !== undefined && !PROMOTIONS.includes(turn.promotion)) return { ok: false, reason: 'cannotPromote' };
  const matching = legalTurns(state).filter((t) => t.from === turn.from && t.to === turn.to);
  if (matching.length === 0) return { ok: false, reason: 'illegal' };
  const promoting = matching[0].promotion !== undefined;
  if (promoting && turn.promotion === undefined) return { ok: false, reason: 'promotionRequired' };
  if (!promoting && turn.promotion !== undefined) return { ok: false, reason: 'cannotPromote' };
  const clean: Turn = { from: turn.from, to: turn.to, ...(promoting && { promotion: turn.promotion }) };
  const next = apply(state, clean);
  const turns = legalTurns(next);
  const key = positionKey(next, turns);
  const history = next.halfmoves === 0 ? [key] : [...state.history, key];
  const result = judge(next, turns, history);
  const moves = [...state.moves, { ...clean, color: state.toPlay }];
  return { ok: true, state: { ...next, moves, history, ...(result && { result }) } };
}

export function resign(state: GameState, color: Color): GameState {
  if (state.result) return state;
  return { ...state, moves: [...state.moves, { color, kind: 'resign' }], result: { winner: other(color), reason: 'resignation' } };
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const LETTERS = 'pnbrqk';

function fenFields(p: Position, enPassant = p.enPassant !== null): string[] {
  const ranks: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '';
    let gap = 0;
    for (let f = 0; f < 8; f++) {
      const piece = p.board[r * 8 + f];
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
  const castling = [WK, WQ, BK, BQ].map((bit, i) => (p.castling & bit ? 'KQkq'[i] : '')).join('') || '-';
  const ep = enPassant && p.enPassant !== null ? squareName(p.enPassant) : '-';
  return [ranks.join('/'), p.toPlay === 'white' ? 'w' : 'b', castling, ep, String(p.halfmoves), String(p.fullmoves)];
}

/** The position in Forsyth–Edwards Notation. */
export const toFen = (p: Position) => fenFields(p).join(' ');

/** A game starting from a position in Forsyth–Edwards Notation. */
export function fromFen(fen: string): GameState {
  const [placement, toPlay, castling, ep, half = '0', full = '1'] = fen.trim().split(/\s+/);
  const ranks = placement?.split('/') ?? [];
  if (ranks.length !== 8) throw new Error(`Not a FEN: ${fen}`);
  const board = Array<Piece>(64).fill(EMPTY);
  ranks.forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/[1-8]/.test(ch)) f += Number(ch);
      else {
        const k = LETTERS.indexOf(ch.toLowerCase());
        if (k < 0 || f > 7) throw new Error(`Not a FEN: ${fen}`);
        board[(7 - i) * 8 + f++] = (k + 1) | (ch === ch.toLowerCase() ? BLACK : 0);
      }
    }
    if (f !== 8) throw new Error(`Not a FEN: ${fen}`);
  });
  if (toPlay !== 'w' && toPlay !== 'b') throw new Error(`Not a FEN: ${fen}`);
  if (!/^(-|K?Q?k?q?)$/.test(castling ?? '')) throw new Error(`Not a FEN: ${fen}`);
  const position: Position = {
    board,
    toPlay: toPlay === 'w' ? 'white' : 'black',
    castling: [WK, WQ, BK, BQ].reduce((n, bit, i) => (castling.includes('KQkq'[i]) ? n | bit : n), 0),
    enPassant: ep && ep !== '-' ? squareFromName(ep) : null,
    halfmoves: Number(half),
    fullmoves: Number(full),
  };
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
    const turn: Turn = { from: move.from, to: move.to, ...(move.promotion && { promotion: move.promotion }) };
    const r = play(state, turn);
    if (!r.ok) throw new Error(`Refused move ${JSON.stringify(turn)}: ${r.reason}`);
    return r.state;
  }, newGame());
}
