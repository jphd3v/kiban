import { EMPTY, newGame, play, pointName, pointFromName, replay, resign, SIZE, toText, type GameState } from '../rules';

/** Plays the named points in turn, Black first, and fails on any refused move. */
function playAll(names: string[], state: GameState = newGame()): GameState {
  return names.reduce((s, name) => {
    const r = play(s, pointFromName(name));
    if (!r.ok) throw new Error(`${name}: ${r.reason}`);
    return r.state;
  }, state);
}

describe('Gomoku rules', () => {
  it('starts on an empty 15×15 board with Black to play', () => {
    const g = newGame();
    expect(SIZE).toBe(15);
    expect(g.board).toHaveLength(225);
    expect(g.board.every((c) => c === EMPTY)).toBe(true);
    expect(g.toPlay).toBe('black');
    expect(g.result).toBeUndefined();
  });

  it('names points by column letter, without I, and row number from the bottom', () => {
    expect(pointName(0)).toBe('A15');
    expect(pointName(224)).toBe('P1');
    expect(pointName(pointFromName('H8'))).toBe('H8');
    expect(() => pointFromName('I3')).toThrow();
  });

  it('alternates the players and records each move', () => {
    const g = playAll(['H8', 'H9']);
    expect(g.toPlay).toBe('black');
    expect(g.moves).toEqual([
      { color: 'black', kind: 'play', point: pointFromName('H8') },
      { color: 'white', kind: 'play', point: pointFromName('H9') },
    ]);
  });

  it('refuses a taken point and a point off the board', () => {
    const g = playAll(['H8']);
    expect(play(g, pointFromName('H8'))).toEqual({ ok: false, reason: 'occupied' });
    expect(play(g, -1)).toEqual({ ok: false, reason: 'outOfBounds' });
    expect(play(g, 225)).toEqual({ ok: false, reason: 'outOfBounds' });
    expect(play(g, 1.5)).toEqual({ ok: false, reason: 'outOfBounds' });
  });

  it.each([
    ['a row', ['A1', 'A3', 'B1', 'B3', 'C1', 'C3', 'D1', 'D3', 'E1']],
    ['a column', ['H1', 'J1', 'H2', 'J2', 'H3', 'J3', 'H4', 'J4', 'H5']],
    ['a diagonal', ['A1', 'A3', 'B2', 'B4', 'C3', 'C5', 'D4', 'D6', 'E5']],
    ['an anti-diagonal', ['E1', 'A1', 'D2', 'A2', 'C3', 'A3', 'B4', 'A4', 'A5']],
  ])('ends the game when a player makes five in %s', (_, names) => {
    const g = playAll(names);
    expect(g.result).toEqual({ winner: 'black', reason: 'five' });
    expect(g.five).toHaveLength(5);
    expect(play(g, pointFromName('P15'))).toEqual({ ok: false, reason: 'over' });
  });

  it('counts six or more in a row as a win, the line through the last stone', () => {
    // Black fills A1–C1 and E1–F1, then D1 joins them into six.
    const g = playAll(['A1', 'A3', 'B1', 'B3', 'C1', 'C3', 'E1', 'D3', 'F1', 'G3', 'D1']);
    expect(g.result).toEqual({ winner: 'black', reason: 'five' });
    expect(g.five?.map(pointName).sort()).toEqual(['A1', 'B1', 'C1', 'D1', 'E1', 'F1']);
  });

  it('does not count four, or five broken by the edge or the other colour', () => {
    const g = playAll(['A1', 'A3', 'B1', 'B3', 'C1', 'C3', 'D1', 'E1', 'P1', 'D3']);
    expect(g.result).toBeUndefined();
  });

  it('gives White the win when Black resigns, and refuses a move after it', () => {
    const g = resign(playAll(['H8']), 'black');
    expect(g.result).toEqual({ winner: 'white', reason: 'resignation' });
    expect(g.moves.at(-1)).toEqual({ color: 'black', kind: 'resign' });
    expect(play(g, pointFromName('A1'))).toEqual({ ok: false, reason: 'over' });
  });

  it('calls a full board with no five a draw', () => {
    // Colour by (column + 2 × row) mod 4: no line in any direction holds more than two of a colour.
    const blackAt = (p: number) => ((p % SIZE) + 2 * Math.floor(p / SIZE)) % 4 < 2;
    const points = [...Array(SIZE * SIZE).keys()];
    const blacks = points.filter(blackAt);
    const whites = points.filter((p) => !blackAt(p));
    let g = newGame();
    while (blacks.length || whites.length) {
      const next = g.toPlay === 'black' ? blacks.shift() : whites.shift();
      if (next === undefined) throw new Error('the pattern is uneven');
      const r = play(g, next);
      if (!r.ok) throw new Error(r.reason);
      g = r.state;
    }
    expect(g.result).toEqual({ winner: null, reason: 'draw' });
  });

  it('replays a move list to the same game', () => {
    const g = resign(playAll(['H8', 'H9', 'J8']), 'white');
    expect(replay(g.moves)).toEqual(g);
  });

  it('refuses to replay a move out of turn or onto a taken point', () => {
    expect(() => replay([{ color: 'white', kind: 'play', point: 0 }])).toThrow();
    expect(() =>
      replay([
        { color: 'black', kind: 'play', point: 0 },
        { color: 'white', kind: 'play', point: 0 },
      ]),
    ).toThrow();
  });
});

describe('Gomoku position as text', () => {
  it('writes the board row by row from A15, then the side to play', () => {
    const text = toText(playAll(['A15', 'B15']));
    expect(text).toBe('bw' + '.'.repeat(SIZE * SIZE - 2) + ' b');
  });
});
