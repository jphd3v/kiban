import {
  ADVISOR,
  BLACK,
  CANNON,
  CHARIOT,
  ELEPHANT,
  GENERAL,
  HORSE,
  QUIET_LIMIT,
  SOLDIER,
  START_FEN,
  apply,
  fromFen,
  inCheck,
  legalCaptures,
  legalTurns,
  newGame,
  play,
  pointFromName,
  pointName,
  positionKey,
  repetition,
  replay,
  resign,
  targets,
  toFen,
  type GameState,
  type Move,
  type Position,
} from '../rules';
import { fromIccs, playIccs } from './helpers';

const P = pointFromName;

const names = (state: GameState, from: string) => targets(state, P(from)).map(pointName).sort();

function playOk(state: GameState, move: string): GameState {
  const r = play(state, fromIccs(move));
  if (!r.ok) throw new Error(`${move}: ${r.reason}`);
  return r.state;
}

/** The number of move sequences of `depth` plies: the standard check of a move generator. */
function perft(position: Position, depth: number): number {
  const turns = legalTurns(position);
  if (depth === 1) return turns.length;
  return turns.reduce((n, t) => n + perft(apply(position, t), depth - 1), 0);
}

describe('Xiangqi rules: the board', () => {
  it('names the points a0 to i9, a0 bottom left from Red', () => {
    expect(pointName(0)).toBe('a0');
    expect(pointName(8)).toBe('i0');
    expect(pointName(81)).toBe('a9');
    expect(pointName(89)).toBe('i9');
    for (let p = 0; p < 90; p++) expect(P(pointName(p))).toBe(p);
    expect(() => P('j0')).toThrow();
    expect(() => P('a10')).toThrow();
  });

  it('starts from the usual position, Red to move with 44 moves', () => {
    const g = newGame();
    expect(toFen(g)).toBe(START_FEN);
    expect(g.board[P('e0')]).toBe(GENERAL);
    expect(g.board[P('e9')]).toBe(GENERAL | BLACK);
    expect(g.board[P('b2')]).toBe(CANNON);
    expect(g.board[P('h7')]).toBe(CANNON | BLACK);
    expect(g.board[P('a3')]).toBe(SOLDIER);
    expect(g.board[P('c9')]).toBe(ELEPHANT | BLACK);
    expect(g.board[P('d0')]).toBe(ADVISOR);
    expect(g.board[P('b9')]).toBe(HORSE | BLACK);
    expect(g.board[P('i0')]).toBe(CHARIOT);
    expect(g.toPlay).toBe('red');
    expect(legalTurns(g)).toHaveLength(44);
  });

  it('reads and writes positions in FEN, with UCCI letters, and reads WXF letters too', () => {
    const fen = 'r1ba1a3/4kn3/2n1b4/pNp1p1p1p/4c4/6P2/P1P2R2P/1CcC5/9/2BAKAB2 w - - 0 1';
    expect(toFen(fromFen(fen))).toBe(fen);
    expect(toFen(fromFen('r1ea1a3/4kh3/2h1e4/pHp1p1p1p/4c4/6P2/P1P2R2P/1CcC5/9/2EAKAE2 w - - 0 1'))).toBe(fen);
    expect(toFen(fromFen('3k5/9/9/9/9/9/9/9/9/4K4 b - - 7 30'))).toBe('3k5/9/9/9/9/9/9/9/9/4K4 b - - 7 30');
    expect(() => fromFen('9/9/9 w - - 0 1')).toThrow();
    expect(() => fromFen('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR x - - 0 1')).toThrow();
    expect(() => fromFen('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNX w - - 0 1')).toThrow();
    expect(() => fromFen('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABN w - - 0 1')).toThrow();
  });
});

describe('Xiangqi rules: move generation (perft)', () => {
  // Counts from the Chess Programming Wiki's "Chinese Chess Perft Results", which cover every piece,
  // blocked horses and elephants, cannon screens, the facing generals, checks and evasions.
  it.each([
    ['the start', START_FEN, [44, 1920, 79666, 3290240]],
    ['position 2', 'r1ea1a3/4kh3/2h1e4/pHp1p1p1p/4c4/6P2/P1P2R2P/1CcC5/9/2EAKAE2 w - - 0 1', [38, 1128, 43929]],
    ['position 3', '1ceak4/9/h2a5/2p1p3p/5cp2/2h2H3/6PCP/3AE4/2C6/3A1K1H1 w - - 0 1', [7, 281, 8620, 326201]],
    ['position 4', '5a3/3k5/3aR4/9/5r3/5h3/9/3A1A3/5K3/2EC2E2 w - - 0 1', [25, 424, 9850]],
    ['position 5', 'CRH1k1e2/3ca4/4ea3/9/2hr5/9/9/4E4/4A4/4KA3 w - - 0 1', [28, 516, 14808, 395483]],
    ['position 6', 'R1H1k1e2/9/3aea3/9/2hr5/2E6/9/4E4/4A4/4KA3 w - - 0 1', [21, 364, 7626]],
    ['position 7', 'C1hHk4/9/9/9/9/9/h1pp5/E3C4/9/3A1K3 w - - 0 1', [28, 222, 6241, 64971]],
    ['position 8', '4ka3/4a4/9/9/4H4/p8/9/4C3c/7h1/2EK5 w - - 0 1', [23, 345, 8124]],
    ['position 9', '2e1ka3/9/e3H4/4h4/9/9/9/4C4/2p6/2EK5 w - - 0 1', [21, 195, 3883, 48060]],
    ['position 10', '1C2ka3/9/C1Hae1h2/p3p3p/6p2/9/P3P3P/3AE4/3p2c2/c1EAK4 w - - 0 1', [30, 830, 22787]],
    ['position 11', 'ChH1k1e2/c3a4/4ea3/9/2hr5/9/9/4C4/4A4/4KA3 w - - 0 1', [19, 583, 11714]],
  ])('counts the moves from %s', (_, fen, counts) => {
    const position = fromFen(fen as string);
    (counts as number[]).forEach((n, i) => expect(perft(position, i + 1)).toBe(n));
  });
});

describe('Xiangqi rules: captures for a search', () => {
  it('lists only the captures', () => {
    const start = legalCaptures(newGame()).map((t) => `${pointName(t.from)}${pointName(t.to)}`);
    expect(start.sort()).toEqual(['b2b9', 'h2h9']);
    const g = fromFen('3k5/9/n8/9/r8/9/p8/9/9/C4K3 w - - 0 1');
    expect(legalCaptures(g).map((t) => pointName(t.to))).toEqual(['a5']);
  });
});

describe('Xiangqi rules: how each piece moves', () => {
  it('moves the general one point along the lines, inside the palace', () => {
    expect(names(fromFen('5k3/9/9/9/9/9/9/3K5/9/9 w - - 0 1'), 'd2')).toEqual(['d1', 'e2']);
  });

  it('moves an advisor one point diagonally, inside the palace', () => {
    expect(names(fromFen('3k5/9/9/9/9/9/9/9/4A4/5K3 w - - 0 1'), 'e1')).toEqual(['d0', 'd2', 'f2']);
    expect(names(fromFen('3k5/9/9/9/9/9/9/9/9/3A1K3 w - - 0 1'), 'd0')).toEqual(['e1']);
  });

  it('moves an elephant two points diagonally, not across the river nor over a piece at its eye', () => {
    expect(names(fromFen('4k4/9/9/9/9/2B6/9/9/9/3K5 w - - 0 1'), 'c4')).toEqual(['a2', 'e2']);
    expect(names(fromFen('4k4/9/9/9/9/9/3P5/4B4/9/3K5 w - - 0 1'), 'e2')).toEqual(['c0', 'g0', 'g4']);
    expect(names(fromFen('4k4/9/9/9/2b6/9/9/9/9/3K5 b - - 0 1'), 'c5')).toEqual(['a7', 'e7']);
  });

  it('moves a horse one point along a line and one diagonally, unless a piece blocks its first step', () => {
    expect(names(fromFen('3k5/9/9/9/9/4N4/9/9/9/5K3 w - - 0 1'), 'e4')).toEqual(['c3', 'c5', 'd2', 'd6', 'f2', 'f6', 'g3', 'g5'].sort());
    expect(names(fromFen('3k5/9/9/9/4P4/4N4/9/9/9/5K3 w - - 0 1'), 'e4')).toEqual(['c3', 'c5', 'd2', 'f2', 'g3', 'g5']);
  });

  it('slides a chariot along a line until blocked, taking the first piece of the other side', () => {
    expect(names(fromFen('3k5/9/9/9/p8/9/9/9/9/R4K3 w - - 0 1'), 'a0')).toEqual(
      ['a1', 'a2', 'a3', 'a4', 'a5', 'b0', 'c0', 'd0', 'e0'].sort(),
    );
  });

  it('slides a cannon like a chariot, but takes only by jumping exactly one piece', () => {
    expect(names(newGame(), 'b2')).toEqual(['a2', 'b1', 'b3', 'b4', 'b5', 'b6', 'b9', 'c2', 'd2', 'e2', 'f2', 'g2']);
    expect(names(fromFen('3k5/9/n8/9/r8/9/p8/9/9/C4K3 w - - 0 1'), 'a0')).toEqual(['a1', 'a2', 'a5', 'b0', 'c0', 'd0', 'e0']);
  });

  it('moves a soldier forward, and also sideways once it has crossed the river, never back', () => {
    expect(names(fromFen('3k5/9/9/9/9/9/4P4/9/9/5K3 w - - 0 1'), 'e3')).toEqual(['e4']);
    expect(names(fromFen('3k5/9/9/9/4P4/9/9/9/9/5K3 w - - 0 1'), 'e5')).toEqual(['d5', 'e6', 'f5']);
    expect(names(fromFen('3k5/9/9/9/9/4p4/9/9/9/5K3 b - - 0 1'), 'e4')).toEqual(['d4', 'e3', 'f4']);
    expect(names(fromFen('3k3P1/9/9/9/9/9/9/9/9/5K3 w - - 0 1'), 'h9')).toEqual(['g9', 'i9']);
  });

  it('offers nothing for an empty point or the other side', () => {
    expect(names(newGame(), 'e5')).toEqual([]);
    expect(names(newGame(), 'b7')).toEqual([]);
  });
});

describe('Xiangqi rules: check and the facing generals', () => {
  it('knows check by a cannon only over exactly one screen', () => {
    expect(inCheck(fromFen('4k4/9/9/9/4P4/9/9/4C4/9/3K5 b - - 0 1'))).toBe(true);
    expect(inCheck(fromFen('4k4/9/9/9/9/9/9/4C4/9/3K5 b - - 0 1'))).toBe(false);
    expect(inCheck(fromFen('4k4/9/4p4/9/4P4/9/9/4C4/9/3K5 b - - 0 1'))).toBe(false);
  });

  it('knows check by a horse only when nothing blocks its first step', () => {
    expect(inCheck(fromFen('4k4/9/5N3/9/9/9/9/9/9/3K5 b - - 0 1'))).toBe(true);
    expect(inCheck(fromFen('4k4/5a3/5N3/9/9/9/9/9/9/3K5 b - - 0 1'))).toBe(false);
  });

  it('knows check by a soldier from the front or, past the river, from the side', () => {
    expect(inCheck(fromFen('4k4/4P4/9/9/9/9/9/9/9/3K5 b - - 0 1'))).toBe(true);
    expect(inCheck(fromFen('3Pk4/9/9/9/9/9/9/9/9/3K5 b - - 0 1'))).toBe(true);
    expect(inCheck(fromFen('4k4/9/9/9/9/9/9/9/4p4/3K5 w - - 0 1'))).toBe(false);
    expect(inCheck(fromFen('4k4/9/9/9/9/9/9/9/9/2pK5 w - - 0 1'))).toBe(true);
  });

  it('never lets the two generals face each other on an open file', () => {
    // The general may not step onto the black general's file, nor may the horse leave the file between them.
    expect(names(fromFen('3k5/9/9/9/9/9/9/9/9/4K4 w - - 0 1'), 'e0')).toEqual(['e1', 'f0']);
    const between = fromFen('4k4/9/9/9/4N4/9/9/9/9/4K4 w - - 0 1');
    expect(names(between, 'e5')).toEqual([]);
    expect(names(between, 'e0')).toEqual(['d0', 'e1', 'f0']);
  });

  it('offers only moves that answer a check, and keeps a pinned piece on its line', () => {
    // The black chariot checks along the e file: Red must block with the horse or step aside.
    const g = fromFen('3k5/9/9/9/4r4/9/9/9/9/2N1K4 w - - 0 1');
    const moves = legalTurns(g).map((t) => `${pointName(t.from)}${pointName(t.to)}`);
    expect(moves.sort()).toEqual(['c0e1', 'e0f0']);
    // e0d0 would face the black general on the d file; e0e1 stays in the chariot's line.
    const pinned = fromFen('4k4/9/9/9/4r4/9/9/9/4R4/4K4 w - - 0 1');
    expect(names(pinned, 'e1')).toEqual(['e2', 'e3', 'e4', 'e5']);
  });
});

describe('Xiangqi rules: the end of a game', () => {
  it('ends in checkmate', () => {
    const g = playOk(fromFen('4k4/R8/9/9/9/9/9/9/7R1/3K5 w - - 0 1'), 'h1-h9');
    expect(g.result).toEqual({ winner: 'red', reason: 'checkmate' });
    expect(legalTurns(g)).toEqual([]);
    expect(play(g, fromIccs('e9-e8'))).toEqual({ ok: false, reason: 'over' });
  });

  it('is lost by a player who has no legal move, even out of check', () => {
    const g = playOk(fromFen('4k4/9/4P4/9/9/9/9/9/6R2/3K5 w - - 0 1'), 'g1-f1');
    expect(inCheck(g)).toBe(false);
    expect(g.result).toEqual({ winner: 'red', reason: 'stalemate' });
  });

  it('ends in a draw when neither side has a chariot, horse, cannon or soldier', () => {
    const g = playOk(fromFen('4k4/9/9/9/9/9/9/9/3p5/2BK5 w - - 0 1'), 'd0-d1');
    expect(g.result).toEqual({ winner: null, reason: 'material' });
    const horse = playOk(fromFen('4k4/9/9/9/9/9/9/9/3p5/2BK3N1 w - - 0 1'), 'd0-d1');
    expect(horse.result).toBeUndefined();
  });

  it('ends in a draw when a position comes for the third time with no side checking all along', () => {
    const twice = playIccs(newGame(), 'h0-g2 h9-g7 g2-h0 g7-h9');
    expect(twice.result).toBeUndefined();
    const thrice = playIccs(twice, 'h0-g2 h9-g7 g2-h0 g7-h9');
    expect(thrice.result).toEqual({ winner: null, reason: 'repetition' });
  });

  it('is lost by a player who repeats a position by checking with every move', () => {
    const g = playIccs(fromFen('5k3/9/R8/9/9/9/9/9/9/3K5 w - - 0 1'), 'a7-a9 f9-f8 a9-a8 f8-f9 a8-a9 f9-f8 a9-a8 f8-f9');
    expect(g.result).toBeUndefined();
    expect(playOk(g, 'a8-a9').result).toEqual({ winner: 'black', reason: 'perpetualCheck' });
  });

  it('judges a repetition by who checked with every move since the position first came', () => {
    const at = (key: string, check: boolean) => ({ key, check });
    // Positions alternate between Red and Black to move; `check` says the move into it gave check.
    const span = (redChecks: boolean, blackChecks: boolean) => [
      at('x w', false),
      at('y b', redChecks),
      at('z w', blackChecks),
      at('t b', redChecks),
      at('x w', blackChecks),
      at('y b', redChecks),
      at('z w', blackChecks),
      at('t b', redChecks),
      at('x w', blackChecks),
    ];
    expect(repetition(span(false, false))).toEqual({ winner: null, reason: 'repetition' });
    expect(repetition(span(true, true))).toEqual({ winner: null, reason: 'repetition' });
    expect(repetition(span(true, false))).toEqual({ winner: 'black', reason: 'perpetualCheck' });
    expect(repetition(span(false, true))).toEqual({ winner: 'red', reason: 'perpetualCheck' });
    expect(repetition(span(true, false).slice(0, 5))).toBeUndefined();
  });

  it('starts counting repetitions afresh after a capture or a soldier moving forward', () => {
    const g = playIccs(newGame(), 'h0-g2 h9-g7 g2-h0 g7-h9 c3-c4 c6-c5 h0-g2 h9-g7 g2-h0 g7-h9');
    expect(g.result).toBeUndefined();
    expect(g.history).toHaveLength(5);
  });

  it(`ends in a draw after ${QUIET_LIMIT / 2} moves each with no capture`, () => {
    expect(QUIET_LIMIT).toBe(120);
    const quiet = playOk(fromFen('3k5/9/9/9/9/9/9/9/9/R3K4 w - - 119 80'), 'a0-a1');
    expect(quiet.result).toEqual({ winner: null, reason: 'moveLimit' });
    expect(playOk(fromFen('3k5/9/9/9/9/9/9/9/9/R3K4 w - - 118 80'), 'a0-a1').result).toBeUndefined();
    const soldier = playOk(fromFen('3k5/9/9/9/9/9/P8/9/9/R3K4 w - - 50 80'), 'a3-a4');
    expect(soldier.halfmoves).toBe(51);
    const capture = playOk(fromFen('3k5/9/9/9/9/9/p8/9/9/R3K4 w - - 50 80'), 'a0-a3');
    expect(capture.halfmoves).toBe(0);
  });

  it('lets a mate on the last move before the limit stand', () => {
    const g = playOk(fromFen('4k4/R8/9/9/9/9/9/9/7R1/3K5 w - - 119 80'), 'h1-h9');
    expect(g.result).toEqual({ winner: 'red', reason: 'checkmate' });
  });

  it('ends when a player resigns', () => {
    const g = resign(newGame(), 'red');
    expect(g.result).toEqual({ winner: 'black', reason: 'resignation' });
    expect(g.moves).toEqual([{ color: 'red', kind: 'resign' }]);
    expect(resign(g, 'black')).toBe(g);
  });

  it('keys a position by its pieces and the side to move only', () => {
    expect(positionKey(newGame())).toBe('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w');
  });
});

describe('Xiangqi rules: replay', () => {
  it('rebuilds a game from its moves', () => {
    const g = playIccs(newGame(), 'h2-e2 h9-g7 h0-g2 i9-h9');
    const again = replay(g.moves);
    expect(toFen(again)).toBe(toFen(g));
    expect(again.history).toEqual(g.history);
  });

  it('records each move with its colour', () => {
    const g = playIccs(newGame(), 'h2-e2 h9-g7');
    expect(g.moves).toEqual([
      { color: 'red', from: P('h2'), to: P('e2') },
      { color: 'black', from: P('h9'), to: P('g7') },
    ]);
  });

  it('throws on an illegal move, a move out of turn, or a move after the end', () => {
    const illegal: Move[] = [{ color: 'red', from: P('h0'), to: P('h2') }];
    expect(() => replay(illegal)).toThrow();
    const outOfTurn: Move[] = [{ color: 'black', from: P('h9'), to: P('g7') }];
    expect(() => replay(outOfTurn)).toThrow();
    const afterEnd: Move[] = [
      { color: 'red', kind: 'resign' },
      { color: 'black', from: P('h9'), to: P('g7') },
    ];
    expect(() => replay(afterEnd)).toThrow();
  });

  it('refuses moves off the board, of the other side, or that the piece cannot make', () => {
    const g = newGame();
    expect(play(g, { from: -1, to: 3 })).toEqual({ ok: false, reason: 'outOfBounds' });
    expect(play(g, { from: P('a3'), to: 90 })).toEqual({ ok: false, reason: 'outOfBounds' });
    expect(play(g, fromIccs('h9-g7'))).toEqual({ ok: false, reason: 'notYours' });
    expect(play(g, fromIccs('e5-e6'))).toEqual({ ok: false, reason: 'notYours' });
    expect(play(g, fromIccs('a3-b3'))).toEqual({ ok: false, reason: 'illegal' });
  });
});
