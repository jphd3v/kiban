import { play, pointFromName, type GameState, type Turn } from '../rules';

/** A move in ICCS coordinates, such as `H2-E2`: files a–i from Red's left, ranks 0–9 from Red's side. */
export function fromIccs(move: string): Turn {
  const m = /^([a-i][0-9])-([a-i][0-9])$/i.exec(move);
  if (!m) throw new Error(`Not a move: ${move}`);
  return { from: pointFromName(m[1]), to: pointFromName(m[2]) };
}

/** Plays moves in ICCS coordinates, separated by spaces, throwing on one the rules refuse. */
export function playIccs(state: GameState, moves: string): GameState {
  for (const move of moves.split(/\s+/).filter(Boolean)) {
    const r = play(state, fromIccs(move));
    if (!r.ok) throw new Error(`${move}: ${r.reason}`);
    state = r.state;
  }
  return state;
}
