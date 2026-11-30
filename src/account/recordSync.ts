/**
 * The shared records of `docs/records.md` in the history sync (`historySync.ts`), and the moments
 * every game's records are synced. The rules are `src/results/history.ts`.
 */
import { useEffect, useMemo } from 'react';
import { AppState } from 'react-native';
import { build } from '../config';
import type { Api, KeptRow } from '../net/api';
import { HistorySync, type Ledger } from './historySync';
import { reporter } from '../report/install';
import { loadSync, onKept, saveRecords, saveSync, storedRecords } from '../results/finished';
import { claim, gameOf, idOf, merge, switchTo, toSend, type SyncState } from '../results/history';

export type RecordBackend = Pick<Api, 'me' | 'keepRecord' | 'myKeptRecords'>;

/** Where the phone keeps each game's records and where they stand with the account. */
export interface RecordStore {
  records(game: string): unknown[];
  save(game: string, records: readonly unknown[]): void;
  sync(): SyncState;
  setSync(s: SyncState): void;
}

/** The phone's own storage. */
export const phoneRecords: RecordStore = {
  records: storedRecords,
  save: (game, records) => void saveRecords(game, records),
  sync: loadSync,
  setSync: saveSync,
};

/** The shared records of the games that keep them, as one ledger for the history sync. */
function recordLedger(api: RecordBackend, games: readonly string[], store: RecordStore, appVersion: string): Ledger<KeptRow> {
  const all = () => games.flatMap((g) => store.records(g));
  const note = (id: string, outcome: 'sent' | 'refused') => {
    const s = store.sync();
    store.setSync(outcome === 'sent' ? { ...s, sent: [...s.sent, id] } : { ...s, refused: [...s.refused, id] });
  };
  return {
    claim(account) {
      const { state, leave } = switchTo(all(), store.sync(), account);
      if (leave.size)
        for (const g of games) {
          const records = store.records(g);
          const kept = records.filter((r) => !leave.has(idOf(r)!));
          if (kept.length < records.length) store.save(g, kept);
        }
      store.setSync(claim(all(), state, account));
    },
    unsent: (account) => toSend(all(), store.sync(), account).map((record) => ({ record, mark: (o) => note(idOf(record)!, o) })),
    send: (record) => api.keepRecord(record as object, appVersion),
    readFrom: () => {
      const last = store.sync().cursor;
      return last ? Date.parse(last.uploadedAt) || null : null;
    },
    read: (after, limit) => api.myKeptRecords(after, limit),
    take(rows, account, reached) {
      const records = rows.map((r) => r.record);
      const every = [...new Set([...games, ...records.map(gameOf).filter((g): g is string => !!g)])];
      const { add, state } = merge(
        every.flatMap((g) => store.records(g)),
        records,
        store.sync(),
        account,
      );
      for (const g of every) {
        const mine = add.filter((r) => gameOf(r) === g);
        if (mine.length) store.save(g, [...store.records(g), ...mine]);
      }
      store.setSync({ ...state, cursor: reached });
    },
  };
}

/** The history sync of the shared records, for one account. */
export class RecordSync {
  private readonly run: HistorySync<KeptRow>;

  constructor(
    api: RecordBackend,
    account: string,
    /** The games whose records the phone keeps here, by id. A record of another game is brought down too. */
    games: readonly string[],
    store: RecordStore,
    appVersion: string,
    /** Unexpected failures, for error reports. */
    onError: (e: unknown) => void = () => {},
  ) {
    this.run = new HistorySync(() => api.me(), recordLedger(api, games, store, appVersion), account, onError);
  }

  /** The account signed out or another signed in: nothing more is sent or stored for this one. */
  stop() {
    this.run.stop();
  }

  /** Runs now, or after the run in progress. */
  sync(): Promise<void> {
    return this.run.sync();
  }
}

/** A game as the history sync needs it: by id, with its own records' sync if it keeps its own format. */
export interface SyncedGame {
  id: string;
  history?: (connection: Api, account: string) => { sync(): Promise<void> };
}

/**
 * Keeps the phone's games in the account while it is signed in and in the family: at start, on
 * joining, whenever the app comes back to the screen and after each game kept. Games with their
 * own records are synced through their own `history` at the same moments; the rest share one.
 */
export function useRecordSync(
  connection: Api | null,
  account: string | undefined,
  member: string | undefined,
  games: readonly SyncedGame[],
) {
  const key = games
    .filter((g) => !g.history)
    .map((g) => g.id)
    .join(' ');
  const own = useMemo(() => games.flatMap((g) => (g.history ? [g.history] : [])), [games]);
  const sync = useMemo(
    () =>
      connection && account
        ? new RecordSync(connection, account, key.split(' '), phoneRecords, build.version, (e) =>
            reporter.captureError(e, 'error', 'records'),
          )
        : null,
    [connection, account, key],
  );
  const others = useMemo(() => (connection && account ? own.map((start) => start(connection, account)) : []), [connection, account, own]);
  useEffect(() => {
    if (!sync) return;
    const all = () => {
      void sync.sync();
      for (const o of others) void o.sync();
    };
    all();
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'active') all();
    });
    const kept = onKept(() => void sync.sync());
    return () => {
      app.remove();
      kept();
      sync.stop();
    };
  }, [sync, others]);
  // Joining the family makes the phone's games the account's.
  useEffect(() => {
    if (!member) return;
    void sync?.sync();
    for (const o of others) void o.sync();
  }, [sync, others, member]);
}
