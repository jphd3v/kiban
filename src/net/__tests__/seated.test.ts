import type { Player } from '../api';
import { finishedFor, invitationCount, loadSeated, seatOf, yourMoveCount, type SeatedRow } from '../seated';

type Row = SeatedRow<'red' | 'black'>;
const ME = 'me';
const SEATS = ['red', 'black'] as const;
const row = (fields: Partial<Row>): Row => ({
  id: 'g',
  rules_version: 1,
  red: null,
  black: null,
  created_by: 'other',
  invited: null,
  status: 'open',
  to_play: 'red',
  move_count: 0,
  result: null,
  created_at: '2026-11-11T00:00:00Z',
  updated_at: '2026-11-11T00:00:00Z',
  ...fields,
});

describe('a game of two seats online', () => {
  const games = [
    row({ id: 'mine', status: 'playing', red: ME, black: 'other', to_play: 'red' }),
    row({ id: 'theirs', status: 'playing', red: ME, black: 'other', to_play: 'black' }),
    row({ id: 'asked', status: 'open', red: 'other', invited: ME }),
    row({ id: 'open', status: 'open', black: 'other' }),
    row({ id: 'over', status: 'over', red: ME, black: 'other', to_play: 'red' }),
  ];
  const me: Player = { id: ME, name: 'Me', avatar: null, last_seen_at: null };

  it('finds the member’s seat by the game’s own seat names', () => {
    expect(seatOf(SEATS, games[0], ME)).toBe('red');
    expect(seatOf(SEATS, games[0], 'other')).toBe('black');
    expect(seatOf(SEATS, games[3], ME)).toBeNull();
    expect(seatOf(SEATS, games[0], undefined)).toBeNull();
  });

  it('counts the games waiting for the member’s move and the invitations waiting for an answer', () => {
    expect(yourMoveCount(games, ME)).toBe(1);
    expect(invitationCount(games, ME)).toBe(1);
    expect(yourMoveCount(games, undefined)).toBe(0);
  });

  it('loads the games and names everyone they list', async () => {
    const load = await loadSeated({ seats: SEATS, listGames: async () => games }, me);
    expect(load.games).toBe(games);
    expect(load.yourMove).toBe(1);
    expect(load.yourMoveGame).toBe('mine');
    expect(load.invitations).toBe(1);
    expect(new Set(load.players)).toEqual(new Set([ME, 'other']));
  });

  it('names no one game when several wait for the member’s move', async () => {
    const two = [...games, row({ id: 'mine2', status: 'playing', red: 'other', black: ME, to_play: 'black' })];
    const load = await loadSeated({ seats: SEATS, listGames: async () => two }, me);
    expect(load.yourMove).toBe(2);
    expect(load.yourMoveGame).toBeUndefined();
  });

  it('reads each finished game from the member’s side, with whom and when', () => {
    const over = (id: string, red: string | null, black: string | null, winner: string | null) =>
      row({ id, status: 'over', red, black, result: { winner, reason: 'x' }, updated_at: `2026-11-2${id.length}T00:00:00Z` });
    const rows = [
      over('w', ME, 'other', 'red'),
      over('lo', 'other', ME, 'red'),
      over('dra', ME, null, null),
      over('none', 'a', 'b', 'red'),
      row({ id: 'live', status: 'playing', red: ME, black: 'other' }),
    ];
    expect(finishedFor(SEATS, rows, ME)).toEqual([
      {
        id: 'w',
        seat: 'red',
        opponent: 'other',
        outcome: 'won',
        endedAt: '2026-11-21T00:00:00Z',
        rules: 1,
        moves: 0,
        result: { winner: 'red', reason: 'x' },
      },
      {
        id: 'lo',
        seat: 'black',
        opponent: 'other',
        outcome: 'lost',
        endedAt: '2026-11-22T00:00:00Z',
        rules: 1,
        moves: 0,
        result: { winner: 'red', reason: 'x' },
      },
      {
        id: 'dra',
        seat: 'red',
        opponent: null,
        outcome: 'drawn',
        endedAt: '2026-11-23T00:00:00Z',
        rules: 1,
        moves: 0,
        result: { winner: null, reason: 'x' },
      },
    ]);
  });
});
