/**
 * Replaying a game's moves from its start: the finished-game records, and looking back through a
 * game that is still on.
 */
import { GameState, IllegalReason, Move, newGame, pass, play, resign, resumePlay } from './rules';

/** A move as a replay reads it: a play needs only its point, since the rules work out the captures. */
export type ReplayedMove = { kind: 'play'; point: number } | { kind: 'pass' } | Extract<Move, { kind: 'resign' }>;

/** The position a game starts from, as `newGame` sets it up: with two or more handicap stones, White moves first. */
export const startOf = (game: Pick<GameState, 'size' | 'komi' | 'handicap'>): GameState => ({
  ...newGame(game.size, undefined, game.handicap ?? 0),
  komi: game.komi,
});

/**
 * One more move of a game being replayed. A move after two passes takes the game back to play
 * first, as when players resume to settle a group.
 */
export function replayMove(g: GameState, m: ReplayedMove): { ok: true; state: GameState } | { ok: false; reason: IllegalReason } {
  if (m.kind === 'resign') return { ok: true, state: resign(g, m.color) };
  if (g.phase === 'scoring') g = resumePlay(g);
  if (m.kind === 'pass') return { ok: true, state: pass(g) };
  const r = play(g, m.point);
  return r.ok ? { ok: true, state: r.state } : r;
}

/** The game after its first `n` moves: the board, the captures and whose turn it was then. */
export function positionAt(game: GameState, n: number): GameState {
  let g = startOf(game);
  for (const m of game.moves.slice(0, n)) {
    const r = replayMove(g, m);
    if (!r.ok) throw new Error(`Move ${g.moves.length + 1} of the game replays as ${r.reason}`);
    g = r.state;
  }
  return g;
}
