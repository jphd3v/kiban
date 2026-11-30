/**
 * Everything the app asks of Supabase. The client is passed in so the same code
 * runs in the app (session kept on the phone) and in the database tests (Node).
 */
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Language } from '../ui/i18n';

/** A phone that can receive online game notifications. */
export interface PushDevice {
  token: string;
  platform: 'android' | 'ios';
  /** The app's package: Kiban, Kiban Dev or Kiban Local. */
  package: string;
  language: Language;
}

export interface Account {
  id: string;
  email: string;
}

const accountOf = (user: Pick<User, 'id' | 'email' | 'is_anonymous'> | null | undefined): Account | null =>
  user?.id && !user.is_anonymous && user.email ? { id: user.id, email: user.email } : null;

/** The account in a session as auth-js saved it, checked field by field: storage is not typed. */
function storedAccount(saved: unknown): Account | null {
  if (!saved || typeof saved !== 'object' || !('user' in saved)) return null;
  const user = saved.user;
  if (!user || typeof user !== 'object' || !('id' in user) || !('email' in user)) return null;
  if (typeof user.id !== 'string' || typeof user.email !== 'string') return null;
  return accountOf({ id: user.id, email: user.email, is_anonymous: 'is_anonymous' in user && user.is_anonymous === true });
}

/** A family member as every game sees them. A game's backend adds what it keeps about them. */
export interface Player {
  id: string;
  name: string;
  /** The emoji the player picked on their phone; null until they pick one. */
  avatar: string | null;
  /** When the player's phone last had Play online open; null until it has. */
  last_seen_at?: string | null;
  /** When the player joined the family. */
  created_at?: string;
}

export interface Release {
  version_code: number;
  version_name: string;
  notes: string;
}

export interface NewReport {
  kind: 'crash' | 'error' | 'bug' | 'idea';
  message: string;
  details: Record<string, unknown>;
  fingerprint?: string;
  occurrences?: number;
  app_version?: string;
  player_name?: string;
}

/** A record the account keeps on the server, and where it was in the order they were kept. */
export interface KeptRow {
  id: string;
  record: unknown;
  uploaded_at: string;
}

/** How far the phone has read the account's kept records. */
export interface KeptCursor {
  uploadedAt: string;
  id: string;
}

/** Errors raised by the account and family functions, by the name they raise. A game's backend adds its own. */
export const KNOWN = [
  'not_signed_in',
  'wrong_family_code',
  'name_taken',
  'avatar_taken',
  'not_a_player',
  'bad_game',
  'not_your_game',
] as const;
/**
 * `network`: the server was not reached, timed out or failed on its side (HTTP 0 or 5xx), so trying
 * again later may work. supabase-js reports that as an error result, not a throw.
 * `unavailable`: the server works but online play is not set up on it (anonymous sign-ins off,
 * or the game's schema missing or not exposed).
 * Any other string is an error a game's backend names.
 */
export type ApiErrorCode = (typeof KNOWN)[number] | 'network' | 'unavailable' | 'unknown' | (string & {});

const UNREACHABLE = /network request failed|network request timed out|timed? ?out|failed to fetch|fetch failed|load failed|aborted/i;
const NOT_SET_UP = /anonymous sign-ins are disabled|invalid schema|schema must be one of/i;

/** What went wrong, from the error's message and, when known, the HTTP status of the reply. */
export function errorCode(message: string, status?: number, names: readonly string[] = KNOWN): ApiErrorCode {
  const known = names.find((k) => message.includes(k));
  if (known) return known;
  if (NOT_SET_UP.test(message)) return 'unavailable';
  if (UNREACHABLE.test(message) || status === 0 || (status !== undefined && status >= 500)) return 'network';
  return 'unknown';
}

/** A failure that needs no report: the phone is offline or signed out, or the server isn't set up for online play. */
export const isExpected = (e: unknown) => e instanceof ApiError && ['network', 'not_signed_in', 'unavailable'].includes(e.code);

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function check<T>(
  r: { data: T; error: { message: string; status?: number } | null; status?: number },
  names: readonly string[] = KNOWN,
): T {
  if (r.error) {
    throw new ApiError(errorCode(r.error.message, r.error.status ?? r.status, names), r.error.message);
  }
  return r.data;
}

const PLAYER_COLUMNS = 'id,name,avatar,last_seen_at,created_at';

/** Keep ID filters below gateway URL limits, even when a family has many games. */
export function idBatches(ids: readonly string[]): string[][] {
  const unique = [...new Set(ids)];
  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += 40) batches.push(unique.slice(i, i + 40));
  return batches;
}

/** What the app asks of the backend for every game: the account, the family, devices and reports. */
export class Api {
  constructor(
    protected readonly db: SupabaseClient,
    protected readonly schema = 'public',
    protected readonly owner?: string,
    protected readonly gameSchema = schema,
  ) {}

  /** The errors this backend's functions raise; a game's backend lists its own as well. */
  protected readonly errors: readonly string[] = KNOWN;

  forAccount(owner: string): Api {
    return new Api(this.db, this.schema, owner);
  }

  /** The same connection and account as a game's own backend, which adds that game's calls. */
  extend<T extends Api>(
    make: new (db: SupabaseClient, schema: string, owner?: string, gameSchema?: string) => T,
    gameSchema = this.gameSchema,
  ): T {
    return new make(this.db, this.schema, this.owner, gameSchema);
  }

  protected async request<T>(
    query: PromiseLike<{ data: T; error: { message: string } | null; status?: number }> & {
      setHeader(name: string, value: string): unknown;
    },
  ): Promise<T> {
    const { data, error } = await this.db.auth.getSession();
    if (error) throw new ApiError(errorCode(error.message, error.status, this.errors), error.message);
    const session = data.session;
    if (!session || session.user.is_anonymous || !session.user.email || (this.owner && session.user.id !== this.owner))
      throw new ApiError('not_signed_in', 'not_signed_in');
    query.setHeader('Authorization', `Bearer ${session.access_token}`);
    return check(await query, this.errors);
  }

  /**
   * The permanent login kept on this device, read from storage without the network: an expired
   * token offline must neither hold up the launch nor hide the account's saves. Requests refresh it.
   */
  async account(): Promise<Account | null> {
    // auth-js keeps its storage and key protected; read them as the untyped values they are here.
    const storage: unknown = Reflect.get(this.db.auth, 'storage');
    const key: unknown = Reflect.get(this.db.auth, 'storageKey');
    if (
      typeof key !== 'string' ||
      typeof storage !== 'object' ||
      !storage ||
      !('getItem' in storage) ||
      typeof storage.getItem !== 'function'
    )
      return null;
    try {
      const raw: unknown = await storage.getItem(key);
      return typeof raw === 'string' ? storedAccount(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  }

  /** Follows sign-in and sign-out. The initial event is skipped: offline it reports no session while one is kept. */
  watchAccount(onChange: (account: Account | null) => void): () => void {
    const { data } = this.db.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') onChange(null);
      else if (event !== 'INITIAL_SESSION' && accountOf(session?.user)) onChange(accountOf(session?.user));
    });
    return () => data.subscription.unsubscribe();
  }

  /**
   * Sends a sign-in code, marked with the app's redirect `<scheme>://sign-in`. The project's e-mail
   * templates are shared with other apps, so they tell each app's e-mails apart by it (`{{ .RedirectTo }}`);
   * it must be an allowed redirect URL (`scripts/lib/auth-config.mjs`), or Supabase replaces it with the
   * site URL. No link uses it: phones sign in with the code.
   */
  async sendCode(email: string, scheme: string): Promise<void> {
    const options = { emailRedirectTo: `${scheme}://sign-in` };
    check(await this.db.auth.signInWithOtp({ email: email.trim().toLowerCase(), options }));
  }

  async verifyCode(email: string, token: string): Promise<void> {
    check(await this.db.auth.verifyOtp({ email: email.trim().toLowerCase(), token: token.trim(), type: 'email' }));
  }

  async signOut(): Promise<void> {
    check({ data: null, ...(await this.db.auth.signOut({ scope: 'local' })) });
  }

  /** Requires a login chosen by the player, never a background anonymous sign-in. */
  async signIn(): Promise<string> {
    const account = await this.account();
    if (!account || (this.owner && account.id !== this.owner)) throw new ApiError('not_signed_in', 'not_signed_in');
    return account.id;
  }

  async me(): Promise<Player | null> {
    const account = await this.account();
    if (!account) return null;
    const id = account.id;
    const player = await this.request(
      this.db.schema(this.schema).from('players').select(PLAYER_COLUMNS).eq('id', id).maybeSingle<Player>(),
    );
    return player ?? null;
  }

  async register(name: string, familyCode: string, avatar?: string | null): Promise<void> {
    await this.signIn();
    await this.request(
      avatar === undefined
        ? this.db.schema(this.schema).rpc('register_player', { p_name: name, p_family_code: familyCode })
        : this.db.schema(this.schema).rpc('register_player_with_avatar', { p_name: name, p_family_code: familyCode, p_avatar: avatar }),
    );
  }

  /** Stores the avatar this phone's player picked, or clears it, so the family's phones show it. */
  async setMyAvatar(avatar: string | null): Promise<void> {
    await this.request(this.db.schema(this.schema).rpc('set_my_avatar', { p_avatar: avatar }));
  }

  async rename(name: string): Promise<void> {
    await this.request(this.db.schema(this.schema).rpc('rename_player', { p_name: name }));
  }

  /** The names of these players. Asking only for the ones on screen stays under the API's row limit. */
  async players(ids: readonly string[]): Promise<Player[]> {
    const batches = await Promise.all(
      idBatches(ids).map((batch) =>
        this.request(this.db.schema(this.schema).from('players').select(PLAYER_COLUMNS).in('id', batch).returns<Player[]>()),
      ),
    );
    return batches.flatMap((players) => players ?? []);
  }

  /** Says this phone has Play online open; the server keeps a time stamp the family reads. Returns the server's time. */
  async touchPresence(): Promise<string> {
    return (await this.request(this.db.schema(this.schema).rpc('touch_presence'))) as string;
  }

  /** `touchPresence`, also saying which online game is on screen, or null in Play online. */
  async bePresent(game: string | null): Promise<string> {
    return (await this.request(this.db.schema(this.schema).rpc('be_present', { p_game: game }))) as string;
  }

  /** Saves this phone's push address for the member, with the language its notifications are written in. */
  async saveDevice(d: PushDevice): Promise<void> {
    await this.request(
      this.db
        .schema(this.schema)
        .rpc('save_device_with_invitations', { p_token: d.token, p_platform: d.platform, p_package: d.package, p_language: d.language }),
    );
  }

  /** Stops pushing to this phone's address, as the member signs out on it. */
  async forgetDevice(token: string): Promise<void> {
    await this.request(this.db.schema(this.schema).from('devices').delete().eq('token', token));
  }

  /** Animals held by other family members, including those who have never opened Play online. */
  async takenAvatars(): Promise<string[]> {
    return (await this.request<string[] | null>(this.db.schema(this.schema).rpc('taken_avatars'))) ?? [];
  }

  /** The other members, the latest seen first; one who has not yet had the app open comes last. */
  async seenPlayers(me: string): Promise<Player[]> {
    const query = this.db
      .schema(this.schema)
      .from('players')
      .select(PLAYER_COLUMNS)
      .neq('id', me)
      .order('last_seen_at', { ascending: false, nullsFirst: false })
      .limit(100);
    return (await this.request(query.returns<Player[]>())) ?? [];
  }

  async sendReports(reports: NewReport[]): Promise<void> {
    await this.request(this.db.schema(this.schema).from('reports').insert(reports));
  }

  /**
   * Keeps a finished game of every game but Go in the account, as the phone has it: sending it again
   * changes nothing.
   */
  async keepRecord(record: object, appVersion: string): Promise<void> {
    await this.request(this.db.schema(this.schema).rpc('keep_record', { p: record, version: appVersion }));
  }

  /**
   * The account's kept records after `after` (the last one the phone has), oldest first, at most
   * `limit`. Each record is untrusted until the phone reads it.
   */
  async myKeptRecords(after: KeptCursor | null, limit = 100): Promise<KeptRow[]> {
    return (
      ((await this.request(
        this.db
          .schema(this.schema)
          .rpc('my_records', { p_after: after?.uploadedAt ?? null, p_after_id: after?.id ?? null, p_limit: limit }),
      )) as KeptRow[] | null) ?? []
    );
  }

  async latestRelease(): Promise<Release | null> {
    return this.request(
      this.db
        .schema(this.schema)
        .from('releases')
        .select('version_code,version_name,notes')
        .order('version_code', { ascending: false })
        .limit(1)
        .maybeSingle<Release>(),
    );
  }
}
