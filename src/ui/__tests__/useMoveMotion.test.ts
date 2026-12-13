import { captureExit, captureDuration, glideBotDelay, motionOf } from '../useMoveMotion';

// A 4×4 board, squares 0 to 15 row by row: upper case one side, lower case the other, '.' empty.
const board = (rows: string) => rows.replace(/\s/g, '').split('');
const cell = (s: number) => ({ x: (s % 4) * 10, y: Math.floor(s / 4) * 10 });
const o = { empty: '.', side: (p: string) => p === p.toUpperCase(), cell, jumps: false };

describe('motionOf', () => {
  it('allows more time for a capture across the board, keeping long trips under seven tenths of a second', () => {
    expect(captureDuration(2)).toBeGreaterThan(500);
    expect(captureDuration(8)).toBeGreaterThan(captureDuration(2));
    expect(captureDuration(14)).toBeLessThan(700);
  });

  it('lets a capture reach the card before the bot replies, without delaying a quiet move', () => {
    const before = { board: [1, 0, 2] };
    const quiet = { board: [0, 1, 2] };
    const taken = { board: [0, 0, 1] };
    expect(glideBotDelay(quiet, before)).toBe(glideBotDelay(before));
    expect(glideBotDelay(taken, before)).toBeGreaterThan(500 + captureDuration(12));
  });

  it('takes a piece fully past the closer side of the board, including from the edge files', () => {
    expect(captureExit(0, 40, 10)).toBe(-10);
    expect(captureExit(10, 40, 10)).toBe(-20);
    expect(captureExit(20, 40, 10)).toBe(20);
    expect(captureExit(30, 40, 10)).toBe(10);
  });

  it('carries a pawn to the far rank before showing its promotion', () => {
    expect(motionOf(board('.... P... .... ....'), board('Q... .... .... ....'), [4, 0], o)?.mover).toBe('P');
  });

  it('carries both pieces when the king and rook castle', () => {
    const motion = motionOf(board('K..R .... .... ....'), board('.RK. .... .... ....'), [0, 2], o);
    expect(motion?.companion).toEqual({ from: cell(3), to: cell(1), landing: 1, piece: 'R' });
  });

  it('glides the piece from its square to the next, and lifts the piece it lands on away just before it arrives', () => {
    const before = board('R... .... .... r...');
    const after = board('.... .... .... R...');
    expect(motionOf(before, after, [0, 12], o)).toEqual({
      path: [cell(0), cell(12)],
      mover: 'R',
      landing: 12,
      taken: [{ at: cell(12), piece: 'r', after: 0.7 }],
    });
  });

  it('takes each jumped piece as the mover passes over it', () => {
    // 12 → 6 over 9, then 6 → 4 over 5.
    const before = board('.... .m.. .m.. M...');
    const after = board('.... M... .... ....');
    const taken = motionOf(before, after, [12, 6, 4], { ...o, jumps: true })?.taken ?? [];
    expect(taken.map((t) => [t.at, t.after])).toEqual([
      [cell(5), 1.5],
      [cell(9), 0.5],
    ]);
  });

  it('takes a piece on the way only in a game of jumps, and otherwise takes it off once the mover lands', () => {
    const before = board('R... r... .... ....');
    const after = board('.... .... R... ....');
    expect(motionOf(before, after, [0, 8], o)?.taken).toEqual([{ at: cell(4), piece: 'r', after: 1 }]);
  });

  it('lifts a taken piece straight off with no move to glide: a placement that takes', () => {
    const before = board('.... .... .... ...m');
    const after = board('W... .... .... ....');
    expect(motionOf(before, after, [0], o)).toEqual({
      path: [cell(0)],
      mover: 'W',
      landing: 0,
      taken: [{ at: cell(15), piece: 'm', after: 0 }],
    });
  });

  it('moves nothing when a placement takes nothing', () => {
    expect(motionOf(board('.... .... .... ....'), board('W... .... .... ....'), [0], o)).toBeNull();
  });

  it('moves nothing for a change that is not the one move: a piece from nowhere, or two moves at once', () => {
    expect(motionOf(board('R... .... .... r...'), board('.... .... .... R...'), [1, 12], o)).toBeNull();
    expect(motionOf(board('R... .... .... r...'), board('.... .... ..r. R...'), [0, 12], o)).toBeNull();
  });
});
