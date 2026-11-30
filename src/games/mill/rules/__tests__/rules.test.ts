import {
  toText,
  BLACK,
  EMPTY,
  MILLS,
  QUIET_LIMIT,
  WHITE,
  legalTurns,
  newGame,
  phaseOf,
  play,
  pointFromName,
  pointName,
  removable,
  replay,
  resign,
  step,
  targets,
  type Cell,
  type Color,
  type GameState,
  type Turn,
} from '../rules';

const P = pointFromName;

/** A position in the moving phase (nothing in hand) unless `inHand` says otherwise. */
function position(white: string[], black: string[], toPlay: Color, inHand = { white: 0, black: 0 }, quiet = 0): GameState {
  const board = Array<Cell>(24).fill(EMPTY);
  for (const n of white) board[P(n)] = WHITE;
  for (const n of black) board[P(n)] = BLACK;
  return { board, toPlay, inHand, quiet, moves: [] };
}

function playOk(state: GameState, turn: Turn): GameState {
  const r = play(state, turn);
  if (!r.ok) throw new Error(`${JSON.stringify(turn)}: ${r.reason}`);
  return r.state;
}

/** Places on the named points in turn, White first. */
const placeAll = (names: string[], state = newGame()) => names.reduce((s, n) => playOk(s, { kind: 'place', to: P(n) }), state);

describe('Mill rules: the board', () => {
  it('names the 24 points on the 7×7 grid, a1 bottom left', () => {
    expect(pointName(0)).toBe('a7');
    expect(pointName(3)).toBe('g4');
    expect(pointName(8)).toBe('b6');
    expect(pointName(21)).toBe('d3');
    for (let p = 0; p < 24; p++) expect(P(pointName(p))).toBe(p);
    expect(() => P('d4')).toThrow();
    expect(() => P('a2')).toThrow();
  });

  it('has 16 mills of three points', () => {
    expect(MILLS).toHaveLength(16);
    expect(MILLS.map((m) => m.map(pointName).sort().join())).toEqual(
      expect.arrayContaining(['a1,a4,a7', 'a4,b4,c4', 'd5,d6,d7', 'c3,d3,e3']),
    );
  });

  it('starts empty with nine pieces each in hand, White to place', () => {
    const g = newGame();
    expect(g.board.every((c) => c === EMPTY)).toBe(true);
    expect(g.inHand).toEqual({ white: 9, black: 9 });
    expect(g.toPlay).toBe('white');
    expect(phaseOf(g, 'white')).toBe('placing');
  });
});

describe('Mill rules: placing', () => {
  it('alternates the players and records each turn', () => {
    const g = placeAll(['a7', 'd7']);
    expect(g.board[P('a7')]).toBe(WHITE);
    expect(g.board[P('d7')]).toBe(BLACK);
    expect(g.inHand).toEqual({ white: 8, black: 8 });
    expect(g.toPlay).toBe('white');
    expect(g.moves).toEqual([
      { color: 'white', kind: 'place', to: P('a7') },
      { color: 'black', kind: 'place', to: P('d7') },
    ]);
  });

  it('refuses a taken point, a point off the board, and moving while pieces are in hand', () => {
    const g = placeAll(['a7', 'd7']);
    expect(play(g, { kind: 'place', to: P('a7') })).toEqual({ ok: false, reason: 'occupied' });
    expect(play(g, { kind: 'place', to: 24 })).toEqual({ ok: false, reason: 'outOfBounds' });
    expect(play(g, { kind: 'move', from: P('a7'), to: P('a4') })).toEqual({ ok: false, reason: 'mustPlace' });
  });

  it('moves on to moving once all eighteen pieces are placed', () => {
    const names = ['a7', 'd7', 'g7', 'g4', 'g1', 'd1', 'a1', 'b6', 'd6', 'f6', 'f4', 'f2', 'd2', 'b2', 'b4', 'c5', 'd5', 'e5'];
    const g = placeAll(names);
    expect(g.inHand).toEqual({ white: 0, black: 0 });
    expect(phaseOf(g, 'white')).toBe('moving');
    expect(play(g, { kind: 'place', to: P('e4') })).toEqual({ ok: false, reason: 'mustMove' });
  });
});

describe('Mill rules: mills and removal', () => {
  it('a mill asks for a removal, and the turn carries it', () => {
    const g = placeAll(['a7', 'b6', 'd7', 'd6']);
    expect(step(g, { kind: 'place', to: P('g7') })).toEqual({ ok: true, board: expect.any(Array), mill: [P('a7'), P('d7'), P('g7')] });
    expect(play(g, { kind: 'place', to: P('g7') })).toEqual({ ok: false, reason: 'removeRequired' });
    const after = playOk(g, { kind: 'place', to: P('g7'), remove: P('b6') });
    expect(after.board[P('b6')]).toBe(EMPTY);
    expect(after.mill).toEqual([P('a7'), P('d7'), P('g7')]);
    expect(after.toPlay).toBe('black');
  });

  it('refuses a removal without a mill, of an empty point or of your own piece', () => {
    const g = placeAll(['a7', 'b6', 'd7', 'd6']);
    expect(play(g, { kind: 'place', to: P('a1'), remove: P('b6') })).toEqual({ ok: false, reason: 'noMill' });
    expect(play(g, { kind: 'place', to: P('g7'), remove: P('f6') })).toEqual({ ok: false, reason: 'cannotRemove' });
    expect(play(g, { kind: 'place', to: P('g7'), remove: P('a7') })).toEqual({ ok: false, reason: 'cannotRemove' });
  });

  it('protects pieces in a mill while the opponent has others', () => {
    const g = position(['a1', 'a4', 'g1', 'd2'], ['b6', 'd6', 'f6', 'g4'], 'white');
    // White moves d2 to d1, closing a1-d1-g1.
    expect(removable(g.board, 'black').map(pointName)).toEqual(['g4']);
    expect(play(g, { kind: 'move', from: P('d2'), to: P('d1'), remove: P('d6') })).toEqual({ ok: false, reason: 'cannotRemove' });
    expect(playOk(g, { kind: 'move', from: P('d2'), to: P('d1'), remove: P('g4') }).board[P('g4')]).toBe(EMPTY);
  });

  it('lets any piece go when every one of them is in a mill', () => {
    const g = position(['a1', 'a4', 'g1', 'd2'], ['b6', 'd6', 'f6'], 'white');
    expect(removable(g.board, 'black').map(pointName).sort()).toEqual(['b6', 'd6', 'f6']);
    expect(playOk(g, { kind: 'move', from: P('d2'), to: P('d1'), remove: P('d6') }).board[P('d6')]).toBe(EMPTY);
  });

  it('removes one piece when a move closes two mills', () => {
    // Placing d7 closes a7-d7-g7 and d7-d6-d5.
    const g = position(['a7', 'g7', 'd6', 'd5'], ['a1', 'g1', 'f2', 'b2'], 'white', { white: 1, black: 1 });
    const r = step(g, { kind: 'place', to: P('d7') });
    expect(r.ok && r.mill?.map(pointName).sort()).toEqual(['a7', 'd5', 'd6', 'd7', 'g7']);
    const after = playOk(g, { kind: 'place', to: P('d7'), remove: P('a1') });
    expect(after.board.filter((c) => c === BLACK)).toHaveLength(3);
    expect(after.toPlay).toBe('black');
  });

  it('closing the same mill again, after moving out and back, counts', () => {
    let g = position(['a1', 'd1', 'g1', 'f4'], ['b6', 'd6', 'f6', 'a7'], 'white');
    g = playOk(g, { kind: 'move', from: P('d1'), to: P('d2') });
    g = playOk(g, { kind: 'move', from: P('a7'), to: P('a4') });
    expect(play(g, { kind: 'move', from: P('d2'), to: P('d1') })).toEqual({ ok: false, reason: 'removeRequired' });
  });
});

describe('Mill rules: moving and flying', () => {
  it('moves a piece along a line to an empty neighbour only', () => {
    const g = position(['a7', 'd2', 'g1', 'b4'], ['d7', 'f4', 'b2', 'e3'], 'white');
    expect(targets(g, P('a7')).map(pointName).sort()).toEqual(['a4']);
    expect(targets(g, P('d2')).map(pointName).sort()).toEqual(['d1', 'd3', 'f2']);
    expect(play(g, { kind: 'move', from: P('a7'), to: P('a1') })).toEqual({ ok: false, reason: 'notAdjacent' });
    expect(play(g, { kind: 'move', from: P('a7'), to: P('d7') })).toEqual({ ok: false, reason: 'occupied' });
    expect(play(g, { kind: 'move', from: P('d7'), to: P('d6') })).toEqual({ ok: false, reason: 'notYours' });
    expect(playOk(g, { kind: 'move', from: P('a7'), to: P('a4') }).board[P('a4')]).toBe(WHITE);
  });

  it('lets a player down to three pieces fly to any empty point', () => {
    const g = position(['a7', 'd2', 'g1'], ['d7', 'f4', 'b2', 'e3'], 'white');
    expect(phaseOf(g, 'white')).toBe('flying');
    expect(phaseOf(g, 'black')).toBe('moving');
    expect(targets(g, P('a7'))).toHaveLength(24 - 7);
    expect(playOk(g, { kind: 'move', from: P('a7'), to: P('e5') }).board[P('e5')]).toBe(WHITE);
  });
});

describe('Mill rules: the end', () => {
  it('a player left with two pieces loses', () => {
    const g = position(['a1', 'g1', 'd2', 'f4'], ['b6', 'd6', 'a7'], 'white');
    const after = playOk(g, { kind: 'move', from: P('d2'), to: P('d1'), remove: P('a7') });
    expect(after.result).toEqual({ winner: 'white', reason: 'pieces' });
    expect(play(after, { kind: 'move', from: P('b6'), to: P('b4') })).toEqual({ ok: false, reason: 'over' });
  });

  it('a player who cannot move loses', () => {
    // Black's a7, d7, g4 and g1 are hemmed in by White except for d1, which White's d2 then takes.
    const g = position(['a4', 'g7', 'd6', 'f4', 'd2'], ['a7', 'd7', 'g1', 'g4'], 'white');
    expect(g.result).toBeUndefined();
    expect(playOk(g, { kind: 'move', from: P('d2'), to: P('d1') }).result).toEqual({ winner: 'white', reason: 'blocked' });
  });

  it('a player with three pieces is never blocked, because they fly', () => {
    const g = position(['a4', 'g7', 'd6', 'f4', 'd2'], ['a7', 'd7', 'g4'], 'white');
    expect(playOk(g, { kind: 'move', from: P('d2'), to: P('d1') }).result).toBeUndefined();
  });

  it(`is a draw after ${QUIET_LIMIT} moves in a row without a mill`, () => {
    const g = position(['a7', 'd7', 'g1'], ['b2', 'd1', 'f6'], 'white', { white: 0, black: 0 }, QUIET_LIMIT - 1);
    const after = playOk(g, { kind: 'move', from: P('a7'), to: P('a4') });
    expect(after.quiet).toBe(QUIET_LIMIT);
    expect(after.result).toEqual({ winner: null, reason: 'draw' });
  });

  it('counts quiet moves only while moving, and a mill starts the count again', () => {
    expect(placeAll(['a7', 'd7']).quiet).toBe(0);
    let g = position(['a1', 'd1', 'g1', 'f4'], ['b6', 'd6', 'f6', 'a7'], 'white', { white: 0, black: 0 }, 10);
    g = playOk(g, { kind: 'move', from: P('d1'), to: P('d2') });
    expect(g.quiet).toBe(11);
    g = playOk(g, { kind: 'move', from: P('a7'), to: P('a4') });
    g = playOk(g, { kind: 'move', from: P('d2'), to: P('d1'), remove: P('a4') });
    expect(g.quiet).toBe(0);
  });

  it('a resignation ends the game for the other player', () => {
    const g = resign(placeAll(['a7']), 'black');
    expect(g.result).toEqual({ winner: 'white', reason: 'resignation' });
  });
});

describe('Mill rules: turns and replay', () => {
  it('lists every legal turn, a removal for each choice after a mill', () => {
    expect(legalTurns(newGame())).toHaveLength(24);
    const g = placeAll(['a7', 'b6', 'd7', 'd6']);
    const closing = legalTurns(g).filter((t) => t.to === P('g7'));
    expect(closing.map((t) => pointName(t.remove!)).sort()).toEqual(['b6', 'd6']);
    for (const t of legalTurns(g)) expect(play(g, t).ok).toBe(true);
  });

  it('replays the moves into the same game and refuses one out of turn', () => {
    const g = playOk(placeAll(['a7', 'b6', 'd7', 'd6']), { kind: 'place', to: P('g7'), remove: P('b6') });
    expect(replay(g.moves)).toEqual(g);
    expect(() => replay([{ color: 'black', kind: 'place', to: 0 }])).toThrow(/turn/);
  });
});

describe('Mill position as text', () => {
  it('writes the 24 points, the side to play and the pieces each has yet to place', () => {
    const r = play(newGame(), { kind: 'place', to: 0 });
    if (!r.ok) throw new Error(r.reason);
    expect(toText(r.state)).toBe('w' + '.'.repeat(23) + ' b 8 9');
  });
});
