import { createClient } from '@supabase/supabase-js';
import { Api, errorCode } from '../../../../net/api';
import { GoApi } from '../api';

it('names the errors Go’s functions raise, besides the family’s', () => {
  const db = createClient('https://example.com', 'public-key');
  const names = new GoApi(db)['errors'];
  expect(errorCode('too_many_open_games', undefined, names)).toBe('too_many_open_games');
  expect(errorCode('game_not_running', 500, names)).toBe('game_not_running');
  expect(errorCode('name_taken', undefined, names)).toBe('name_taken');
});

it('keeps family and game requests on their own schemas', () => {
  const db = createClient('https://example.com', 'public-key');
  const game = new Api(db, 'family_app').extend(GoApi, 'family_app_go');
  expect(game['schema']).toBe('family_app');
  expect(game['gameSchema']).toBe('family_app_go');
});

it('loads Go profiles for a full family without exceeding a gateway URL limit', async () => {
  const ids = Array.from({ length: 100 }, (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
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
    if (url.pathname.endsWith('/players'))
      return new Response(JSON.stringify(ids.map((id) => ({ id, name: id, avatar: null }))), { status: 200 });
    const requested = (url.searchParams.get('id') ?? '').slice(4, -1).split(',');
    return new Response(JSON.stringify(requested.map((id) => ({ id, rating: 1000, rated_games: 1, level: null, rating_since: null }))), {
      status: 200,
    });
  });
  const db = createClient('https://example.com', 'public-key', {
    auth: {
      storage: { getItem: () => session, setItem: () => {}, removeItem: () => {} },
      storageKey: 'profile-batch-test',
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch },
  });
  const players = await new GoApi(db).seenPlayers('u1');
  expect(players.map((p) => p.id)).toEqual(ids);
  expect(players.every((p) => p.rating === 1000)).toBe(true);
});
