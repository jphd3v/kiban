import {
  BLACK,
  EMPTY,
  START,
  WHITE,
  advance,
  colOf,
  countResult,
  counts,
  flips,
  fromText,
  fromTranscript,
  legalSquares,
  newGame,
  play,
  replay,
  resign,
  rowOf,
  squareFromName,
  squareName,
  toText,
  toTranscript,
  type Disc,
  type GameState,
  type Move,
  type Position,
} from '../rules';

const S = squareFromName;
const names = (squares: number[]) => squares.map(squareName).sort();

function playOk(state: GameState, name: string): GameState {
  const r = play(state, S(name));
  if (!r.ok) throw new Error(`${name}: ${r.reason}`);
  return r.state;
}

/** A position from rows written top to bottom, X for Black and O for White. */
function board(rows: string[], toPlay: 'X' | 'O' = 'X'): GameState {
  return fromText(rows.join('').replace(/\./g, '-') + ' ' + toPlay);
}

/** The number of move sequences of `depth` moves, a pass not counting as one: the check of a move generator. */
function perft(p: Position, depth: number): number {
  const squares = legalSquares(p);
  if (depth === 1) return squares.length;
  return squares.reduce((n, s) => {
    const next = advance(p, s);
    return next.over ? n : n + perft(next.position, depth - 1);
  }, 0);
}

describe('Reversi rules: the board', () => {
  it('names the squares as game records do: a to h from the left, 1 to 8 from the top', () => {
    expect([rowOf(S('a1')), colOf(S('a1'))]).toEqual([0, 0]);
    expect([rowOf(S('h1')), colOf(S('h1'))]).toEqual([0, 7]);
    expect([rowOf(S('a8')), colOf(S('a8'))]).toEqual([7, 0]);
    expect(S('h8')).toBe(63);
    expect(S('F5')).toBe(S('f5'));
    for (let s = 0; s < 64; s++) expect(S(squareName(s))).toBe(s);
    expect(() => S('i1')).toThrow();
    expect(() => S('a9')).toThrow();
    expect(() => S('a')).toThrow();
  });

  it('starts with the cross, Black on d5 and e4, White on d4 and e5, and Black to move with four moves', () => {
    const g = newGame();
    expect(toText(g)).toBe(START);
    expect(g.toPlay).toBe('black');
    expect([g.board[S('d5')], g.board[S('e4')], g.board[S('d4')], g.board[S('e5')]]).toEqual([BLACK, BLACK, WHITE, WHITE]);
    expect(counts(g.board)).toEqual({ black: 2, white: 2 });
    expect(names(legalSquares(g))).toEqual(['c4', 'd3', 'e6', 'f5']);
  });

  it('reads and writes positions as 64 squares and the side to move', () => {
    const text = 'XO' + '-'.repeat(61) + 'O O';
    const g = fromText(text);
    expect(toText(g)).toBe(text);
    expect(g.board[0]).toBe(BLACK);
    expect(g.board[63]).toBe(WHITE);
    expect(g.toPlay).toBe('white');
    expect(() => fromText('X')).toThrow();
    expect(() => fromText('-'.repeat(64) + ' B')).toThrow();
  });
});

describe('Reversi rules: move generation (perft)', () => {
  it('matches the published counts from the start', () => {
    const counts = [4, 12, 56, 244, 1396, 8200, 55092];
    counts.forEach((n, i) => expect(perft(newGame(), i + 1)).toBe(n));
  });
});

describe('Reversi rules: how discs flip', () => {
  it('turns over the discs flanked in each of the eight directions', () => {
    // Black plays d4, ringed by White, with a Black disc beyond each White one.
    const b = Array<Disc>(64).fill(EMPTY);
    const d4 = S('d4');
    for (const [dr, dc] of [
      [-1, -1],
      [-1, 0],
      [-1, 1],
      [0, -1],
      [0, 1],
      [1, -1],
      [1, 0],
      [1, 1],
    ]) {
      b[(rowOf(d4) + dr) * 8 + colOf(d4) + dc] = WHITE;
      b[(rowOf(d4) + 2 * dr) * 8 + colOf(d4) + 2 * dc] = BLACK;
    }
    const g: GameState = { board: b, toPlay: 'black', moves: [] };
    expect(names(flips(g.board, 'black', d4))).toEqual(['c3', 'c4', 'c5', 'd3', 'd5', 'e3', 'e4', 'e5']);
    const after = playOk(g, 'd4');
    expect(counts(after.board)).toEqual({ black: 17, white: 0 });
  });

  it('turns over a whole line, and only up to the first disc of the mover’s', () => {
    const line = board(['.OOOX...', ...Array(7).fill('........')], 'X');
    expect(names(flips(line.board, 'black', S('a1')))).toEqual(['b1', 'c1', 'd1']);
    const nearest = board(['.OXOX...', ...Array(7).fill('........')], 'X');
    expect(names(flips(nearest.board, 'black', S('a1')))).toEqual(['b1']);
  });

  it('turns over nothing across a gap or up to the edge', () => {
    const g = board(['.O.X....', '.O......', '........', '........', '........', '........', '........', '........'], 'X');
    expect(flips(g.board, 'black', S('a1'))).toEqual([]);
    expect(flips(g.board, 'black', S('b3'))).toEqual([]);
  });

  it('refuses an occupied square, a move that flips nothing, a square off the board, and any move once the game is over', () => {
    const g = newGame();
    expect(play(g, S('d4'))).toEqual({ ok: false, reason: 'occupied' });
    expect(play(g, S('a1'))).toEqual({ ok: false, reason: 'noFlip' });
    expect(play(g, 64)).toEqual({ ok: false, reason: 'outOfBounds' });
    expect(play(g, 1.5)).toEqual({ ok: false, reason: 'outOfBounds' });
    expect(play(resign(g, 'white'), S('f5'))).toEqual({ ok: false, reason: 'over' });
  });

  it('records each move with its colour, and passes the turn', () => {
    const g = playOk(newGame(), 'f5');
    expect(g.moves).toEqual([{ color: 'black', square: S('f5') }]);
    expect(g.toPlay).toBe('white');
    expect(g.passed).toBeUndefined();
    expect(counts(g.board)).toEqual({ black: 4, white: 1 });
    expect(names(legalSquares(g))).toEqual(['d6', 'f4', 'f6']);
  });
});

describe('Reversi rules: passing and the end', () => {
  // Black flanks b1 by c1 and b8 by c8; White's b8 can flank nothing.
  const corners = board(['XO......', '........', '........', '........', '........', '........', '........', 'XO......'], 'X');

  it('passes a player with no move, and the other moves again', () => {
    const g = playOk(corners, 'c1');
    expect(g.passed).toBe('white');
    expect(g.toPlay).toBe('black');
    expect(g.result).toBeUndefined();
    expect(names(legalSquares(g))).toEqual(['c8']);
    // A pass is no move: the record holds only what was played.
    expect(g.moves).toEqual([{ color: 'black', square: S('c1') }]);
    const next = playOk(g, 'c8');
    expect(next.passed).toBeUndefined();
  });

  it('ends when neither can move, here with White wiped out: the empty squares make it 64–0', () => {
    const end = playOk(playOk(corners, 'c1'), 'c8');
    expect(counts(end.board)).toEqual({ black: 6, white: 0 });
    expect(end.result).toEqual({ winner: 'black', reason: 'count', black: 64, white: 0 });
    expect(legalSquares(end)).toEqual([]);
  });

  it('ends a game in nine moves when one side loses every disc', () => {
    const end = fromTranscript('d3c3b3d2e1d6d7e3f4');
    expect(end.result).toEqual({ winner: 'black', reason: 'count', black: 64, white: 0 });
  });

  it('counts the empty squares for the winner, and halves them on a draw', () => {
    const b = (black: number, white: number) => [
      ...Array(black).fill(BLACK),
      ...Array(white).fill(WHITE),
      ...Array(64 - black - white).fill(EMPTY),
    ];
    expect(countResult(b(40, 24))).toEqual({ winner: 'black', reason: 'count', black: 40, white: 24 });
    expect(countResult(b(20, 41))).toEqual({ winner: 'white', reason: 'count', black: 20, white: 44 });
    expect(countResult(b(30, 30))).toEqual({ winner: null, reason: 'count', black: 32, white: 32 });
  });

  it('ends by resignation, and only once', () => {
    const g = resign(playOk(newGame(), 'f5'), 'white');
    expect(g.result).toEqual({ winner: 'black', reason: 'resignation' });
    expect(resign(g, 'black')).toBe(g);
    expect(legalSquares(g)).toEqual([]);
  });
});

describe('Reversi rules: replay', () => {
  it('replays a game from its moves, resignation included, to the same state', () => {
    const g = resign(fromTranscript('f5d6c3d3c4'), 'black');
    expect(toText(replay(g.moves))).toBe(toText(g));
    expect(replay(g.moves).result).toEqual({ winner: 'white', reason: 'resignation' });
  });

  it('refuses a move out of turn, an illegal one, or a resignation after the end', () => {
    expect(() => replay([{ color: 'white', square: S('f5') }])).toThrow('Out of turn');
    expect(() => replay([{ color: 'black', square: S('a1') }])).toThrow('Refused move a1: noFlip');
    const end = fromTranscript('d3c3b3d2e1d6d7e3f4');
    const moves: Move[] = [...end.moves, { color: 'white', kind: 'resign' }];
    expect(() => replay(moves)).toThrow('Resigned after the end');
  });

  it('reads transcripts in either case, and refuses one that isn’t', () => {
    expect(toTranscript(fromTranscript('F5d6 C3').moves)).toBe('f5d6c3');
    expect(() => fromTranscript('f5x6')).toThrow('Not a transcript');
    expect(() => fromTranscript('f5a1')).toThrow('Move 2, a1: noFlip');
  });
});
