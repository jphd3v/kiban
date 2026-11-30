import {
  familyGameOf,
  headToHead,
  lastOnline,
  memberRecord,
  mostGames,
  mostImproved,
  playerFacts,
  topPlayers,
  type FamilyGame,
} from '../family';

let n = 0;
/** A finished game between two members; `winner` null for a draw. */
const g = (a: string, b: string | null, winner: string | null, endedAt = '2026-11-20T10:00:00.000Z', game = 'chess'): FamilyGame => ({
  game,
  id: `g${n++}`,
  players: [a, b],
  winner,
  drawn: winner === null,
  endedAt,
  moves: 30,
});

describe('topPlayers', () => {
  it('orders by wins, then win rate, and ranks nobody before five finished games', () => {
    const games = [
      ...Array.from({ length: 4 }, () => g('aino', 'mikko', 'aino')),
      g('aino', 'mikko', 'mikko'),
      g('aino', 'mikko', null),
      g('you', 'aino', 'you'),
      g('you', 'aino', 'aino'),
      g('you', 'mikko', 'you'),
      g('you', 'mikko', 'mikko'),
      g('lumi', 'you', 'lumi'),
    ];
    const { ranked, unranked } = topPlayers(games);
    expect(ranked.map((r) => [r.member, r.games, r.won, r.drawn, r.lost])).toEqual([
      ['aino', 8, 5, 1, 2],
      ['you', 5, 2, 0, 3],
      ['mikko', 8, 2, 1, 5],
    ]);
    expect(ranked[0].rate).toBeCloseTo(5 / 8);
    expect(unranked).toEqual([{ member: 'lumi', games: 1, won: 1, drawn: 0, lost: 0, rate: 1 }]);
  });

  it('breaks a tie in wins by the win rate', () => {
    const games = [...Array.from({ length: 3 }, () => g('a', 'b', 'a')), ...Array.from({ length: 2 }, () => g('a', 'b', 'b'))];
    const more = [...Array.from({ length: 3 }, () => g('c', 'b', 'c')), ...Array.from({ length: 4 }, () => g('c', 'b', 'b'))];
    expect(topPlayers([...games, ...more]).ranked.map((r) => r.member)).toEqual(['b', 'a', 'c']);
  });

  it('leaves out a member who has left the family', () => {
    expect(topPlayers([g('a', null, 'a')]).unranked.map((r) => r.member)).toEqual(['a']);
  });
});

describe('mostGames', () => {
  it('counts each member’s games in the month of `now`, most first', () => {
    const games = [
      g('a', 'b', 'a', '2026-11-02T10:00:00.000Z'),
      g('a', 'c', 'a', '2026-11-03T10:00:00.000Z'),
      g('a', 'b', 'a', '2026-10-30T10:00:00.000Z'),
    ];
    expect(mostGames(games, new Date('2026-11-22T12:00:00.000Z'))).toEqual([
      { member: 'a', games: 2 },
      { member: 'b', games: 1 },
      { member: 'c', games: 1 },
    ]);
  });
});

describe('mostImproved', () => {
  const series = (member: string, wins: boolean[]) =>
    wins.map((won, i) => g(member, `${member}x`, won ? member : `${member}x`, `2026-11-${String(i + 1).padStart(2, '0')}T10:00:00.000Z`));

  it('compares the last ten games with the ten before, and needs twenty', () => {
    const climber = series('m', [
      ...Array(10)
        .fill(false)
        .map((_, i) => i < 3),
      ...Array(10)
        .fill(false)
        .map((_, i) => i < 6),
    ]);
    const short = series('s', Array(19).fill(true));
    expect(mostImproved([...climber, ...short])).toEqual({ member: 'm', before: 3, after: 6 });
  });

  it('names nobody when no one won more', () => {
    expect(mostImproved(series('m', Array(20).fill(true)))).toBeNull();
  });
});

describe('headToHead', () => {
  it('counts each member’s wins against each other member', () => {
    const t = headToHead([g('a', 'b', 'a'), g('a', 'b', 'a'), g('b', 'a', 'b'), g('a', 'b', null)]);
    expect(t.get('a')?.get('b')).toBe(2);
    expect(t.get('b')?.get('a')).toBe(1);
  });
});

describe('playerFacts', () => {
  it('gives each member their games, the game they play most and their last game', () => {
    const games = [
      g('a', 'b', 'a', '2026-11-01T10:00:00.000Z', 'chess'),
      g('a', 'b', 'a', '2026-11-02T10:00:00.000Z', 'chess'),
      g('a', 'c', 'c', '2026-11-05T10:00:00.000Z', 'go'),
    ];
    expect(playerFacts(games, 'a')).toEqual({
      games: 3,
      playsMost: 'chess',
      last: { game: 'go', opponent: 'c', endedAt: '2026-11-05T10:00:00.000Z' },
    });
    expect(playerFacts(games, 'z')).toEqual({ games: 0, playsMost: null, last: null });
  });
});

describe('memberRecord', () => {
  const games = [g('aino', 'you', 'aino'), g('aino', 'mikko', 'mikko'), g('you', 'aino', null), g('mikko', 'you', 'you')];

  it('counts a member’s games, and those against one other member', () => {
    expect(memberRecord(games, 'aino')).toEqual({ games: 3, won: 1, lost: 1, drawn: 1 });
    expect(memberRecord(games, 'aino', 'you')).toEqual({ games: 2, won: 1, lost: 0, drawn: 1 });
    expect(memberRecord(games, 'lumi')).toEqual({ games: 0, won: 0, lost: 0, drawn: 0 });
  });
});

describe('lastOnline', () => {
  const now = new Date(2026, 10, 22, 12);
  const at = (y: number, m: number, d: number, h = 9) => new Date(y, m, d, h).toISOString();
  it('says it in days, never the hour', () => {
    expect(lastOnline(at(2026, 10, 22), now)).toEqual({ kind: 'today' });
    expect(lastOnline(at(2026, 10, 21, 23), now)).toEqual({ kind: 'yesterday' });
    expect(lastOnline(at(2026, 10, 17), now)).toEqual({ kind: 'days', n: 5 });
    expect(lastOnline(at(2026, 10, 1), now)).toEqual({ kind: 'weeks', n: 3 });
    expect(lastOnline(at(2026, 9, 1), now)).toEqual({ kind: 'longer' });
    expect(lastOnline(null, now)).toBeNull();
  });
});

describe('familyGameOf', () => {
  const row = (white: string | null, black: string | null, result: unknown) => ({
    id: 'r',
    white,
    black,
    move_count: 12,
    updated_at: '2026-11-20T10:00:00.000Z',
    result,
  });
  it('names the winner by member, counts no resignation as a move, and keeps a departed winner’s game a loss', () => {
    expect(familyGameOf('mill', ['white', 'black'], row('a', 'b', { winner: 'black', reason: 'resignation' }))).toEqual({
      game: 'mill',
      id: 'r',
      players: ['a', 'b'],
      winner: 'b',
      drawn: false,
      endedAt: '2026-11-20T10:00:00.000Z',
      moves: 11,
    });
    const gone = familyGameOf('mill', ['white', 'black'], row('a', null, { winner: 'black', reason: 'pieces' }))!;
    expect(topPlayers([gone]).unranked).toEqual([{ member: 'a', games: 1, won: 0, drawn: 0, lost: 1, rate: 0 }]);
    expect(familyGameOf('mill', ['white', 'black'], row('a', 'b', null))).toBeNull();
  });
});
