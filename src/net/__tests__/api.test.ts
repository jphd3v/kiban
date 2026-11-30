import { createClient } from '@supabase/supabase-js';
import { errorCode, Api } from '../api';

it('opening the lobby without a session creates no account and makes no network request', async () => {
  const fetch = jest.fn();
  const db = createClient('https://example.com', 'public-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch },
  });
  expect(await new Api(db).me()).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it('an expired login read without a connection still names its account, so the player keeps their saves', async () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  const user = {
    id: 'u1',
    email: 'john.doe@example.com',
    is_anonymous: false,
    aud: 'authenticated',
    app_metadata: {},
    user_metadata: {},
    created_at: '',
  };
  store.set(
    'go-test-auth',
    JSON.stringify({ access_token: 'a', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 1, user }),
  );
  // No connection: the refresh never answers, so reading the account must not wait for it.
  const fetch = jest.fn(() => new Promise<Response>(() => {}));
  const db = createClient('https://example.com', 'public-key', {
    auth: { storage, storageKey: 'go-test-auth', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch },
  });
  expect(await new Api(db).account()).toEqual({ id: 'u1', email: 'john.doe@example.com' });
});

it("marks a sign-in code request with the app's own redirect, which the shared e-mail templates tell apart", async () => {
  const sent = async (scheme: string) => {
    const fetch = jest.fn<Promise<Response>, Parameters<typeof globalThis.fetch>>(async () => new Response('{}', { status: 200 }));
    const db = createClient('https://example.com', 'public-key', {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch },
    });
    await new Api(db).sendCode('John.Doe@example.com ', scheme);
    const [url, init] = fetch.mock.calls[0];
    return { url: String(url), body: JSON.parse(String(init?.body)) };
  };
  const shoutan = await sent('shoutan');
  expect(shoutan.url).toContain('redirect_to=shoutan%3A%2F%2Fsign-in');
  expect(shoutan.body.email).toBe('john.doe@example.com');
  expect((await sent('kiban')).url).toContain('redirect_to=kiban%3A%2F%2Fsign-in');
});

describe('errorCode', () => {
  it('names errors raised by the game functions', () => {
    expect(errorCode('wrong_family_code')).toBe('wrong_family_code');
    expect(errorCode('name_taken')).toBe('name_taken');
    expect(errorCode('too_many_open_games')).toBe('unknown');
    expect(errorCode('too_many_open_games', undefined, ['too_many_open_games'])).toBe('too_many_open_games');
  });

  it('treats a server without online play as unavailable, not as a bug', () => {
    expect(errorCode('Anonymous sign-ins are disabled')).toBe('unavailable');
    expect(errorCode('Invalid schema: go')).toBe('unavailable');
    expect(errorCode('The schema must be one of the following: public, graphql_public')).toBe('unavailable');
  });

  it('tells an unreachable server from an unknown failure', () => {
    expect(errorCode('TypeError: Network request failed')).toBe('network');
    expect(errorCode('boom')).toBe('unknown');
  });

  it('treats a timeout or a failing server as unreachable, not as a bug', () => {
    expect(errorCode('TypeError: Network request timed out')).toBe('network');
    expect(errorCode('AbortError: The operation was aborted')).toBe('network');
    expect(errorCode('canceling statement due to statement timeout')).toBe('network');
    expect(errorCode('', 0)).toBe('network');
    expect(errorCode('upstream connect error', 503)).toBe('network');
    expect(errorCode('<html>Bad gateway</html>', 502)).toBe('network');
    expect(errorCode('boom', 400)).toBe('unknown');
    // A refusal the game functions name is never mistaken for one.
    expect(errorCode('game_not_running', 500, ['game_not_running'])).toBe('game_not_running');
  });
});

it('loads all requested players when their IDs would exceed a gateway URL limit', async () => {
  const ids = Array.from({ length: 208 }, (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
  const user = {
    id: 'u1',
    email: 'player@example.com',
    is_anonymous: false,
    aud: 'authenticated',
    app_metadata: {},
    user_metadata: {},
    created_at: '',
  };
  const session = JSON.stringify({
    access_token: 'a',
    refresh_token: 'r',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: 4102444800,
    user,
  });
  const fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.href.length > 2000) return new Response(JSON.stringify({ message: 'URI too long' }), { status: 414 });
    const filter = url.searchParams.get('id') ?? '';
    const requested = filter.slice(4, -1).split(',');
    return new Response(JSON.stringify(requested.map((id) => ({ id, name: id, avatar: null }))), { status: 200 });
  });
  const db = createClient('https://example.com', 'public-key', {
    auth: {
      storage: { getItem: () => session, setItem: () => {}, removeItem: () => {} },
      storageKey: 'batch-test',
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch },
  });
  const players = await new Api(db).players([...ids, ids[0]]);
  expect(players.map((p) => p.id)).toEqual(ids);
  expect(fetch.mock.calls.length).toBeGreaterThan(1);
});
