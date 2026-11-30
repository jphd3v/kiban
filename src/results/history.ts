/**
 * Whose finished games the phone keeps, and how they meet the account's records on the server, for
 * every game but Go (Go's are `src/games/go/history.ts`). Pure: `RecordSync`
 * (`src/account/recordSync.ts`) does the talking and the storing.
 *
 * The phone holds one account's games at a time: the holder, the last account signed in. A game
 * played signed out, face to face included, belongs to no one until an account in the family claims
 * it. A game of another account stays on the phone, unlisted, until the server has it, and then
 * leaves. Records are handled as the untyped values storage gives: a record from a newer app is sent
 * and kept as it is.
 */

/** What the phone knows of its games' place in the account, kept apart from the records themselves. */
export interface SyncState {
  /** The last account signed in, whose games the phone lists; null before anyone has. */
  holder: string | null;
  /** The account that claimed each game played signed out, by record id. */
  owners: Readonly<Record<string, string>>;
  /** The holder's records the server has. */
  sent: readonly string[];
  /** Records the server refused for good, so they are not sent again. */
  refused: readonly string[];
  /** How far the phone has read the holder's records on the server. */
  cursor: { uploadedAt: string; id: string } | null;
}

export const NO_SYNC: SyncState = { holder: null, owners: {}, sent: [], refused: [], cursor: null };

type Fields = { id?: unknown; game?: unknown; endedAt?: unknown; seats?: unknown };
const fields = (r: unknown): Fields => (typeof r === 'object' && r !== null ? (r as Fields) : {});

export function idOf(r: unknown): string | null {
  const { id } = fields(r);
  return typeof id === 'string' ? id : null;
}

/** The game a record is of, as the registry names it; null for anything that isn't a record. */
export function gameOf(r: unknown): string | null {
  const { game } = fields(r);
  return typeof game === 'string' && /^[a-z][a-z0-9_]{0,31}$/.test(game) && idOf(r) ? game : null;
}

/** The account the phone's player was signed in to when the game ended, as the record names it. */
function named(r: unknown): string | undefined {
  const { seats } = fields(r);
  if (typeof seats !== 'object' || seats === null) return undefined;
  for (const seat of Object.values(seats as Record<string, unknown>)) {
    if (typeof seat !== 'object' || seat === null) continue;
    const { kind, account } = seat as { kind?: unknown; account?: unknown };
    if (kind === 'you' && typeof account === 'string') return account;
  }
  return undefined;
}

/** The account a record belongs to: the one it names, or the one that claimed it; undefined for none yet. */
export function ownerOf(r: unknown, s: SyncState): string | undefined {
  const id = idOf(r);
  return named(r) ?? (id ? s.owners[id] : undefined);
}

/** Games played signed out become `account`'s. */
export function claim(records: readonly unknown[], s: SyncState, account: string): SyncState {
  const owners = { ...s.owners };
  for (const r of records) {
    const id = idOf(r);
    if (id && !ownerOf(r, s)) owners[id] = account;
  }
  return { ...s, owners };
}

/**
 * The phone once `account` signs in: the previous holder's games the server has leave the phone
 * (`leave`, by id); those still to send stay, unlisted, until that account signs in again.
 */
export function switchTo(records: readonly unknown[], s: SyncState, account: string): { state: SyncState; leave: Set<string> } {
  if (s.holder === account) return { state: s, leave: new Set() };
  const sent = new Set(s.sent);
  const leave = new Set<string>();
  for (const r of records) {
    const id = idOf(r);
    const owner = ownerOf(r, s);
    if (id && owner && owner !== account && sent.has(id)) leave.add(id);
  }
  const owners = Object.fromEntries(Object.entries(s.owners).filter(([id]) => !leave.has(id)));
  return { state: { ...s, holder: account, owners, sent: [], cursor: null }, leave };
}

/** Whether the phone lists a record: the holder's games and unclaimed ones, or all before anyone signed in. */
export function listed(r: unknown, s: SyncState): boolean {
  const owner = ownerOf(r, s);
  return !owner || !s.holder || owner === s.holder;
}

const endOf = (r: unknown) => {
  const { endedAt } = fields(r);
  return typeof endedAt === 'string' ? endedAt : '';
};

/** The records `account` still has to send, oldest first. */
export function toSend(records: readonly unknown[], s: SyncState, account: string): unknown[] {
  const done = new Set([...s.sent, ...s.refused]);
  return records
    .filter((r) => gameOf(r) && !done.has(idOf(r)!) && ownerOf(r, s) === account)
    .sort((a, b) => endOf(a).localeCompare(endOf(b)));
}

/**
 * Records read back from `account`'s on the server: the ones the phone lacks (`add`), and every one
 * marked as sent. A record of the server's is the one the phone sent, so one the phone has stays as it is.
 */
export function merge(
  records: readonly unknown[],
  rows: readonly unknown[],
  s: SyncState,
  account: string,
): { add: unknown[]; state: SyncState } {
  const have = new Set(records.map(idOf));
  const sent = new Set(s.sent);
  const owners = { ...s.owners };
  const add: unknown[] = [];
  for (const r of rows) {
    const id = idOf(r);
    if (!id || !gameOf(r)) continue;
    if (!have.has(id)) {
      add.push(r);
      have.add(id);
    }
    sent.add(id);
    if (!ownerOf(r, s)) owners[id] = account;
  }
  return { add, state: { ...s, sent: [...sent], owners } };
}
