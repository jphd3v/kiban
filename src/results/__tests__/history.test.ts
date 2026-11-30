import { claim, listed, merge, NO_SYNC, ownerOf, switchTo, toSend, type SyncState } from '../history';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';

/** A record as `finished.ts` writes it, against the bot, by `account` (none when played signed out). */
const game = (id: string, endedAt: string, account?: string) => ({
  format: 1,
  id,
  game: 'reversi',
  endedAt,
  seats: { black: { kind: 'you', name: 'Ann', ...(account && { player: account, account }) }, white: { kind: 'bot', seed: 1 } },
  you: 'black',
  result: null,
});
const faceToFace = (id: string, endedAt: string) => ({
  format: 1,
  id,
  game: 'mill',
  endedAt,
  seats: { white: { kind: 'person' }, black: { kind: 'person' } },
  you: null,
  result: null,
});
const state = (s: Partial<SyncState> = {}): SyncState => ({ ...NO_SYNC, ...s });

describe('Kept records: whose they are', () => {
  it('belongs to the account it names, or to the one that claimed it', () => {
    expect(ownerOf(game('g1', '2026-11-01T10:00:00.000Z', A), NO_SYNC)).toBe(A);
    expect(ownerOf(game('g2', '2026-11-01T10:00:00.000Z'), NO_SYNC)).toBeUndefined();
    expect(ownerOf(faceToFace('g3', '2026-11-01T10:00:00.000Z'), state({ owners: { g3: B } }))).toBe(B);
    expect(ownerOf('not a record', NO_SYNC)).toBeUndefined();
  });

  it('claims games played signed out, face to face included, and leaves the others as they are', () => {
    const records = [
      game('g1', '2026-11-01T10:00:00.000Z', B),
      game('g2', '2026-11-01T11:00:00.000Z'),
      faceToFace('g3', '2026-11-01T12:00:00.000Z'),
    ];
    const s = claim(records, state({ owners: { g9: B } }), A);
    expect(s.owners).toEqual({ g9: B, g2: A, g3: A });
    expect(records.map((r) => ownerOf(r, s))).toEqual([B, A, A]);
  });

  it('lists the holder’s games and unclaimed ones, and everything before anyone signed in', () => {
    const mine = game('g1', '2026-11-01T10:00:00.000Z', A);
    const theirs = game('g2', '2026-11-01T10:00:00.000Z', B);
    const nobody = game('g3', '2026-11-01T10:00:00.000Z');
    expect([mine, theirs, nobody].filter((r) => listed(r, state({ holder: A })))).toEqual([mine, nobody]);
    expect([mine, theirs, nobody].filter((r) => listed(r, NO_SYNC))).toEqual([mine, theirs, nobody]);
  });
});

describe('Kept records: another account signs in', () => {
  it('lets the previous account’s sent games leave and keeps its unsent ones, unlisted', () => {
    const records = [
      game('g1', '2026-11-01T10:00:00.000Z', A),
      game('g2', '2026-11-01T11:00:00.000Z', A),
      game('g3', '2026-11-01T12:00:00.000Z'),
    ];
    const before = state({ holder: A, sent: ['g1'], cursor: { uploadedAt: '2026-11-02T00:00:00.000Z', id: 'g1' } });
    const { state: after, leave } = switchTo(records, before, B);
    expect([...leave]).toEqual(['g1']);
    expect(after.holder).toBe(B);
    expect(after.cursor).toBeNull();
    expect(after.sent).toEqual([]);
    expect(listed(records[1], after)).toBe(false);
    expect(listed(records[2], after)).toBe(true);
  });

  it('changes nothing when the same account signs in again', () => {
    const before = state({ holder: A, sent: ['g1'] });
    expect(switchTo([game('g1', '2026-11-01T10:00:00.000Z', A)], before, A)).toEqual({ state: before, leave: new Set() });
  });
});

describe('Kept records: sending', () => {
  it('sends the account’s unsent games, oldest first, and not the refused ones', () => {
    const records = [
      game('late', '2026-11-03T10:00:00.000Z', A),
      game('early', '2026-11-01T10:00:00.000Z', A),
      game('sent', '2026-11-02T10:00:00.000Z', A),
      game('refused', '2026-11-02T11:00:00.000Z', A),
      game('theirs', '2026-11-02T12:00:00.000Z', B),
      'not a record',
    ];
    const s = state({ holder: A, sent: ['sent'], refused: ['refused'] });
    expect(toSend(records, s, A).map((r) => (r as { id: string }).id)).toEqual(['early', 'late']);
  });
});

describe('Kept records: reading the account’s records back', () => {
  it('adds the games the phone lacks and marks every one read as sent', () => {
    const here = game('g1', '2026-11-01T10:00:00.000Z', A);
    const fromOtherPhone = faceToFace('g2', '2026-11-02T10:00:00.000Z');
    const { add, state: s } = merge([here], [here, fromOtherPhone, 'junk', { id: 'g4' }], state({ holder: A }), A);
    expect(add).toEqual([fromOtherPhone]);
    expect(s.sent).toEqual(['g1', 'g2']);
    expect(ownerOf(fromOtherPhone, s)).toBe(A);
  });

  it('marks nothing twice', () => {
    const r = game('g1', '2026-11-01T10:00:00.000Z', A);
    expect(merge([r], [r], state({ holder: A, sent: ['g1'] }), A).state.sent).toEqual(['g1']);
  });
});
