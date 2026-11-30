/**
 * Go's finished games in the history sync (`src/account/historySync.ts`): Go keeps its own record
 * format, from which the server works out ratings, and tells Go's screen the player's rating after
 * each run.
 */
import { instant } from '../../go/finished';
import type { Level } from '../../go/rating';
import type { Api } from '../../net/api';
import { HistorySync as Sync, type Ledger } from '../../account/historySync';
import { build } from '../../config';
import { reporter } from '../../report/install';
import { goApi } from './online/goApi';
import type { GoPlayer } from './online/api';
import { GoApi } from './online/api';
import {
  HistoryCursor,
  KeptGame,
  loadFinished,
  loadHistoryCursor,
  loadHistoryHolder,
  saveFinished,
  saveHistoryCursor,
  saveHistoryHolder,
} from './prefs';
import { claim, merge, switchTo, toSend } from './history';

export type HistoryBackend = Pick<GoApi, 'me' | 'recordFinishedGame' | 'myRecords' | 'setMyLevel'>;

/** Where the phone keeps its games and how far it has read the server's. */
export interface HistoryStore {
  load(): KeptGame[];
  save(kept: readonly KeptGame[]): void;
  holder(): string | null;
  setHolder(account: string): void;
  cursor(account: string): HistoryCursor | null;
  setCursor(account: string, c: HistoryCursor | null): void;
}

/** The phone's own storage. */
export const phoneHistory: HistoryStore = {
  load: () => loadFinished(),
  save: saveFinished,
  holder: loadHistoryHolder,
  setHolder: saveHistoryHolder,
  cursor: loadHistoryCursor,
  setCursor: saveHistoryCursor,
};

export interface HistoryState {
  kept: readonly KeptGame[];
  /** The account's player as the server had it after the last run: null outside the family, undefined before. */
  me: GoPlayer | null | undefined;
  /** The last run finished: `me` counts exactly the games in `kept` that are marked sent. */
  synced: boolean;
}

/** Go's own records as a ledger for the history sync; `changed` hears each change to the phone's games. */
function goLedger(
  api: HistoryBackend,
  store: HistoryStore,
  appVersion: string,
  changed: (kept: KeptGame[]) => void,
): Ledger<Awaited<ReturnType<HistoryBackend['myRecords']>>[number]> {
  /** Reads the phone's games, changes them and stores them in one step, so a game kept meanwhile is not lost. */
  const update = (change: (kept: KeptGame[]) => KeptGame[]) => {
    const next = change(store.load());
    store.save(next);
    changed(next);
  };
  return {
    claim(account) {
      const before = store.holder();
      if (before !== account) {
        update((kept) => switchTo(kept, account, before));
        store.setCursor(account, null);
        store.setHolder(account);
      }
      update((kept) => claim(kept, account));
    },
    unsent: (account) =>
      toSend(store.load(), account).map((g) => {
        // Marked only while the phone still has the record as sent: a recount meanwhile goes up next.
        const sent = JSON.stringify(g);
        return {
          record: g,
          mark: (outcome) =>
            update((kept) =>
              kept.map((k) =>
                k.game.id === g.id && JSON.stringify(k.game) === sent
                  ? { ...k, ...(outcome === 'sent' ? { uploaded: true } : { refused: true }) }
                  : k,
              ),
            ),
        };
      }),
    send: (record) => api.recordFinishedGame(record as Parameters<HistoryBackend['recordFinishedGame']>[0], appVersion),
    readFrom: (account) => {
      const last = store.cursor(account);
      return last && instant(last.uploadedAt);
    },
    read: (after, limit) => api.myRecords(after, limit),
    take(rows, account, reached) {
      update((kept) =>
        merge(
          kept,
          rows.map((r) => r.record),
        ),
      );
      store.setCursor(account, reached);
    },
  };
}

/** The history sync of the phone's Go games for one account, with what it found for Go's screen to follow. */
export class HistorySync {
  private fields: HistoryState;
  private listeners = new Set<(s: HistoryState) => void>();
  private readonly run: Sync<Awaited<ReturnType<HistoryBackend['myRecords']>>[number]>;

  constructor(
    private readonly api: HistoryBackend,
    account: string,
    private readonly store: HistoryStore,
    appVersion: string,
    /** Unexpected failures, for error reports. */
    onError: (e: unknown) => void = () => {},
  ) {
    this.fields = { kept: store.load(), me: undefined, synced: false };
    const ledger = goLedger(api, store, appVersion, (kept) => this.set({ kept, synced: false }));
    ledger.outside = () => this.set({ kept: store.load(), me: null, synced: true });
    ledger.done = async () => {
      const after = await api.me();
      this.set({ kept: store.load(), me: after, synced: true });
    };
    this.run = new Sync(() => api.me(), ledger, account, onError);
  }

  state(): HistoryState {
    return this.fields;
  }

  subscribe(listener: (s: HistoryState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The account signed out or another signed in: nothing this one asked for is stored or shown. */
  stop() {
    this.run.stop();
    this.listeners.clear();
  }

  /** Runs now, or after the run in progress. */
  sync(): Promise<void> {
    return this.run.sync();
  }

  /**
   * The player chose a level on this phone at `since`; the server's rating starts again from it.
   * Resolves false when the server could not be told, to tell it on a later run.
   */
  async reportLevel(level: Level, since: string): Promise<boolean> {
    try {
      await this.api.setMyLevel(level, since);
    } catch (e) {
      this.run.unexpected(e);
      return false;
    }
    await this.sync();
    return true;
  }

  private set(next: Partial<HistoryState>) {
    if (this.run?.isStopped) return;
    this.fields = { ...this.fields, ...next };
    for (const l of this.listeners) l(this.fields);
  }
}

let shared: { connection: Api; account: string; sync: HistorySync } | null = null;

/**
 * The one history sync of the phone's Go games for an account, which the shell runs with Go closed (at
 * start, on return to the app, on joining the family) and Go's screen follows; a new account stops the last one's.
 */
export function goHistory(connection: Api, account: string): HistorySync {
  if (shared?.connection === connection && shared.account === account) return shared.sync;
  shared?.sync.stop();
  const sync = new HistorySync(goApi(connection), account, phoneHistory, build.version, (e) =>
    reporter.captureError(e, 'error', 'history'),
  );
  shared = { connection, account, sync };
  return sync;
}
