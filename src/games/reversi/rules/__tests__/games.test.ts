import { counts, flips, fromTranscript, isLegal, mobility, replay, toText, toTranscript } from '../rules';
import { GAMES } from './games/games';

/** Every position of a transcript, one per move. */
function positions(transcript: string) {
  const text = transcript.replace(/\s+/g, '');
  return Array.from({ length: text.length / 2 }, (_, i) => fromTranscript(text.slice(0, 2 * i + 2)));
}

describe('Reversi rules: real games', () => {
  it.each(GAMES.map((g) => [g.name, g]))('replays %s to its published score', (_, game) => {
    const end = fromTranscript(game.transcript);
    expect(end.moves).toHaveLength(game.transcript.length / 2);
    const winner = game.black === game.white ? null : game.black > game.white ? 'black' : 'white';
    expect(end.result).toEqual({ winner, reason: 'count', black: game.black, white: game.white });
    expect(positions(game.transcript).filter((p) => p.passed)).toHaveLength(game.passes);
    expect(toTranscript(end.moves)).toBe(game.transcript.toLowerCase());
    expect(toText(replay(end.moves))).toBe(toText(end));
  });

  it('gives the winner the empty square left when neither player can move', () => {
    const game = GAMES.find((g) => g.name.startsWith('Wettergren'))!;
    const end = fromTranscript(game.transcript);
    expect(counts(end.board)).toEqual({ black: 32, white: 31 });
    expect(end.result).toEqual({ winner: 'black', reason: 'count', black: 33, white: 31 });
  });

  it('passes Black in the middle of a game, and White moves again', () => {
    const game = GAMES.find((g) => g.name.startsWith('Kraczyk'))!;
    const all = positions(game.transcript);
    const first = all.findIndex((p) => p.passed);
    expect(first).toBe(37);
    expect(all[first].passed).toBe('black');
    expect(all[first].toPlay).toBe('white');
    expect(all[first].moves[first].color).toBe('white');
    expect(all[first + 1].moves[first + 1].color).toBe('white');
  });

  it('agrees with itself on which squares are legal, in every position of every game', () => {
    for (const game of GAMES) {
      for (const p of positions(game.transcript)) {
        for (const color of ['black', 'white'] as const) {
          let n = 0;
          for (let s = 0; s < 64; s++) {
            const legal = flips(p.board, color, s).length > 0;
            expect(isLegal(p.board, color, s)).toBe(legal);
            if (legal) n++;
          }
          expect(mobility(p.board, color)).toBe(n);
        }
      }
    }
  });
});
