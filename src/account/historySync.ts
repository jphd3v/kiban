/**
 * The history sync: keeps the phone's finished games and the account's records on the server the
 * same, for one account in the family. Claims the games played signed out, sends the ones the
 * server lacks, and reads back those from the account's other phones. One run at a time; a run
 * asked for during another follows it. Never throws: a phone offline tries again on the next run,
 * and play never waits on it.
 *
 * What a record looks like and where the phone keeps it is the `Ledger`'s: the shared records of
 * `docs/records.md` (`recordSync.ts`) and Go's own (`src/games/go/historySync.ts`).
 */
import { ApiError, isExpected, type KeptCursor } from '../net/api';

/** A page of the account's records as the server lists them, oldest upload first. */
export interface LedgerRow {
  id: string;
  uploaded_at: string;
}

/** One kind of finished-game record: how the phone keeps it and how the server takes it. */
export interface Ledger<Row extends LedgerRow = LedgerRow> {
  /** The account is not in the family: nothing is sent or read. */
  outside?(): void;
  /** The phone's games pass to `account`: another account's set aside, those played signed out claimed. */
  claim(account: string): void;
  /** The records the server lacks, each with how to note that it was kept or refused for good. */
  unsent(account: string): { record: unknown; mark(outcome: 'sent' | 'refused'): void }[];
  send(record: unknown): Promise<void>;
  /** When the last record read was uploaded, in ms, or null to read from the start. */
  readFrom(account: string): number | null;
  read(after: KeptCursor | null, limit: number): Promise<Row[]>;
  /** Stores a page read and how far it reached. */
  take(rows: Row[], account: string, reached: KeptCursor): void;
  /** The run finished. */
  done?(): Promise<void>;
}

const PAGE = 100;
const NO_ID = '00000000-0000-0000-0000-000000000000';
/** Read again from this far before the last record read, for a record a slow write kept just before it. */
const OVERLAP_MS = 60_000;

/** The server refused the record for good: sending it again would be refused again. */
const refusedForGood = (e: unknown) => e instanceof ApiError && (e.code === 'bad_game' || e.code === 'not_your_game');

export class HistorySync<Row extends LedgerRow = LedgerRow> {
  private running: Promise<void> | null = null;
  private again = false;
  private stopped = false;

  constructor(
    private readonly me: () => Promise<unknown>,
    private readonly ledger: Ledger<Row>,
    private readonly account: string,
    /** Unexpected failures, for error reports. */
    private readonly onError: (e: unknown) => void = () => {},
  ) {}

  /** The account signed out or another signed in: nothing more is sent or stored for this one. */
  stop() {
    this.stopped = true;
  }

  get isStopped() {
    return this.stopped;
  }

  /** Runs now, or after the run in progress. */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    const run = async () => {
      do {
        this.again = false;
        await this.once();
      } while (this.again && !this.stopped);
      this.running = null;
    };
    this.running = run();
    return this.running;
  }

  /** Reports a failure unless it is one a phone offline or signed out expects. */
  unexpected(e: unknown) {
    if (!isExpected(e)) this.onError(e);
  }

  private async once() {
    const { account, ledger } = this;
    try {
      const me = await this.me();
      if (this.stopped) return;
      if (!me) {
        ledger.outside?.();
        return;
      }
      ledger.claim(account);
      for (const { record, mark } of ledger.unsent(account)) {
        try {
          await ledger.send(record);
          if (this.stopped) return;
          mark('sent');
        } catch (e) {
          if (!refusedForGood(e)) throw e;
          this.onError(e);
          if (this.stopped) return;
          mark('refused');
        }
      }
      await this.download(account);
      if (this.stopped) return;
      await ledger.done?.();
    } catch (e) {
      this.unexpected(e);
    }
  }

  private async download(account: string) {
    const from = this.ledger.readFrom(account);
    let after: KeptCursor | null = from ? { uploadedAt: new Date(Math.floor(from - OVERLAP_MS)).toISOString(), id: NO_ID } : null;
    for (;;) {
      const rows = await this.ledger.read(after, PAGE);
      if (this.stopped) return;
      const end = rows[rows.length - 1];
      if (end) after = { uploadedAt: end.uploaded_at, id: end.id };
      if (rows.length) this.ledger.take(rows, account, after!);
      if (rows.length < PAGE) return;
    }
  }
}
