import type { SeatedRow } from '../../net/seated';
import { finishedRecord, keepFinished } from '../finished';
import { newestFirst, seatedStats, statOfLocal, summarize, type GameStat } from '../stats';

type Row = SeatedRow<'white' | 'black'>;
const ME = 'me';

const over = (id: string, white: string | null, black: string | null, winner: string | null, ended: string): Row => ({
  id,
  rules_version: 1,
  white,
  black,
  created_by: ME,
  invited: null,
  status: 'over',
  to_play: 'white',
  move_count: 30,
  result: { winner, reason: winner ? 'blocked' : 'draw' },
  created_at: ended,
  updated_at: ended,
});

function keep(id: string, opponent: 'bot' | 'human', result: { winner: string | null; reason: string } | null, ended: string) {
  keepFinished(
    finishedRecord({
      game: 'mill',
      rules: 1,
      colors: ['white', 'black'],
      saved: { id, opponent, you: 'white', seed: 1, moves: [{ to: 1 }] },
      result,
      final: '',
      you: {},
      endedAt: ended,
    }),
  );
}

const api = (rows: Row[] | Error) => ({
  seats: ['white', 'black'] as const,
  finishedGames: async () => {
    if (rows instanceof Error) throw rows;
    return rows;
  },
});

beforeEach(() => localStorage.clear());

describe('seatedStats', () => {
  it('joins the phone’s records with the member’s online games', async () => {
    keep('b1', 'bot', { winner: 'white', reason: 'pieces' }, '2026-11-20T10:00:00.000Z');
    keep('f1', 'human', { winner: 'black', reason: 'pieces' }, '2026-11-21T10:00:00.000Z');
    const load = await seatedStats('mill', { api: api([over('o1', ME, 'aino', 'black', '2026-11-22T10:00:00.000Z')]), me: ME }, { won: 2 });
    expect(load.games.map((g) => [g.id, g.mode, g.outcome])).toEqual([
      ['b1', 'bot', 'won'],
      ['f1', 'face_to_face', null],
      ['o1', 'online', 'lost'],
    ]);
    expect(load.earlier).toEqual({ won: 2 });
    expect(load.onlineMissing).toBeUndefined();
  });

  it('keeps the phone’s games when the server can’t be reached, and says so', async () => {
    keep('b1', 'bot', null, '2026-11-20T10:00:00.000Z');
    const load = await seatedStats('mill', { api: api(new Error('offline')), me: ME });
    expect(load.games.map((g) => g.outcome)).toEqual(['left']);
    expect(load.onlineMissing).toBe(true);
  });

  it('marks a game against the player’s own bot, and only that', () => {
    const made = (model?: 'own') =>
      statOfLocal(
        finishedRecord({
          game: 'mill',
          rules: 1,
          colors: ['white', 'black'],
          saved: { id: 'x', opponent: 'bot', you: 'white', seed: 1, moves: [], ...(model ? { model } : {}) },
          result: null,
          final: '',
          you: {},
        }),
      );
    expect(made('own').ownBot).toBe(true);
    expect(made().ownBot).toBeUndefined();
  });

  it('reads only the phone without a server', async () => {
    expect(await seatedStats('mill', null)).toEqual({ games: [], earlier: undefined });
  });
});

describe('summarize', () => {
  const stat = (over: Partial<GameStat>): GameStat => ({
    game: 'mill',
    id: 'x',
    mode: 'bot',
    outcome: 'won',
    winner: 'white',
    opponent: null,
    startedAt: null,
    endedAt: '2026-11-22T10:00:00.000Z',
    playMs: null,
    moves: 10,
    reason: 'pieces',
    ...over,
  });

  it('counts by mode and by opponent, with the earlier games in the bot’s and the total', () => {
    const s = summarize({
      games: [
        stat({ outcome: 'won' }),
        stat({ outcome: 'left' }),
        stat({ mode: 'face_to_face', outcome: null }),
        stat({ mode: 'online', outcome: 'lost', opponent: 'aino' }),
        stat({ mode: 'online', outcome: 'drawn', opponent: 'aino' }),
        stat({ mode: 'online', outcome: 'won', opponent: null }),
      ],
      earlier: { won: 1, lost: 2 },
    });
    expect(s.bot).toEqual({ won: 2, lost: 2, drawn: 0, left: 1 });
    expect(s.online).toEqual({ won: 1, lost: 1, drawn: 1, left: 0 });
    expect(s.all).toEqual({ won: 3, lost: 3, drawn: 1, left: 1 });
    expect(s.faceToFace).toBe(1);
    expect(s.earlier).toBe(3);
    expect(s.opponents.get('aino')).toEqual({ won: 0, lost: 1, drawn: 1, left: 0 });
  });

  it('counts the games against the player’s own bot apart, and in the bot’s total too', () => {
    const s = summarize({
      games: [
        stat({ outcome: 'won' }),
        stat({ outcome: 'lost', ownBot: true }),
        stat({ outcome: 'won', ownBot: true }),
        stat({ mode: 'online', outcome: 'won', ownBot: true }),
      ],
    });
    expect(s.ownBot).toEqual({ won: 1, lost: 1, drawn: 0, left: 0 });
    expect(s.bot).toEqual({ won: 2, lost: 1, drawn: 0, left: 0 });
  });

  it('lists the newest first', () => {
    const older = stat({ id: 'a', endedAt: '2026-11-01T00:00:00.000Z' });
    const newer = stat({ id: 'b', endedAt: '2026-11-02T00:00:00.000Z' });
    expect(newestFirst([older, newer]).map((g) => g.id)).toEqual(['b', 'a']);
  });
});
