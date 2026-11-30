/**
 * Push notifications against the local Supabase stack: each phone's push address, which game a member
 * has open, and the call to `shoutan-push` after a move.
 */
import { emailSession } from '../../scripts/lib/test-identity';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { ApiError, PushDevice } from '../../src/net/api';
import { GoApi } from '../../src/games/go/online/api';

const url = process.env.SUPABASE_URL!;
const SCHEMA = process.env.SUPABASE_SCHEMA ?? 'shoutan_app';
const GAME_SCHEMA = process.env.SUPABASE_GO_SCHEMA ?? 'shoutan_app_go';
const clients: SupabaseClient[] = [];
function client(key = process.env.SUPABASE_PUBLISHABLE_KEY!): SupabaseClient {
  const c = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  clients.push(c);
  return c;
}
const authAdmin = client(process.env.SUPABASE_SECRET_KEY);
const admin = client(process.env.SUPABASE_SECRET_KEY).schema(SCHEMA);

const RUN = Date.now().toString(36).slice(-5);
let registered = 0;
async function member(name: string) {
  const db = client();
  await emailSession(authAdmin, db);
  const api = new GoApi(db, SCHEMA, undefined, GAME_SCHEMA);
  await api.register(`${name} ${RUN}${++registered}`, 'local-family');
  return { api, db: db.schema(SCHEMA), id: (await api.me())!.id };
}
const device = (fields: Partial<PushDevice> = {}): PushDevice => ({
  token: `token-${randomUUID()}`,
  platform: 'android',
  package: 'io.github.jphd3v.kiban.local',
  language: 'fi',
  ...fields,
});

after(() => Promise.all(clients.map((c) => c.removeAllChannels())));

describe('push addresses', () => {
  it('records whether the phone has the invitation channel, including after an older app registers', async () => {
    const a = await member('Channels');
    const phone = device();
    await a.api.saveDevice(phone);
    const saved = async () => (await admin.from('devices').select('invitations').eq('token', phone.token).single()).data;
    assert.deepEqual(await saved(), { invitations: true });
    const old = await a.db.rpc('save_device', {
      p_token: phone.token,
      p_platform: phone.platform,
      p_package: phone.package,
      p_language: phone.language,
    });
    assert.equal(old.error, null);
    assert.deepEqual(await saved(), { invitations: false });
  });
  it('a member sees and removes only their own phones', async () => {
    const a = await member('Pusher');
    const b = await member('Other');
    const phone = device();
    await a.api.saveDevice(phone);

    const own = await a.db.from('devices').select('token, player, platform, package, language');
    assert.deepEqual(own.data, [{ token: phone.token, player: a.id, platform: 'android', package: phone.package, language: 'fi' }]);
    assert.deepEqual((await b.db.from('devices').select('token')).data, []);

    await b.db.from('devices').delete().eq('token', phone.token);
    assert.equal((await admin.from('devices').select('token').eq('token', phone.token)).data?.length, 1);
    const forged = await b.db.from('devices').insert({ ...phone, player: b.id });
    assert.ok(forged.error, 'a phone may not write the table directly');
    const moved = await b.db.from('devices').update({ player: b.id }).eq('token', phone.token);
    assert.ok(moved.error, 'a phone may not change a row directly');

    await a.api.forgetDevice(phone.token);
    assert.deepEqual((await admin.from('devices').select('token').eq('token', phone.token)).data, []);
  });

  it('saving again keeps one row, which moves to whoever signed in on the phone last', async () => {
    const a = await member('First');
    const b = await member('Second');
    const phone = device();
    await a.api.saveDevice(phone);
    await a.api.saveDevice({ ...phone, language: 'es' });
    await b.api.saveDevice({ ...phone, language: 'it' });
    const rows = await admin.from('devices').select('player, language').eq('token', phone.token);
    assert.deepEqual(rows.data, [{ player: b.id, language: 'it' }]);
    assert.deepEqual((await a.db.from('devices').select('token')).data, []);
  });

  it('keeps a member’s ten latest phones', async () => {
    const a = await member('Many');
    const phones = Array.from({ length: 12 }, () => device());
    for (const p of phones) await a.api.saveDevice(p);
    const rows = (await a.db.from('devices').select('token')).data!.map((r) => r.token).sort();
    assert.deepEqual(
      rows,
      phones
        .slice(2)
        .map((p) => p.token)
        .sort(),
    );
  });

  it('refuses a phone outside the family, and an address the table can’t hold', async () => {
    const db = client();
    await emailSession(authAdmin, db);
    await assert.rejects(
      new GoApi(db, SCHEMA, undefined, GAME_SCHEMA).saveDevice(device()),
      (e) => e instanceof ApiError && e.code === 'not_a_player',
    );
    const a = await member('Strict');
    await assert.rejects(a.api.saveDevice(device({ language: 'de' as PushDevice['language'] })));
    await assert.rejects(a.api.saveDevice(device({ token: '' })));
  });
});

describe('presence in a game', () => {
  it('says which game a member has open, and none in Play online', async () => {
    const a = await member('Present');
    const game = await a.api.createGame(9, 'black');
    await a.api.bePresent(game);
    const seen = async () => (await admin.from('players').select('present_in, last_seen_at').eq('id', a.id).single()).data!;
    const first = await seen();
    assert.equal(first.present_in, game);
    assert.ok(first.last_seen_at);
    // A change of game is written at once, however recent the last write.
    await a.api.bePresent(null);
    assert.equal((await seen()).present_in, null);
  });
});

describe('the call after a move', () => {
  const PUSH_URL = 'http://127.0.0.1:9/shoutan-push';

  /** Runs `body` in a transaction that is rolled back, with pg_net installed; returns the requests it queued. */
  async function queued(body: (sql: pg.Client) => Promise<void>, settings = true) {
    const sql = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
    await sql.connect();
    try {
      await sql.query('begin');
      // The Go owner receives only the shared push-settings function grant.
      await sql.query('create extension if not exists pg_net');
      if (settings) {
        await sql.query(
          `insert into ${SCHEMA}.settings (key, value) values ('push_url', $1), ('push_secret', 'the-secret')
             on conflict (key) do update set value = excluded.value`,
          [PUSH_URL],
        );
      }
      await body(sql);
      const r = await sql.query(`select url, headers, convert_from(body, 'utf8')::jsonb as body from net.http_request_queue order by id`);
      return r.rows as { url: string; headers: Record<string, string>; body: unknown }[];
    } finally {
      await sql.query('rollback');
      await sql.end();
    }
  }

  async function playing() {
    const a = await member('Mover');
    const b = await member('Waiter');
    const game = await a.api.createGame(9, 'black');
    await b.api.joinGame(game);
    return { game, black: a.id, white: b.id };
  }
  async function update(sql: pg.Client, game: string, set: string) {
    await sql.query(`update ${GAME_SCHEMA}.games set ${set} where id = $1`, [game]);
  }

  it('asks shoutan-push when a game is addressed to a family member', async () => {
    const a = await member('Inviter');
    const b = await member('Invited');
    const game = await a.api.createGame(9, 'black');
    const requests = await queued(async (sql) => {
      await sql.query(`update ${GAME_SCHEMA}.games set invited = $2 where id = $1`, [game, b.id]);
    });
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].body, { game: 'go', id: game, kind: 'invitation', player: b.id, from: a.id, args: { size: 9 } });
  });

  it('a move or a pass that gives the other player the turn asks shoutan-push to tell them', async () => {
    const { game, black, white } = await playing();
    const requests = await queued(async (sql) => {
      await update(sql, game, "move_count = move_count + 1, to_play = 'white'");
      await update(sql, game, "move_count = move_count + 1, to_play = 'black'");
    });
    assert.equal(requests.length, 2);
    assert.equal(requests[0].url, PUSH_URL);
    assert.equal(requests[0].headers['x-push-secret'], 'the-secret');
    assert.deepEqual(
      requests.map((r) => r.body),
      [
        { game: 'go', id: game, kind: 'turn', player: white, from: black, args: { size: 9 } },
        { game: 'go', id: game, kind: 'turn', player: black, from: white, args: { size: 9 } },
      ],
    );
  });

  it('any game’s owner role may ask, naming its game; a phone may not', async () => {
    const a = await member('Fake mover');
    const b = await member('Fake waiter');
    const id = randomUUID();
    const requests = await queued(async (sql) => {
      await sql.query('set local role shoutan_app_go_owner');
      await sql.query(`select ${SCHEMA}.notify_player($1, $2, 'fake', $3, 'turn', '{"board": "small"}')`, [b.id, a.id, id]);
      await sql.query('reset role');
    });
    assert.deepEqual(
      requests.map((r) => r.body),
      [{ game: 'fake', id, kind: 'turn', player: b.id, from: a.id, args: { board: 'small' } }],
    );
    const phone = await a.db.rpc('notify_player', { p_player: b.id, p_from: a.id, p_game: 'go', p_game_id: id, p_kind: 'turn' });
    assert.ok(phone.error, 'a phone may not send notifications');
  });

  it('marking, counting, resigning and a game not yet playing ask nothing', async () => {
    const { game } = await playing();
    const sets = [
      'move_count = move_count + 1',
      "move_count = move_count + 1, to_play = 'white', status = 'scoring'",
      "move_count = move_count + 1, to_play = 'white', status = 'over'",
      "to_play = 'white'",
    ];
    for (const set of sets) assert.deepEqual(await queued((sql) => update(sql, game, set)), [], set);
    const a = await member('Alone');
    const open = await a.api.createGame(9, 'black');
    assert.deepEqual(await queued((sql) => update(sql, open, "move_count = move_count + 1, to_play = 'white'")), []);
  });

  it('without the function’s address, nothing is asked and the move is stored', async () => {
    const { game } = await playing();
    const requests = await queued(async (sql) => {
      await sql.query(`delete from ${SCHEMA}.settings where key in ('push_url', 'push_secret')`);
      await update(sql, game, "move_count = move_count + 1, to_play = 'white'");
      const row = await sql.query(`select move_count from ${GAME_SCHEMA}.games where id = $1`, [game]);
      assert.equal(row.rows[0].move_count, 1);
    }, false);
    assert.deepEqual(requests, []);
  });
});
