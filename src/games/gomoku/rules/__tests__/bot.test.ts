import { botMove } from '../bot';
import { newGame, play, pointFromName, pointName, type GameState } from '../rules';

function playAll(names: string[]): GameState {
  return names.reduce((s, name) => {
    const r = play(s, pointFromName(name));
    if (!r.ok) throw new Error(`${name}: ${r.reason}`);
    return r.state;
  }, newGame());
}

const botName = (g: GameState, seed = 1) => pointName(botMove(g, seed));

describe('Gomoku bot', () => {
  it('opens in the centre', () => {
    expect(botName(newGame())).toBe('H8');
  });

  it('completes its own five', () => {
    // Black has H4–H7; White to move would block, but it is Black's turn.
    const g = playAll(['H4', 'A1', 'H5', 'A3', 'H6', 'A5', 'H7', 'C1']);
    expect(['H3', 'H8']).toContain(botName(g));
  });

  it('blocks a four it cannot beat', () => {
    // Black has D8–G8, closed at C8 by White; White must take H8.
    const g = playAll(['D8', 'C8', 'E8', 'A1', 'F8', 'A3', 'G8']);
    expect(botName(g)).toBe('H8');
  });

  it('wins rather than blocks when both are open to it', () => {
    // White has J1–J4 and Black threatens five at H8; White's own five comes first.
    const g = playAll(['D8', 'J1', 'E8', 'J2', 'F8', 'J3', 'G8', 'J4', 'A15']);
    expect(['J5']).toContain(botName(g));
  });

  it('blocks an open three', () => {
    const g = playAll(['F8', 'A1', 'G8', 'A15', 'H8']);
    expect(['E8', 'J8']).toContain(botName(g));
  });

  it('gives the same move for the same position and seed', () => {
    const g = playAll(['H8']);
    expect(botMove(g, 7)).toBe(botMove(g, 7));
  });

  it('plays a whole game against itself, every move legal, to an end', () => {
    let g = newGame();
    for (let i = 0; i < 225 && !g.result; i++) {
      const r = play(g, botMove(g, i));
      if (!r.ok) throw new Error(r.reason);
      g = r.state;
    }
    expect(g.result).toBeDefined();
  });

  it('makes a four and an open three at once when it can', () => {
    // H5 makes E5–H5, closed at D5, and the open three H5–H7: only one of them can be stopped.
    const g = playAll(['E5', 'D5', 'F5', 'A1', 'G5', 'A3', 'H6', 'O1', 'H7', 'O3']);
    expect(botName(g)).toBe('H5');
  });

  it('plays the same move for the same position and seed', () => {
    const g = playAll(['H8', 'J9', 'H9', 'J10']);
    expect(botMove(g, 5)).toBe(botMove(g, 5));
  });
});
