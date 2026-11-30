import { newGame, play, replay, toFen } from '../rules';
import { GAMES } from './games/games';
import { fromNumbers, playNumbers } from './helpers';

describe('Checkers rules: real games', () => {
  it.each(GAMES.filter((g) => !g.repetition).map((g) => [g.name, g]))('replays %s move for move', (_, game) => {
    const end = playNumbers(newGame(), game.moves);
    expect(end.moves).toHaveLength(game.moves.split(' ').length);
    // Each game ended over the board by resignation or agreement, which the moves don't record.
    expect(end.result).toBeUndefined();
    expect(toFen(replay(end.moves))).toBe(toFen(end));
  });

  it('ends a game as a draw where the masters repeated a position a third time and played on', () => {
    // Over the board a repetition is a draw only when claimed; here it ends the game.
    const game = GAMES.find((g) => g.repetition)!;
    const moves = game.moves.split(' ');
    const at = game.repetition!;
    const end = playNumbers(newGame(), moves.slice(0, at).join(' '));
    expect(end.result).toEqual({ winner: null, reason: 'repetition' });
    expect(playNumbers(newGame(), moves.slice(0, at - 1).join(' ')).result).toBeUndefined();
    // The masters' next move is legal in the position, but the game is over.
    expect(play(end, fromNumbers({ ...end, result: undefined }, moves[at]))).toEqual({ ok: false, reason: 'over' });
  });
});
