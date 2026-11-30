/**
 * Sample records, one real game per game, as the record format promises to read them forever: each
 * must keep loading, and replaying under its rules version to the result and position it holds. A
 * change that breaks one breaks every phone's history; give the record a new format instead.
 */
import * as checkers from '../games/checkers/rules/rules';
import * as chess from '../games/chess/rules/rules';
import * as gomoku from '../games/gomoku/rules/rules';
import * as mill from '../games/mill/rules/rules';
import * as reversi from '../games/reversi/rules/rules';
import * as xiangqi from '../games/xiangqi/rules/rules';
import { loadFinished, type FinishedGame } from '../results/finished';
import { statOfLocal } from '../results/stats';
import checkersRecord from './records/checkers.json';
import chessRecord from './records/chess.json';
import gomokuRecord from './records/gomoku.json';
import millRecord from './records/mill.json';
import reversiRecord from './records/reversi.json';
import xiangqiRecord from './records/xiangqi.json';

interface Replayed {
  result?: unknown;
}

const samples: [string, unknown, number, (moves: never) => Replayed, (s: never) => string][] = [
  ['gomoku', gomokuRecord, gomoku.RULES_VERSION, gomoku.replay, gomoku.toText],
  ['mill', millRecord, mill.RULES_VERSION, mill.replay, mill.toText],
  ['chess', chessRecord, chess.RULES_VERSION, chess.replay, chess.toFen],
  ['xiangqi', xiangqiRecord, xiangqi.RULES_VERSION, xiangqi.replay, xiangqi.toFen],
  ['checkers', checkersRecord, checkers.RULES_VERSION, checkers.replay, checkers.toFen],
  ['reversi', reversiRecord, reversi.RULES_VERSION, reversi.replay, reversi.toText],
];

beforeEach(() => localStorage.clear());

describe.each(samples)('the sample %s record', (game, sample, rules, replay, notation) => {
  it('loads, and replays to its result and final position', () => {
    localStorage.setItem(`${game}.finished`, JSON.stringify([sample]));
    const [r] = loadFinished(game) as [FinishedGame];
    expect(r.game).toBe(game);
    expect(r.rules).toBeLessThanOrEqual(rules);
    expect(r.moveTimes).toHaveLength(r.moves.length);
    const end = replay(r.moves as never);
    expect(end.result).toEqual(r.result);
    expect(notation(end as never)).toBe(r.final);
  });

  it('reads as one summary', () => {
    const r = sample as FinishedGame;
    const stat = statOfLocal(r);
    expect(stat).toMatchObject({ game, mode: 'bot', moves: r.moves.length, playMs: r.moveTimes!.at(-1), reason: r.result!.reason });
    expect(stat.outcome).toBe(r.result!.winner === null ? 'drawn' : r.result!.winner === r.you ? 'won' : 'lost');
  });
});
