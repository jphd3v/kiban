import {
  BISHOP,
  BLACK,
  KING,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
  START_FEN,
  apply,
  fromFen,
  inCheck,
  legalCaptures,
  legalTurns,
  newGame,
  play,
  positionKey,
  replay,
  resign,
  squareFromName,
  squareName,
  targets,
  toFen,
  type GameState,
  type Move,
  type Position,
  type Turn,
} from '../rules';
import { fromSan, playSan } from './helpers';

const S = squareFromName;

const turn = (from: string, to: string, promotion?: Turn['promotion']): Turn => ({
  from: S(from),
  to: S(to),
  ...(promotion && { promotion }),
});

function playOk(state: GameState, t: Turn): GameState {
  const r = play(state, t);
  if (!r.ok) throw new Error(`${squareName(t.from)}${squareName(t.to)}: ${r.reason}`);
  return r.state;
}

const names = (state: GameState, from: string) => targets(state, S(from)).map(squareName).sort();

/** The number of move sequences of `depth` plies: the standard check of a move generator. */
function perft(position: Position, depth: number): number {
  const turns = legalTurns(position);
  if (depth === 1) return turns.length;
  return turns.reduce((n, t) => n + perft(apply(position, t), depth - 1), 0);
}

describe('Chess rules: the board', () => {
  it('names the squares a1 to h8, a1 bottom left from White', () => {
    expect(squareName(0)).toBe('a1');
    expect(squareName(7)).toBe('h1');
    expect(squareName(56)).toBe('a8');
    expect(squareName(63)).toBe('h8');
    for (let s = 0; s < 64; s++) expect(S(squareName(s))).toBe(s);
    expect(() => S('i1')).toThrow();
    expect(() => S('a9')).toThrow();
  });

  it('starts from the usual position, White to move with 20 moves', () => {
    const g = newGame();
    expect(toFen(g)).toBe(START_FEN);
    expect(g.board[S('e1')]).toBe(KING);
    expect(g.board[S('d8')]).toBe(QUEEN | BLACK);
    expect(g.board[S('g8')]).toBe(KNIGHT | BLACK);
    expect(g.toPlay).toBe('white');
    expect(legalTurns(g)).toHaveLength(20);
  });

  it('reads and writes positions in FEN', () => {
    const fen = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
    expect(toFen(fromFen(fen))).toBe(fen);
    expect(toFen(fromFen('8/8/8/8/4Pp2/8/8/K6k b - e3 0 40'))).toBe('8/8/8/8/4Pp2/8/8/K6k b - e3 0 40');
    expect(() => fromFen('8/8/8 w - - 0 1')).toThrow();
    expect(() => fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1')).toThrow();
  });
});

describe('Chess rules: move generation (perft)', () => {
  // Counts from the Chess Programming Wiki's perft results, which cover every piece, check, pins,
  // castling, en passant and promotion.
  it.each([
    ['the start', START_FEN, [20, 400, 8902]],
    ['Kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039]],
    ['position 3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812]],
    ['position 4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
    ['position 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486]],
  ])('counts the moves from %s', (_, fen, counts) => {
    const position = fromFen(fen as string);
    (counts as number[]).forEach((n, i) => expect(perft(position, i + 1)).toBe(n));
  });
});

describe('Chess rules: captures for a search', () => {
  it('lists only the captures and promotions', () => {
    const kiwipete = fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
    expect(legalCaptures(kiwipete)).toHaveLength(8);
    expect(legalCaptures(fromFen('1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1'))).toHaveLength(8);
    expect(legalCaptures(newGame())).toEqual([]);
    const passant = fromFen('8/8/8/KPp4r/8/8/8/7k w - c6 0 1');
    expect(legalCaptures(passant)).toEqual([]);
  });
});

describe('Chess rules: how each piece moves', () => {
  it('moves a pawn one or two squares from its start, one after, and captures diagonally', () => {
    const g = fromFen('4k3/8/8/8/8/3p1p2/4P3/4K3 w - - 0 1');
    expect(names(g, 'e2')).toEqual(['d3', 'e3', 'e4', 'f3']);
    const later = fromFen('4k3/8/8/8/8/4P3/8/4K3 w - - 0 1');
    expect(names(later, 'e3')).toEqual(['e4']);
    const blocked = fromFen('4k3/8/8/8/8/4n3/4P3/4K3 w - - 0 1');
    expect(names(blocked, 'e2')).toEqual([]);
    const black = fromFen('4k3/3p4/8/8/8/8/8/4K3 b - - 0 1');
    expect(names(black, 'd7')).toEqual(['d5', 'd6']);
  });

  it('moves a knight in an L, jumping over pieces', () => {
    expect(names(newGame(), 'g1')).toEqual(['f3', 'h3']);
    const g = fromFen('4k3/8/8/8/3N4/8/8/4K3 w - - 0 1');
    expect(names(g, 'd4')).toEqual(['b3', 'b5', 'c2', 'c6', 'e2', 'e6', 'f3', 'f5']);
  });

  it('slides a bishop, rook and queen until blocked, taking the first piece of the other side', () => {
    const g = fromFen('4k3/8/1p6/8/3B4/8/5P2/4K3 w - - 0 1');
    expect(names(g, 'd4')).toEqual(['a1', 'b2', 'b6', 'c3', 'c5', 'e3', 'e5', 'f6', 'g7', 'h8']);
    const r = fromFen('4k3/8/8/8/1p1R2P1/8/8/4K3 w - - 0 1');
    expect(names(r, 'd4')).toEqual(['b4', 'c4', 'd1', 'd2', 'd3', 'd5', 'd6', 'd7', 'd8', 'e4', 'f4']);
    const q = fromFen('4k3/8/8/8/8/8/8/Q3K3 w - - 0 1');
    expect(names(q, 'a1')).toHaveLength(17);
  });

  it('moves a king one square', () => {
    const g = fromFen('4k3/8/8/8/3K4/8/8/8 w - - 0 1');
    expect(names(g, 'd4')).toEqual(['c3', 'c4', 'c5', 'd3', 'd5', 'e3', 'e4', 'e5']);
  });

  it('offers nothing for an empty square or the other side', () => {
    expect(names(newGame(), 'e4')).toEqual([]);
    expect(names(newGame(), 'e7')).toEqual([]);
  });
});

describe('Chess rules: check', () => {
  it('knows when the player to move is in check', () => {
    expect(inCheck(newGame())).toBe(false);
    expect(inCheck(fromFen('4k3/8/8/8/8/8/8/4R1K1 b - - 0 1'))).toBe(true);
    expect(inCheck(fromFen('4k3/3P4/8/8/8/8/8/6K1 b - - 0 1'))).toBe(true);
  });

  it('offers only moves that answer a check', () => {
    const g = fromFen('4k3/8/8/8/8/8/8/R3K2r w Q - 0 1');
    expect(
      legalTurns(g)
        .map((t) => squareName(t.to))
        .sort(),
    ).toEqual(['d2', 'e2', 'f2']);
    expect(play(g, turn('a1', 'a8')).ok).toBe(false);
  });

  it('keeps a pinned piece on its line', () => {
    const g = fromFen('4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1');
    expect(names(g, 'e2')).toEqual([]);
    const rook = fromFen('4r1k1/8/8/8/8/8/4R3/4K3 w - - 0 1');
    expect(names(rook, 'e2')).toEqual(['e3', 'e4', 'e5', 'e6', 'e7', 'e8']);
  });

  it('never lets a king step into check or next to the other king', () => {
    const g = fromFen('8/8/8/3k4/8/3K4/8/7r w - - 0 1');
    expect(names(g, 'd3')).toEqual(['c2', 'c3', 'd2', 'e2', 'e3']);
    const r = play(g, turn('d3', 'd4'));
    expect(r).toEqual({ ok: false, reason: 'illegal' });
  });
});

describe('Chess rules: castling', () => {
  const ready = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';

  it('moves the king two squares and the rook beside it, on either side', () => {
    const g = fromFen(ready);
    expect(names(g, 'e1')).toEqual(['c1', 'd1', 'f1', 'g1']);
    const short = playOk(g, turn('e1', 'g1'));
    expect(short.board[S('g1')]).toBe(KING);
    expect(short.board[S('f1')]).toBe(ROOK);
    expect(short.board[S('h1')]).toBe(0);
    const long = playOk(short, turn('e8', 'c8'));
    expect(long.board[S('c8')]).toBe(KING | BLACK);
    expect(long.board[S('d8')]).toBe(ROOK | BLACK);
    expect(long.board[S('a8')]).toBe(0);
    expect(toFen(long).split(' ')[2]).toBe('-');
  });

  it('is lost for good once the king or that rook has moved, or the rook is taken', () => {
    const rook = playOk(playOk(fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'), turn('h1', 'g1')), turn('a8', 'b8'));
    expect(toFen(rook).split(' ')[2]).toBe('Qk');
    const back = playOk(playOk(rook, turn('g1', 'h1')), turn('b8', 'a8'));
    expect(names(back, 'e1')).toEqual(['c1', 'd1', 'd2', 'e2', 'f1', 'f2']);
    const king = playOk(fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'), turn('e1', 'e2'));
    expect(toFen(king).split(' ')[2]).toBe('kq');
    const taken = playOk(fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'), turn('a1', 'a8'));
    expect(toFen(taken).split(' ')[2]).toBe('Kk');
  });

  it('is refused out of check, through an attacked square, or with a piece between', () => {
    expect(names(fromFen('4k3/8/8/8/8/8/4r3/R3K2R w KQ - 0 1'), 'e1')).not.toContain('g1');
    expect(names(fromFen('4k3/8/8/8/8/8/5r2/R3K2R w KQ - 0 1'), 'e1')).not.toContain('g1');
    expect(names(fromFen('4k3/8/8/8/8/8/6r1/R3K2R w KQ - 0 1'), 'e1')).not.toContain('g1');
    expect(names(fromFen('4k3/8/8/8/8/8/3r4/R3K2R w KQ - 0 1'), 'e1')).not.toContain('c1');
    expect(names(fromFen('4k3/8/8/8/8/8/8/RN2K2R w KQ - 0 1'), 'e1')).not.toContain('c1');
    // The rook may pass an attacked b1; only the king's squares count.
    expect(names(fromFen('4k3/8/8/8/8/8/1r6/R3K2R w KQ - 0 1'), 'e1')).toContain('c1');
  });
});

describe('Chess rules: en passant', () => {
  it('takes a pawn that has just moved two squares, as if it had moved one', () => {
    const g = playSan(newGame(), 'e4 a6 e5 d5');
    expect(names(g, 'e5')).toEqual(['d6', 'e6']);
    const taken = playOk(g, turn('e5', 'd6'));
    expect(taken.board[S('d5')]).toBe(0);
    expect(taken.board[S('d6')]).toBe(PAWN);
  });

  it('is gone a move later', () => {
    const g = playSan(newGame(), 'e4 a6 e5 d5 Nf3 h6');
    expect(names(g, 'e5')).toEqual(['e6']);
  });

  it('is refused when it would leave the king in check along the rank', () => {
    const g = fromFen('8/8/8/KPp4r/8/8/8/7k w - c6 0 1');
    expect(names(g, 'b5')).toEqual(['b6']);
  });
});

describe('Chess rules: promotion', () => {
  const g = fromFen('1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1');

  it('turns a pawn on the last rank into the piece the player chooses', () => {
    expect(legalTurns(g).filter((t) => t.from === S('a7'))).toHaveLength(8);
    expect(playOk(g, turn('a7', 'a8', 'q')).board[S('a8')]).toBe(QUEEN);
    expect(playOk(g, turn('a7', 'a8', 'n')).board[S('a8')]).toBe(KNIGHT);
    expect(playOk(g, turn('a7', 'b8', 'r')).board[S('b8')]).toBe(ROOK);
    expect(playOk(g, turn('a7', 'b8', 'b')).board[S('b8')]).toBe(BISHOP);
  });

  it('needs a choice there, and refuses one anywhere else', () => {
    expect(play(g, turn('a7', 'a8'))).toEqual({ ok: false, reason: 'promotionRequired' });
    expect(play(g, { ...turn('a7', 'a8'), promotion: 'k' as never })).toEqual({ ok: false, reason: 'cannotPromote' });
    expect(play(g, turn('e1', 'e2', 'q'))).toEqual({ ok: false, reason: 'cannotPromote' });
  });
});

describe('Chess rules: the end of a game', () => {
  it('ends in checkmate', () => {
    const g = playSan(newGame(), 'f3 e5 g4 Qh4#');
    expect(g.result).toEqual({ winner: 'black', reason: 'checkmate' });
    expect(legalTurns(g)).toEqual([]);
    expect(play(g, turn('a2', 'a3'))).toEqual({ ok: false, reason: 'over' });
  });

  it('ends in a draw by stalemate', () => {
    const g = playOk(fromFen('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1'), turn('f1', 'f7'));
    expect(g.result).toEqual({ winner: null, reason: 'stalemate' });
  });

  it('ends in a draw when neither side has the pieces to mate', () => {
    const kings = playOk(fromFen('8/8/8/3k4/8/4p3/4K3/8 w - - 0 1'), turn('e2', 'e3'));
    expect(kings.result).toEqual({ winner: null, reason: 'material' });
    const knight = playOk(fromFen('8/8/8/3k4/8/4p3/4K3/7N w - - 0 1'), turn('e2', 'e3'));
    expect(knight.result).toEqual({ winner: null, reason: 'material' });
    const bishops = playOk(fromFen('8/8/8/3k1b2/8/4p3/4K3/7B w - - 0 1'), turn('e2', 'e3'));
    expect(bishops.result).toEqual({ winner: null, reason: 'material' });
    const opposite = playOk(fromFen('1b6/8/8/3k4/8/4p3/4K3/7B w - - 0 1'), turn('e2', 'e3'));
    expect(opposite.result).toBeUndefined();
    const twoKnights = playOk(fromFen('8/8/8/3k4/8/4p3/4K3/6NN w - - 0 1'), turn('e2', 'e3'));
    expect(twoKnights.result).toBeUndefined();
    const pawn = playOk(fromFen('8/8/8/3k4/8/4p3/P3K3/8 w - - 0 1'), turn('e2', 'e3'));
    expect(pawn.result).toBeUndefined();
  });

  it('ends in a draw when a position comes for the third time', () => {
    const twice = playSan(newGame(), 'Nf3 Nf6 Ng1 Ng8');
    expect(twice.result).toBeUndefined();
    const thrice = playSan(twice, 'Nf3 Nf6 Ng1 Ng8');
    expect(thrice.result).toEqual({ winner: null, reason: 'repetition' });
  });

  it('counts positions as the same only with the same castling rights', () => {
    // The kings walk out and back: the position after 1.e4 e5 comes again, but without castling rights.
    const g = playSan(newGame(), 'e4 e5 Ke2 Ke7 Ke1 Ke8 Ke2 Ke7 Ke1 Ke8');
    expect(g.result).toBeUndefined();
    expect(playSan(g, 'Ke2 Ke7').result).toEqual({ winner: null, reason: 'repetition' });
  });

  it('counts en passant in a position only when it can be played', () => {
    const open = fromFen('4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1');
    const after = playOk(open, turn('e2', 'e4'));
    expect(positionKey(after)).toContain(' e3');
    const pinned = playOk(fromFen('8/8/8/8/k2p3R/8/4P3/4K3 w - - 0 1'), turn('e2', 'e4'));
    expect(toFen(pinned).split(' ')[3]).toBe('e3');
    expect(positionKey(pinned).endsWith(' -')).toBe(true);
  });

  it('ends in a draw after fifty moves each with no capture and no pawn move', () => {
    const g = fromFen('4k3/8/8/8/8/8/8/R3K3 w - - 99 80');
    expect(playOk(g, turn('a1', 'a2')).result).toEqual({ winner: null, reason: 'fiftyMoves' });
    expect(playOk(fromFen('4k3/8/8/8/8/8/8/R3K3 w - - 98 80'), turn('a1', 'a2')).result).toBeUndefined();
    const pawn = playOk(fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 99 80'), turn('a2', 'a3'));
    expect(pawn.result).toBeUndefined();
    expect(pawn.halfmoves).toBe(0);
  });

  it('lets a mate on the fiftieth move stand', () => {
    const g = fromFen('7k/8/6K1/8/8/8/8/R7 w - - 99 80');
    expect(playOk(g, turn('a1', 'a8')).result).toEqual({ winner: 'white', reason: 'checkmate' });
  });

  it('ends when a player resigns', () => {
    const g = resign(newGame(), 'white');
    expect(g.result).toEqual({ winner: 'black', reason: 'resignation' });
    expect(g.moves).toEqual([{ color: 'white', kind: 'resign' }]);
    expect(resign(g, 'black')).toBe(g);
  });
});

describe('Chess rules: replay', () => {
  it('rebuilds a game from its moves', () => {
    const played = playSan(newGame(), 'e4 e5 Nf3 Nc6 Bb5 a6');
    const again = replay(played.moves);
    expect(toFen(again)).toBe(toFen(played));
    expect(again.moves).toEqual(played.moves);
  });

  it('records each move with its colour', () => {
    const g = playSan(newGame(), 'e4 e5');
    expect(g.moves).toEqual([
      { color: 'white', from: S('e2'), to: S('e4') },
      { color: 'black', from: S('e7'), to: S('e5') },
    ]);
  });

  it('throws on an illegal move, a move out of turn, or a move after the end', () => {
    const e4: Move = { color: 'white', from: S('e2'), to: S('e4') };
    expect(() => replay([{ color: 'white', from: S('e2'), to: S('e5') }])).toThrow(/illegal/);
    expect(() => replay([{ color: 'black', from: S('e7'), to: S('e5') }])).toThrow(/turn/);
    expect(() => replay([e4, e4])).toThrow();
    expect(() =>
      replay([
        { color: 'white', kind: 'resign' },
        { color: 'black', from: S('e7'), to: S('e5') },
      ]),
    ).toThrow();
    expect(() =>
      replay([
        { color: 'white', kind: 'resign' },
        { color: 'black', kind: 'resign' },
      ]),
    ).toThrow();
    expect(() => replay([{ color: 'white', from: 99, to: 4 }])).toThrow(/outOfBounds/);
  });
});

describe('Chess rules: SAN in the tests', () => {
  it('reads castling, captures, disambiguation and promotion', () => {
    const g = fromFen('rn2k2r/P6p/8/8/8/2N3N1/8/R3K2R w KQkq - 0 1');
    expect(fromSan(g, 'O-O')).toEqual(turn('e1', 'g1'));
    expect(fromSan(g, 'O-O-O')).toEqual(turn('e1', 'c1'));
    expect(fromSan(g, 'Nce4')).toEqual(turn('c3', 'e4'));
    expect(fromSan(g, 'axb8=Q')).toEqual(turn('a7', 'b8', 'q'));
    expect(() => fromSan(g, 'Ne4')).toThrow();
  });
});
