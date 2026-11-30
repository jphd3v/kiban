import {
  KING,
  MAN,
  QUIET_LIMIT,
  START_FEN,
  WHITE,
  apply,
  colOf,
  fromFen,
  jumped,
  legalTurns,
  movable,
  newGame,
  nextSquares,
  play,
  positionKey,
  replay,
  resign,
  rowOf,
  squareFromName,
  squareName,
  toFen,
  type GameState,
  type Move,
  type Position,
  type Turn,
} from '../rules';
import { fromNumbers, playNumbers } from './helpers';

const S = squareFromName;
const turn = (...squares: number[]): Turn => ({ path: squares.map((n) => S(String(n))) });
const names = (turns: Turn[]) => turns.map((t) => t.path.map(squareName).join('-')).sort();

function playOk(state: GameState, t: Turn): GameState {
  const r = play(state, t);
  if (!r.ok) throw new Error(`${t.path.map(squareName).join('-')}: ${r.reason}`);
  return r.state;
}

/** The number of move sequences of `depth` plies: the standard check of a move generator. */
function perft(position: Position, depth: number): number {
  const turns = legalTurns(position);
  if (depth === 1) return turns.length;
  return turns.reduce((n, t) => n + perft(apply(position, t), depth - 1), 0);
}

describe('Checkers rules: the board', () => {
  it('numbers the dark squares 1 to 32 from Black’s side, as game records do', () => {
    // Square 1 is in the far row seen from White, second from White's left; 29 is White's left corner.
    expect([rowOf(S('1')), colOf(S('1'))]).toEqual([0, 1]);
    expect([rowOf(S('4')), colOf(S('4'))]).toEqual([0, 7]);
    expect([rowOf(S('5')), colOf(S('5'))]).toEqual([1, 0]);
    expect([rowOf(S('29')), colOf(S('29'))]).toEqual([7, 0]);
    expect([rowOf(S('32')), colOf(S('32'))]).toEqual([7, 6]);
    for (let s = 0; s < 32; s++) {
      expect(S(squareName(s))).toBe(s);
      expect((rowOf(s) + colOf(s)) % 2).toBe(1);
    }
    expect(S('05')).toBe(4);
    expect(() => S('0')).toThrow();
    expect(() => S('33')).toThrow();
  });

  it('starts with twelve men each, Black on 1–12 and to move, with 7 moves', () => {
    const g = newGame();
    expect(toFen(g)).toBe(START_FEN);
    expect(g.toPlay).toBe('black');
    expect(g.board[S('1')]).toBe(MAN);
    expect(g.board[S('12')]).toBe(MAN);
    expect(g.board[S('13')]).toBe(0);
    expect(g.board[S('21')]).toBe(MAN | WHITE);
    expect(g.board[S('32')]).toBe(MAN | WHITE);
    expect(names(legalTurns(g))).toEqual(['10-14', '10-15', '11-15', '11-16', '12-16', '9-13', '9-14']);
  });

  it('reads and writes positions in PDN’s FEN, with K for kings, and reads ranges too', () => {
    const fen = 'W:W18,K26,31:B3,K10,11';
    expect(toFen(fromFen(fen))).toBe(fen);
    expect(fromFen(fen).board[S('26')]).toBe(KING | WHITE);
    expect(fromFen(fen).board[S('10')]).toBe(KING);
    expect(toFen(fromFen('B:W21-32:B1-12'))).toBe(START_FEN);
    expect(toFen(fromFen('[FEN "B:W21-32:B1-12"]'))).toBe(START_FEN);
    expect(() => fromFen('B:W21,33:B1')).toThrow();
    expect(() => fromFen('B:W5:B5')).toThrow();
    expect(() => fromFen('X:W5:B1')).toThrow();
  });

  it('keys a position by its pieces and the side to move', () => {
    expect(positionKey(newGame())).toBe(START_FEN);
    expect(positionKey(fromFen('W:WK32:BK1'))).not.toBe(positionKey(fromFen('B:WK32:BK1')));
  });
});

describe('Checkers rules: move generation (perft)', () => {
  // The start position's counts are Aart Bik's (aartbik.blogspot.com, "perft for 8x8 checkers", 2009),
  // confirmed in the TalkChess thread of the same name. Each jump path counts as its own turn.
  it('matches the published counts from the start', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((d) => perft(newGame(), d))).toEqual([7, 49, 302, 1469, 7361, 36768, 179740, 845931]);
  });

  // No published counts cover kings, so these are small enough to count by hand.
  it.each([
    // The king's ring: two ways round the same four men, back to where it started.
    ['a king jumping a ring of four', 'B:W14,15,22,23:BK10', [2]],
    // 22x31 crowns and stops; White's 27 then steps to 23 or 24, and the new king has two steps either way.
    ['a man crowned in the middle of a jump', 'B:W26,27:B22', [1, 2, 4]],
    // Black may take one man with 11x20 or two with 9x18x27: both are turns.
    ['a choice of captures', 'B:W14,16,23,32:B9,11', [2]],
    // White's man on 21 has one step; then the king steps to any of its four neighbours.
    ['kings stepping both ways', 'W:W21:BK27', [1, 4]],
  ])('counts %s', (_, fen, counts) => {
    (counts as number[]).forEach((n, i) => expect(perft(fromFen(fen as string), i + 1)).toBe(n));
  });
});

describe('Checkers rules: how pieces move', () => {
  it('moves a man one square diagonally forward, and a king one square either way', () => {
    expect(names(legalTurns(fromFen('B:W32:B18')))).toEqual(['18-22', '18-23']);
    expect(names(legalTurns(fromFen('W:W18:B1')))).toEqual(['18-14', '18-15']);
    expect(names(legalTurns(fromFen('B:W32:BK18')))).toEqual(['18-14', '18-15', '18-22', '18-23']);
    expect(names(legalTurns(fromFen('B:W1:BK5')))).toEqual(['5-9']);
  });

  it('jumps an opposing piece next to it onto the empty square beyond, and a man only forward', () => {
    // A white man on 14 sits behind Black's man on 18: the man can't take it, a king must.
    expect(names(legalTurns(fromFen('B:W14:B18')))).toEqual(['18-22', '18-23']);
    expect(names(legalTurns(fromFen('B:W14:BK18')))).toEqual(['18-9']);
    expect(names(legalTurns(fromFen('W:W18:B14')))).toEqual(['18-9']);
    // Never onto a taken square, or off the board.
    expect(names(legalTurns(fromFen('B:W14,9:BK18')))).toEqual(['18-15', '18-22', '18-23']);
    expect(names(legalTurns(fromFen('B:W32:B28')))).toEqual([]);
  });

  it('must capture when it can, and may choose which capture', () => {
    const g = fromFen('B:W14,16,23,32:B9,11');
    expect(names(legalTurns(g))).toEqual(['11-20', '9-18-27']);
    expect(play(g, turn(11, 15))).toEqual({ ok: false, reason: 'mustCapture' });
    // Taking one man is allowed although two were on offer.
    expect(playOk(g, turn(11, 20)).board[S('16')]).toBe(0);
  });

  it('keeps jumping with the same piece until it can’t', () => {
    const g = fromFen('B:W14,16,23,32:B9,11');
    expect(play(g, turn(9, 18))).toEqual({ ok: false, reason: 'unfinished' });
    const after = playOk(g, turn(9, 18, 27));
    expect(after.board[S('14')]).toBe(0);
    expect(after.board[S('23')]).toBe(0);
    expect(after.board[S('27')]).toBe(MAN);
    expect(after.toPlay).toBe('white');
  });

  it('crowns a man reaching the far row, and a jump that crowns ends the turn', () => {
    const g = fromFen('B:W26,27:B22');
    // As a king on 31 it could jump 27 next, but crowning ends the turn.
    expect(names(legalTurns(g))).toEqual(['22-31']);
    const after = playOk(g, turn(22, 31));
    expect(after.board[S('31')]).toBe(KING);
    expect(after.board[S('27')]).toBe(MAN | WHITE);
    expect(playOk(fromFen('W:W5:B20'), turn(5, 1)).board[S('1')]).toBe(KING | WHITE);
  });

  it('jumps each piece once and frees the start square: a king may jump round and land where it began', () => {
    const g = fromFen('B:W14,15,22,23:BK10');
    expect(names(legalTurns(g))).toEqual(['10-17-26-19-10', '10-19-26-17-10']);
    expect(
      jumped(turn(10, 19, 26, 17, 10).path)
        .map(squareName)
        .sort(),
    ).toEqual(['14', '15', '22', '23']);
  });

  it('refuses a move that is not the mover’s, off the board, or once the game is over', () => {
    const g = newGame();
    expect(play(g, turn(22, 18))).toEqual({ ok: false, reason: 'notYours' });
    expect(play(g, { path: [8, 32] })).toEqual({ ok: false, reason: 'outOfBounds' });
    expect(play(g, { path: [8] })).toEqual({ ok: false, reason: 'illegal' });
    expect(play(g, turn(9, 18))).toEqual({ ok: false, reason: 'illegal' });
    expect(play(resign(g, 'black'), turn(9, 13))).toEqual({ ok: false, reason: 'over' });
  });

  it('lists the pieces that can move, and only the capturing ones when a capture is on', () => {
    expect(movable(newGame()).map(squareName)).toEqual(['9', '10', '11', '12']);
    expect(movable(fromFen('B:W14,16,23,32:B9,11,1')).map(squareName)).toEqual(['9', '11']);
  });

  it('builds a turn square by square: the next landings after a partial path', () => {
    const g = fromFen('B:W14,15,22,23:BK10');
    expect(
      nextSquares(g, [S('10')])
        .map(squareName)
        .sort(),
    ).toEqual(['17', '19']);
    expect(nextSquares(g, turn(10, 19).path).map(squareName)).toEqual(['26']);
    expect(nextSquares(g, turn(10, 19, 26, 17, 10).path)).toEqual([]);
    expect(
      nextSquares(newGame(), [S('9')])
        .map(squareName)
        .sort(),
    ).toEqual(['13', '14']);
    expect(nextSquares(newGame(), [S('1')])).toEqual([]);
  });
});

describe('Checkers rules: how a game ends', () => {
  it('ends when the player to move has no pieces left', () => {
    const after = playOk(fromFen('B:W14:B9'), turn(9, 18));
    expect(after.result).toEqual({ winner: 'black', reason: 'captured' });
    expect(legalTurns(after)).toEqual([]);
  });

  it('ends when the player to move has pieces but none can move', () => {
    const after = playOk(fromFen('W:W21,32:B28'), turn(21, 17));
    expect(after.result).toEqual({ winner: 'white', reason: 'blocked' });
  });

  it('draws when the same position comes a third time with the same player to move', () => {
    let g = fromFen('B:WK32:BK1');
    const round = [turn(1, 6), turn(32, 28), turn(6, 1), turn(28, 32)];
    for (const t of round) g = playOk(g, t);
    expect(g.result).toBeUndefined();
    for (const t of round.slice(0, 3)) g = playOk(g, t);
    expect(g.result).toBeUndefined();
    g = playOk(g, round[3]);
    expect(g.result).toEqual({ winner: null, reason: 'repetition' });
  });

  it('forgets earlier positions after a capture or a man’s move, which can’t be undone', () => {
    let g = fromFen('B:WK32,21:BK1');
    g = playOk(g, turn(1, 6));
    g = playOk(g, turn(32, 28));
    g = playOk(g, turn(6, 1));
    g = playOk(g, turn(21, 17));
    expect(g.history).toHaveLength(1);
    expect(g.quiet).toBe(0);
  });

  it(`draws after ${QUIET_LIMIT / 2} moves each with no capture and no man moved`, () => {
    const g: GameState = { ...fromFen('B:WK32,21:BK1'), quiet: QUIET_LIMIT - 2 };
    const one = playOk(g, turn(1, 6));
    expect(one.result).toBeUndefined();
    expect(playOk(one, turn(32, 28)).result).toEqual({ winner: null, reason: 'moveLimit' });
    // A man's move starts the count again.
    expect(playOk(one, turn(21, 17)).quiet).toBe(0);
  });

  it('ends by resignation, and only once', () => {
    const g = resign(newGame(), 'black');
    expect(g.result).toEqual({ winner: 'white', reason: 'resignation' });
    expect(resign(g, 'white')).toBe(g);
    expect(legalTurns(g)).toEqual([]);
  });
});

describe('Checkers rules: replay', () => {
  it('replays a game from its moves to the same state', () => {
    const g = playNumbers(newGame(), '11-15 23-18 10-14 18-11 8-15 22-17 14-18 24-19 15-24 28-19');
    const again = replay(g.moves);
    expect(toFen(again)).toBe(toFen(g));
    expect(again.history).toEqual(g.history);
    expect(again.quiet).toBe(g.quiet);
    expect(replay([...g.moves, { color: 'black', kind: 'resign' }]).result).toEqual({ winner: 'white', reason: 'resignation' });
  });

  it('refuses a move out of turn, an illegal one, or one after the end', () => {
    const t = fromNumbers(newGame(), '11-15');
    expect(() => replay([{ ...t, color: 'white' }])).toThrow('Out of turn');
    expect(() => replay([{ path: turn(11, 16, 20).path, color: 'black' }])).toThrow('Refused');
    const resigned: Move[] = [
      { color: 'black', kind: 'resign' },
      { color: 'white', kind: 'resign' },
    ];
    expect(() => replay(resigned)).toThrow();
  });
});
