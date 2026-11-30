import { KIND_LETTER, kindOf, legalTurns, play, squareName, type GameState, type Promotion, type Turn } from '../rules';

/** The legal turn a move in standard algebraic notation names, such as `Nbd7`, `exd6`, `e8=Q+` or `O-O-O`. */
export function fromSan(state: GameState, san: string): Turn {
  const s = san.replace(/[+#!?]+$/, '');
  const turns = legalTurns(state);
  const back = state.toPlay === 'white' ? 0 : 56;
  let found: Turn[];
  if (s === 'O-O' || s === 'O-O-O') {
    const to = back + (s === 'O-O' ? 6 : 2);
    found = turns.filter((t) => t.from === back + 4 && t.to === to && kindOf(state.board[t.from]) === 6);
  } else {
    const m = /^([NBRQK])?([a-h])?([1-8])?x?([a-h][1-8])(?:=([NBRQ]))?$/.exec(s);
    if (!m) throw new Error(`Not a move: ${san}`);
    const [, piece = '', file, rank, to, promo] = m;
    found = turns.filter((t) => {
      const name = squareName(t.from);
      return (
        KIND_LETTER[kindOf(state.board[t.from])] === (piece || 'P') &&
        squareName(t.to) === to &&
        (!file || name[0] === file) &&
        (!rank || name[1] === rank) &&
        (t.promotion ?? '') === (promo ? (promo.toLowerCase() as Promotion) : '')
      );
    });
  }
  if (found.length !== 1) throw new Error(`${san}: ${found.length} matching moves`);
  return found[0];
}

/** Plays moves given in standard algebraic notation, throwing on one the rules refuse. */
export function playSan(state: GameState, moves: string): GameState {
  for (const san of moves.split(/\s+/).filter((w) => w && !/^\d+\.+$/.test(w))) {
    const r = play(state, fromSan(state, san.replace(/^\d+\.+/, '')));
    if (!r.ok) throw new Error(`${san}: ${r.reason}`);
    state = r.state;
  }
  return state;
}
