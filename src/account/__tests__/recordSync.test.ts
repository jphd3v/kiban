import { ApiError, type KeptCursor, type KeptRow, type Player } from '../../net/api';
import { NO_SYNC, type SyncState } from '../../results/history';
import { RecordSync, type RecordBackend, type RecordStore } from '../recordSync';

const A = 'aaaaaaaa-0000-4000-8000-000000000000';
const B = 'bbbbbbbb-0000-4000-8000-000000000000';
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

/** A game of `game` against the bot by `account` (none: played signed out), ended `minutes` into the day. */
function record(account: string | undefined, minutes: number, game = 'reversi') {
  return {
    format: 1,
    id: uuid(),
    game,
    endedAt: new Date(Date.UTC(2026, 10, 23, 0, minutes)).toISOString(),
    seats: { black: { kind: 'you', ...(account && { player: account, account }) }, white: { kind: 'bot', seed: 1 } },
    you: 'black',
    result: null,
  };
}
type Rec = ReturnType<typeof record>;

/** The account's records on the server, and its answers. */
class Server implements RecordBackend {
  member = true;
  offline = false;
  refuse = new Set<string>();
  rows: KeptRow[] = [];
  asked: (KeptCursor | null)[] = [];
  private clock = Date.UTC(2026, 10, 23, 12);

  private reach() {
    if (this.offline) throw new ApiError('network', 'Network request failed');
  }
  async me(): Promise<Player | null> {
    this.reach();
    return this.member ? { id: A, name: 'Ann', avatar: null } : null;
  }
  async keepRecord(r: object) {
    this.reach();
    const { id } = r as Rec;
    if (this.refuse.has(id)) throw new ApiError('bad_game', 'bad_game');
    if (!this.rows.some((x) => x.id === id)) this.add(r as Rec);
  }
  async myKeptRecords(after: KeptCursor | null, limit = 100) {
    this.reach();
    this.asked.push(after);
    return this.rows
      .filter((r) => !after || r.uploaded_at > after.uploadedAt || (r.uploaded_at === after.uploadedAt && r.id > after.id))
      .slice(0, limit)
      .map((r) => structuredClone(r));
  }
  /** A record arrives, from this phone or another of the account's. */
  add(r: Rec) {
    this.clock += 1000;
    this.rows.push({ id: r.id, record: structuredClone(r), uploaded_at: new Date(this.clock).toISOString() });
  }
}

class Store implements RecordStore {
  games = new Map<string, unknown[]>();
  state: SyncState = NO_SYNC;
  records(game: string) {
    return structuredClone(this.games.get(game) ?? []);
  }
  save(game: string, records: readonly unknown[]) {
    this.games.set(game, structuredClone([...records]));
  }
  sync() {
    return this.state;
  }
  setSync(s: SyncState) {
    this.state = structuredClone(s);
  }
  ids(game = 'reversi') {
    return (this.games.get(game) ?? []).map((r) => (r as Rec).id);
  }
}

let server: Server;
let store: Store;
let errors: unknown[];
const sync = (account = A) => new RecordSync(server, account, ['reversi', 'mill'], store, '1.2.3', (e) => errors.push(e));

beforeEach(() => {
  server = new Server();
  store = new Store();
  errors = [];
});

describe('RecordSync', () => {
  it('sends the account’s games and the ones played signed out, oldest first, once', async () => {
    const late = record(A, 30);
    const early = record(undefined, 10);
    const mill = record(A, 20, 'mill');
    store.save('reversi', [late, early]);
    store.save('mill', [mill]);
    await sync().sync();
    expect(server.rows.map((r) => r.id)).toEqual([early.id, mill.id, late.id]);
    expect(store.state.holder).toBe(A);
    await sync().sync();
    expect(server.rows).toHaveLength(3);
    expect(errors).toEqual([]);
  });

  it('brings down the account’s games from its other phones, a page at a time, from where it stopped', async () => {
    const others = Array.from({ length: 150 }, (_, i) => record(A, i, i % 2 ? 'mill' : 'reversi'));
    for (const r of others) server.add(r);
    await sync().sync();
    expect(store.ids('reversi')).toHaveLength(75);
    expect(store.ids('mill')).toHaveLength(75);
    expect(server.asked).toHaveLength(2);
    const extra = record(A, 200);
    server.add(extra);
    await sync().sync();
    expect(store.ids()).toContain(extra.id);
    // Read again from a little before the last record read, not from the start.
    expect(server.asked[2]).not.toBeNull();
  });

  it('does nothing outside the family, and keeps the games for when the account joins', async () => {
    server.member = false;
    store.save('reversi', [record(undefined, 1)]);
    await sync().sync();
    expect(server.rows).toEqual([]);
    expect(store.state).toEqual(NO_SYNC);
  });

  it('marks a refused game so it is not sent again, and reports it', async () => {
    const bad = record(A, 1);
    const good = record(A, 2);
    store.save('reversi', [bad, good]);
    server.refuse.add(bad.id);
    await sync().sync();
    expect(server.rows.map((r) => r.id)).toEqual([good.id]);
    expect(store.state.refused).toEqual([bad.id]);
    expect(errors).toHaveLength(1);
    await sync().sync();
    expect(errors).toHaveLength(1);
  });

  it('tries again next time when offline, and reports nothing', async () => {
    store.save('reversi', [record(A, 1)]);
    server.offline = true;
    await sync().sync();
    expect(errors).toEqual([]);
    server.offline = false;
    await sync().sync();
    expect(server.rows).toHaveLength(1);
  });

  it('lets the previous account’s sent games leave when another signs in, and keeps its unsent ones', async () => {
    const sentByB = record(B, 1);
    const unsentByB = record(B, 2);
    store.save('reversi', [sentByB, unsentByB]);
    store.setSync({ ...NO_SYNC, holder: B, sent: [sentByB.id] });
    await sync(A).sync();
    expect(store.ids()).toEqual([unsentByB.id]);
    expect(server.rows).toEqual([]);
    expect(store.state.holder).toBe(A);
  });

  it('stores and asks nothing once stopped', async () => {
    store.save('reversi', [record(A, 1)]);
    const s = sync();
    s.stop();
    await s.sync();
    expect(server.rows).toEqual([]);
    expect(store.state).toEqual(NO_SYNC);
  });

  it('runs once at a time, and once more when asked during a run', async () => {
    store.save('reversi', [record(A, 1)]);
    const s = sync();
    const first = s.sync();
    store.save('reversi', [...store.records('reversi'), record(A, 2)]);
    const second = s.sync();
    await Promise.all([first, second]);
    expect(server.rows).toHaveLength(2);
  });
});
