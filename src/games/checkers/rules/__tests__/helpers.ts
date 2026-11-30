import { legalTurns, play, squareFromName, type GameState, type Turn } from '../rules';

/**
 * The legal turn written in standard notation by its two ends, such as `11-15` or `18-02` for a double
 * jump; game records name a capture by where it starts and ends. Throws when no turn or more than one fits.
 */
export function fromNumbers(state: GameState, move: string): Turn {
  const m = /^(\d{1,2})[-x](\d{1,2})$/.exec(move);
  if (!m) throw new Error(`Not a move: ${move}`);
  const from = squareFromName(m[1]);
  const to = squareFromName(m[2]);
  const fits = legalTurns(state).filter((t) => t.path[0] === from && t.path[t.path.length - 1] === to);
  if (fits.length !== 1) throw new Error(`${move}: ${fits.length} turns fit`);
  return fits[0];
}

/** Plays moves in standard notation, separated by spaces, throwing on one the rules refuse. */
export function playNumbers(state: GameState, moves: string): GameState {
  for (const move of moves.split(/\s+/).filter(Boolean)) {
    const r = play(state, fromNumbers(state, move));
    if (!r.ok) throw new Error(`${move}: ${r.reason}`);
    state = r.state;
  }
  return state;
}
