/**
 * The games of every game but Go that ended on the phone, finished or left unfinished, as the phone keeps
 * them (Go's records are `src/go/finished.ts`). A record holds facts only: the whole game and what was
 * known around it. Every statistic is worked out from them when shown (`stats.ts`), so a new statistic
 * needs no new data. `docs/records.md` describes the fields.
 *
 * The format is a promise: every later app version reads what an earlier one wrote. Fields keep their
 * meaning; a new field is optional and readers ignore what they don't know; a record with a newer
 * `format` stays stored as it is and is left out of the list and the counts. Times are UTC as
 * `toISOString` writes them. Mode names and `you` mean what they mean in Go's records. The sample
 * records in `src/__tests__/records/` must keep reading and replaying to their result.
 *
 * Online games aren't kept here: the family's server keeps them, with both players, every move and its time.
 */
import 'expo-sqlite/localStorage/install';
import { build } from '../config';
import type { OwnLearned } from '../learn/own';
import { randomId } from '../ui/prefs';
import { listed, NO_SYNC, type SyncState } from './history';

export const FINISHED_FORMAT = 1;

export type Mode = 'bot' | 'face_to_face';

/** Who the phone's player is when a game ends; each part only when known. */
export interface Player {
  name?: string;
  avatar?: string;
  /** Their id in the family, once they joined one. */
  player?: string;
  /** Their account, when the phone was signed in. */
  account?: string;
}

/** Who sat at one colour. */
export type Seat =
  | ({ kind: 'you' } & Player)
  /** The bot, with the seed that picks among its equal turns, its level once a game has levels, and `model: 'own'` when it played like the player, with `steady: true` when it played the move the player would most likely make, not a draw among good ones. With `model`, `paced` says whether it answered at the player's own pace and `learned` what it had learned from. */
  | { kind: 'bot'; seed: number; level?: string; model?: 'own'; steady?: true; paced?: boolean; learned?: OwnLearned }
  /** Someone at the phone face to face. No name is asked for, so none is kept. */
  | { kind: 'person' };

export interface GameResult {
  /** A colour; null for a draw. */
  winner: string | null;
  reason: string;
  /** Anything else the game's result says, such as the final count. */
  [more: string]: unknown;
}

/** A move or moves taken back: the game kept `from` moves, and these were the ones taken off. */
export interface Takeback {
  from: number;
  moves: readonly unknown[];
  /** `moveTimes` of the moves taken off, when known. */
  times?: readonly number[];
  /** Milliseconds from the first move to the takeback, when known. */
  at?: number;
}

export interface FinishedGame {
  format: number;
  id: string;
  /** The game's id in the registry. */
  game: string;
  /** The game's `RULES_VERSION`, which `moves` replay under. */
  rules: number;
  mode: Mode;
  /** When the first move was made; null for a game begun before start times were kept. */
  startedAt: string | null;
  /** When the game ended, or was left for a new one. */
  endedAt: string;
  /** The phone's offset from UTC in minutes when the game started (or ended, without a start), east positive. */
  utcOffset: number;
  /** The app the game ended in; `variant` tells test builds from the released one, and `commit` names the code. */
  app: { build: string; variant: string; version: string; versionCode: number; commit?: string };
  /** This installation of the app, a random id made once, so games from different phones stay apart. */
  install: string;
  /** Who sat at each colour, by the game's colour names. */
  seats: Record<string, Seat>;
  /** The phone's player's colour; null face to face, where both are people at the phone. */
  you: string | null;
  moves: readonly unknown[];
  /** Milliseconds from the first move to each move, one per move; absent when not known for every move. */
  moveTimes?: readonly number[];
  /** A move was taken back during the game, so `moves` holds only those kept. */
  tookBack?: true;
  /** Every takeback in the order made, with the moves it took off; `moves` holds only those kept. */
  takebacks?: readonly Takeback[];
  /** The position after the last move, in the game's own notation. */
  final: string;
  /** How it ended; null when the game was left unfinished for a new one. */
  result: GameResult | null;
}

/** A game on the phone as every game but Go saves it. */
export interface LocalGame {
  opponent: 'bot' | 'human';
  you: string;
  seed: number;
  moves: readonly unknown[];
  /** Given when the game starts; absent in a game saved by an older version. */
  id?: string;
  /** When the first move was made; absent until then, and in a game begun by an older version. */
  startedAt?: string;
  /** As `FinishedGame.moveTimes`, while known for every move. */
  moveTimes?: readonly number[];
  /** As `FinishedGame.tookBack`. */
  tookBack?: true;
  /** As `FinishedGame.takebacks`. */
  takebacks?: readonly Takeback[];
  /** The bot's level, where the game's bot has levels. */
  level?: number;
  /** The bot was the player's own, learned from their games. */
  model?: 'own';
  /** The player's own bot played the move they would most likely play. */
  steady?: true;
  /** The player's own bot answered after about as long as the player takes. */
  paced?: boolean;
  /** What the player's own bot had learned from when the game began. */
  learned?: OwnLearned;
}

/** The saved game after a move: the start marked at the first move, and each new move's time. */
export function played<S extends LocalGame>(saved: S, moves: S['moves'], now = new Date().toISOString()): S {
  if (saved.moves.length === 0 && moves.length > 0 && !saved.startedAt) {
    return { ...saved, moves, startedAt: now, moveTimes: moves.map(() => 0) };
  }
  const timed = !!saved.startedAt && saved.moveTimes?.length === saved.moves.length;
  if (moves.length < saved.moves.length) {
    const taken: Takeback = {
      from: moves.length,
      moves: saved.moves.slice(moves.length),
      ...(timed ? { times: saved.moveTimes!.slice(moves.length), at: Math.max(0, Date.parse(now) - Date.parse(saved.startedAt!)) } : {}),
    };
    const rest = { ...saved, moves, takebacks: [...(saved.takebacks ?? []), taken] };
    if (timed) return { ...rest, moveTimes: saved.moveTimes!.slice(0, moves.length) };
    delete rest.moveTimes;
    return rest;
  }
  if (!timed) {
    const rest = { ...saved, moves };
    delete rest.moveTimes;
    return rest;
  }
  const at = Math.max(0, Date.parse(now) - Date.parse(saved.startedAt!));
  return { ...saved, moves, moveTimes: [...saved.moveTimes!, ...moves.slice(saved.moves.length).map(() => at)] };
}

/**
 * How many moves stay when the player takes back: against the bot (`you`, their colour) those before
 * their own last move, the bot's answer going with it; face to face (`you` null) all but the last.
 * `toPlayAfter(n)` is the colour to move after the first `n` moves. Null when there is nothing to take back.
 */
export function takeBackTo(moves: readonly unknown[], toPlayAfter: (n: number) => string, you: string | null): number | null {
  if (moves.length === 0) return null;
  if (you === null) return moves.length - 1;
  for (let n = moves.length - 1; n >= 0; n--) if (toPlayAfter(n) === you) return n;
  return null;
}

const INSTALL_KEY = 'app.install';

/** This installation's id, made at its first use. */
export function installId(): string {
  try {
    const kept = localStorage.getItem(INSTALL_KEY);
    if (kept) return kept;
    const id = randomId();
    localStorage.setItem(INSTALL_KEY, id);
    return id;
  } catch {
    return 'unknown';
  }
}

export function finishedRecord(p: {
  game: string;
  rules: number;
  /** The game's two colours. */
  colors: readonly [string, string];
  saved: LocalGame;
  /** Null for a game left unfinished. */
  result: GameResult | null;
  final: string;
  you: Player;
  endedAt?: string;
}): FinishedGame {
  const vsBot = p.saved.opponent === 'bot';
  const seatOf = (color: string): Seat =>
    !vsBot
      ? { kind: 'person' }
      : color === p.saved.you
        ? { kind: 'you', ...known(p.you) }
        : {
            kind: 'bot',
            seed: p.saved.seed,
            ...(p.saved.level !== undefined && !p.saved.model ? { level: String(p.saved.level) } : {}),
            ...(p.saved.model ? { model: p.saved.model } : {}),
            ...(p.saved.model && p.saved.steady ? { steady: true as const } : {}),
            ...(p.saved.model && p.saved.paced !== undefined ? { paced: p.saved.paced } : {}),
            ...(p.saved.model && p.saved.learned ? { learned: { ...p.saved.learned } } : {}),
          };
  const endedAt = p.endedAt ?? new Date().toISOString();
  const startedAt = p.saved.startedAt ?? null;
  const timed = !!p.saved.moveTimes && p.saved.moveTimes.length === p.saved.moves.length;
  return {
    format: FINISHED_FORMAT,
    id: p.saved.id ?? randomId(),
    game: p.game,
    rules: p.rules,
    mode: vsBot ? 'bot' : 'face_to_face',
    startedAt,
    endedAt,
    utcOffset: -new Date(startedAt ?? endedAt).getTimezoneOffset(),
    app: {
      build: build.build,
      variant: build.variant,
      version: build.version,
      versionCode: build.versionCode,
      ...(build.commit ? { commit: build.commit } : {}),
    },
    install: installId(),
    seats: Object.fromEntries(p.colors.map((c) => [c, seatOf(c)])),
    you: vsBot ? p.saved.you : null,
    moves: p.saved.moves,
    ...(timed ? { moveTimes: p.saved.moveTimes } : {}),
    ...(p.saved.tookBack ? { tookBack: true as const } : {}),
    ...(p.saved.takebacks?.length ? { takebacks: p.saved.takebacks } : {}),
    final: p.final,
    result: p.result && { ...p.result },
  };
}

const known = (p: Player): Player => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined));

const keyOf = (game: string) => `${game}.finished`;

/** Every record of the game on the phone as stored, any account's and any format's. */
export function storedRecords(game: string): unknown[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(keyOf(game)) ?? '[]');
    return Array.isArray(all) ? all : [];
  } catch {
    return [];
  }
}
const stored = storedRecords;

/** Replaces the game's stored records; false when the store could not take them. */
export function saveRecords(game: string, records: readonly unknown[]): boolean {
  try {
    localStorage.setItem(keyOf(game), JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

const SYNC_KEY = 'app.recordSync';

/** Where the phone's records stand with the account (`history.ts`). */
export function loadSync(): SyncState {
  try {
    const v = JSON.parse(localStorage.getItem(SYNC_KEY) ?? 'null') as Partial<SyncState> | null;
    if (!v || typeof v !== 'object') return NO_SYNC;
    return {
      holder: typeof v.holder === 'string' ? v.holder : null,
      owners: v.owners && typeof v.owners === 'object' ? v.owners : {},
      sent: Array.isArray(v.sent) ? v.sent : [],
      refused: Array.isArray(v.refused) ? v.refused : [],
      cursor: v.cursor && typeof v.cursor.uploadedAt === 'string' && typeof v.cursor.id === 'string' ? v.cursor : null,
    };
  } catch {
    return NO_SYNC;
  }
}

export function saveSync(s: SyncState) {
  try {
    localStorage.setItem(SYNC_KEY, JSON.stringify(s));
  } catch {
    // Not kept: the next run claims, sends and reads again, which changes nothing on the server.
  }
}

const keptListeners = new Set<() => void>();

/** Calls back after each game kept, so its record can go to the account. */
export function onKept(listener: () => void): () => void {
  keptListeners.add(listener);
  return () => keptListeners.delete(listener);
}

function readable(x: unknown): x is FinishedGame {
  if (typeof x !== 'object' || x === null) return false;
  const r = x as Partial<FinishedGame>;
  return typeof r.format === 'number' && r.format <= FINISHED_FORMAT && typeof r.id === 'string' && typeof r.result === 'object';
}

/**
 * The game's ended games on this phone that this version reads, oldest first: the games of the
 * account last signed in, and those played signed out.
 */
export function loadFinished(game: string): FinishedGame[] {
  const sync = loadSync();
  return stored(game).filter((r): r is FinishedGame => readable(r) && listed(r, sync));
}

/** Keeps an ended game, once: a game whose end is seen again keeps its first record. */
export function keepFinished(record: FinishedGame) {
  const all = stored(record.game);
  if (all.some((x) => typeof x === 'object' && x !== null && (x as { id?: unknown }).id === record.id)) return;
  // A full or unavailable store loses this record, not the game being played.
  if (saveRecords(record.game, [...all, record])) for (const l of keptListeners) l();
}

/**
 * A kept game of `game` as its screen holds a game on this phone, for review: who played and the
 * moves. Face to face, `you` is the colour that moves first, as in a game the phone plays.
 */
export function keptGame(game: string, id: string): LocalGame | null {
  const r = loadFinished(game).find((x) => x.id === id);
  if (!r || !Array.isArray(r.moves)) return null;
  const bot = Object.values(r.seats).find((s) => s.kind === 'bot');
  const own = bot?.kind === 'bot' && bot.model === 'own';
  return {
    opponent: r.mode === 'bot' ? 'bot' : 'human',
    you: r.you ?? Object.keys(r.seats)[0] ?? '',
    seed: 0,
    moves: r.moves,
    id: r.id,
    ...(own ? { model: 'own' as const } : {}),
    ...(own && bot.steady ? { steady: true as const } : {}),
  };
}

/** How a game went for the phone's player; `left` when they left it unfinished for a new one. */
export type Outcome = 'won' | 'lost' | 'drawn' | 'left';

/** How the game went for the phone's player, or null when it wasn't theirs alone (face to face). */
export function outcomeOf(r: FinishedGame): Outcome | null {
  if (r.you === null) return null;
  if (r.result === null) return 'left';
  return r.result.winner === null ? 'drawn' : r.result.winner === r.you ? 'won' : 'lost';
}
