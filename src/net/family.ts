/**
 * The family: who this phone is, who else is in it and who has the app open. Background refreshes and the
 * player's taps never get in each other's way:
 * - refreshes never mark the family busy and never clear the message about a failed action;
 * - a tap during a refresh still happens; one action at a time, the next tap waits for it;
 * - a refresh that started before an action cannot overwrite what the action showed.
 * A game adds what it keeps in the family's view through `join`, so one refresh loads it together with the family.
 */
import type { FamilyProblem } from '../ui/familyText';
import { Api, ApiError, Player } from './api';

export type { FamilyProblem };

export type FamilyBackend = Pick<
  Api,
  'me' | 'players' | 'seenPlayers' | 'takenAvatars' | 'register' | 'rename' | 'setMyAvatar' | 'bePresent'
>;

export interface FamilyState {
  /** Undefined until first loaded; null while this phone has not joined the family. */
  me: Player | null | undefined;
  takenAvatars: readonly string[];
  /** An action is in flight. */
  busy: boolean;
  problem: FamilyProblem | null;
  /** Whether the last refresh reached the server. */
  online: boolean;
  /** The server answered that online play is not set up on it. */
  unavailable: boolean;
  nameOf(playerId: string | null): string | undefined;
  /** A family member's avatar as they picked it, or null. */
  avatarOf(playerId: string | null): string | null;
  /** Everything the family knows about a member, or undefined while they are not loaded. */
  playerOf(playerId: string | null): Player | undefined;
  /** The other family members, the most recently seen first; a member not seen yet comes last. */
  people: readonly Player[];
  /** Whether the member had Play online open a moment ago. */
  isOnline(playerId: string): boolean;
  /** The time by the server's clock, as far as this phone knows it. */
  now(): number;
}

/** What a game loads with each refresh: the family members it names, and how it takes in what it loaded. */
export interface FamilyShare {
  players: readonly string[];
  /** A game's fields composed onto the shared player rows for these IDs. */
  gamePlayers?: readonly Player[];
  /** Runs just before the family's state changes, so the two are never seen apart. */
  commit: () => void;
}

/** A phone says it is present every 20 s; a member counts as online for 60 s after that. */
const PRESENCE_EVERY_MS = 20_000;
export const ONLINE_FOR_MS = 60_000;

type Fields = Omit<FamilyState, 'nameOf' | 'avatarOf' | 'playerOf' | 'people' | 'isOnline' | 'now'> & {
  players: readonly Player[];
};

/** What went wrong, in the family's words. */
export function problemOf(e: unknown): FamilyProblem {
  if (!(e instanceof ApiError) || e.code === 'network') return 'offline';
  if (e.code === 'wrong_family_code') return 'wrongFamilyCode';
  if (e.code === 'name_taken') return 'nameTaken';
  if (e.code === 'avatar_taken') return 'avatarTaken';
  if (e.code === 'unavailable') return 'unavailable';
  return 'failed';
}

export class Family {
  private fields: Fields = {
    me: undefined,
    takenAvatars: [],
    players: [],
    busy: false,
    problem: null,
    online: true,
    unavailable: false,
  };
  private listeners = new Set<(s: FamilyState) => void>();
  private shares = new Set<(me: Player) => Promise<FamilyShare>>();
  private started = 0;
  private presentAt = 0;
  private presentIn: string | null = null;
  /** The server's clock minus this phone's, learnt when presence is sent. */
  private skew = 0;
  private shown = 0;

  constructor(
    private readonly api: FamilyBackend,
    /** Unexpected failures, for error reports. */
    private readonly onError: (e: unknown) => void = () => {},
  ) {}

  state(): FamilyState {
    const { players, ...rest } = this.fields;
    // The player's own row: the game's fields from the refresh, under the family's latest name and animal.
    const find = (id: string | null) => {
      const row = players.find((p) => p.id === id);
      return id === rest.me?.id && rest.me ? { ...row, ...rest.me } : row;
    };
    return {
      ...rest,
      nameOf: (id) => find(id)?.name,
      avatarOf: (id) => find(id)?.avatar ?? null,
      playerOf: find,
      people: players
        .filter((p) => p.id !== rest.me?.id)
        .sort((a, b) => (b.last_seen_at ?? '').localeCompare(a.last_seen_at ?? '') || a.name.localeCompare(b.name)),
      isOnline: (id) => {
        const seen = Date.parse(find(id)?.last_seen_at ?? '');
        return !Number.isNaN(seen) && this.now() - seen < ONLINE_FOR_MS;
      },
      now: () => this.now(),
    };
  }

  subscribe(listener: (s: FamilyState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Has every refresh also load a game's own data; returns the stop. */
  join(load: (me: Player) => Promise<FamilyShare>): () => void {
    this.shares.add(load);
    return () => void this.shares.delete(load);
  }

  /** Reloads in the background. Never throws. */
  async refresh(): Promise<void> {
    const n = ++this.started;
    try {
      const me = await this.api.me();
      const shared = me ? await Promise.all([...this.shares].map((load) => load(me))) : [];
      const ids = new Set(shared.flatMap((s) => s.players));
      const [named, seen, takenAvatars] = me
        ? await Promise.all([this.api.players([...ids]), this.api.seenPlayers(me.id), this.api.takenAvatars()])
        : [[], [], []];
      const players = new Map<string, Player>();
      for (const p of [...shared.flatMap((s) => s.gamePlayers ?? []), ...named, ...seen]) {
        players.set(p.id, { ...players.get(p.id), ...p });
      }
      if (n < this.shown) return;
      this.shown = n;
      for (const s of shared) s.commit();
      this.set({ me, players: [...players.values()], takenAvatars, online: true, unavailable: false });
    } catch (e) {
      if (n < this.shown) return;
      const problem = problemOf(e);
      this.set({ online: false, unavailable: problem === 'unavailable' });
      if (problem === 'failed' || problem === 'unavailable') this.onError(e);
    }
  }

  private now() {
    return Date.now() + this.skew;
  }

  /**
   * Tells the family this phone has the app or the online game `game` open, at most every 20 s,
   * and at once when the game changes: a push waits while its game is open. In the background: never throws.
   */
  async present(game: string | null): Promise<void> {
    if (!this.fields.me || (Date.now() - this.presentAt < PRESENCE_EVERY_MS && game === this.presentIn)) return;
    this.presentAt = Date.now();
    this.presentIn = game;
    try {
      const skew = Date.parse(await this.api.bePresent(game)) - Date.now();
      if (!Number.isNaN(skew)) this.skew = skew;
    } catch (e) {
      this.presentAt = 0;
      if (problemOf(e) === 'failed') this.onError(e);
    }
  }

  register(name: string, familyCode: string, avatar?: string | null): Promise<boolean> {
    return this.act(async () => {
      await this.api.register(name.trim(), familyCode, avatar);
      return true;
    }, false);
  }

  rename(name: string): Promise<boolean> {
    return this.act(async () => {
      await this.api.rename(name.trim());
      return true;
    }, false);
  }

  /**
   * Puts the avatar this phone's player picked on their profile when it differs from what is stored. In the
   * background: never busy and never throws; an offline phone reports it on a later call.
   */
  async reportAvatar(avatar: string | null): Promise<void> {
    const me = this.fields.me;
    if (!me || (me.avatar ?? null) === avatar) return;
    try {
      await this.api.setMyAvatar(avatar);
      this.set({ me: { ...me, avatar } });
    } catch (e) {
      if (problemOf(e) === 'avatarTaken') this.set({ problem: 'avatarTaken' });
      if (problemOf(e) === 'failed') this.onError(e);
    }
  }

  changeAvatar(avatar: string | null): Promise<boolean> {
    return this.act(async () => {
      await this.api.setMyAvatar(avatar);
      return true;
    }, false);
  }

  /**
   * Does one action at a time and refreshes after it. A failure `own` recognises is the game's to show: the
   * family only reports it, and leaves its own problem empty.
   */
  async act<T>(work: () => Promise<T>, failed: T, own: (e: unknown) => boolean = () => false): Promise<T> {
    if (this.fields.busy) return failed;
    this.set({ busy: true, problem: null });
    try {
      const result = await work();
      await this.refresh();
      return result;
    } catch (e) {
      if (own(e)) return failed;
      const problem = problemOf(e);
      this.set(problem === 'unavailable' ? { problem, unavailable: true } : { problem });
      if (problem === 'avatarTaken') await this.refresh();
      if (problem === 'failed' || problem === 'unavailable') this.onError(e);
      return failed;
    } finally {
      this.set({ busy: false });
    }
  }

  private set(changes: Partial<Fields>) {
    this.fields = { ...this.fields, ...changes };
    const state = this.state();
    for (const l of this.listeners) l(state);
  }
}
