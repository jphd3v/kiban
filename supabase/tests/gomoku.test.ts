/**
 * Gomoku's online games against the local Supabase stack: opening, joining and inviting, the server's
 * checks on every move, the result it decides, and the calls to `shoutan-push`.
 */
import { emailSession } from '../../scripts/lib/test-identity';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import pg from 'pg';
import { ApiError } from '../../src/net/api';
import { GomokuApi } from '../../src/games/gomoku/online/api';
import { newGame, play, pointFromName, replay, type Move } from '../../src/games/gomoku/rules/rules';

const url = process.env.SUPABASE_URL!;
const SCHEMA = process.env.SUPABASE_SCHEMA ?? 'shoutan_app';
const GAME_SCHEMA = process.env.SUPABASE_GOMOKU_SCHEMA ?? 'shoutan_app_gomoku';
const clients: SupabaseClient[] = [];
function client(key = process.env.SUPABASE_PUBLISHABLE_KEY!): SupabaseClient {
  const c = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  clients.push(c);
  return c;
}
const authAdmin = client(process.env.SUPABASE_SECRET_KEY);

const RUN = Date.now().toString(36).slice(-5);
let registered = 0;
async function member(name: string) {
  const db = client();
  await emailSession(authAdmin, db);
  const api = new GomokuApi(db, SCHEMA, undefined, GAME_SCHEMA);
  await api.register(`${name} ${RUN}${++registered}`, 'local-family');
  return { api, db: db.schema(GAME_SCHEMA), id: (await api.me())!.id };
}

async function rejects(p: Promise<unknown>, code: string) {
  await assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof ApiError, String(e));
    assert.equal(e.code === code ? code : e.message, code);
    return true;
  });
}

/** A running game: `black` opened it, `white` joined. */
async function playing() {
  const black = await member('Black');
  const white = await member('White');
  const game = await black.api.openGame('black');
  await white.api.joinGame(game);
  return { game, black, white };
}

const at = pointFromName;

after(() => Promise.all(clients.map((c) => c.removeAllChannels())));

describe('Gomoku games', () => {
  it('a member opens a game, another joins it, and both see it', async () => {
    const { game, black, white } = await playing();
    const row = (await black.api.listGames(black.id)).find((g) => g.id === game);
    assert.equal(row?.status, 'playing');
    assert.equal(row?.black, black.id);
    assert.equal(row?.white, white.id);
    assert.equal(row?.rules_version, 1);
    assert.ok((await white.api.listGames(white.id)).some((g) => g.id === game));
  });

  it('refuses joining one’s own game, a taken one, and one addressed to someone else', async () => {
    const a = await member('Opener');
    const b = await member('Joiner');
    const c = await member('Latecomer');
    const own = await a.api.openGame('white');
    await rejects(a.api.joinGame(own), 'own_game');
    await b.api.joinGame(own);
    await rejects(c.api.joinGame(own), 'game_not_open');
    const asked = await a.api.openGame('black', b.id);
    await rejects(c.api.joinGame(asked), 'not_invited');
    await b.api.joinGame(asked);
    await rejects(a.api.openGame('black', a.id), 'bad_player');
  });

  it('the opener can take back an open game, nobody else', async () => {
    const a = await member('Taker');
    const b = await member('Bystander');
    const game = await a.api.openGame('black');
    await rejects(b.api.cancelGame(game), 'game_not_open');
    await a.api.cancelGame(game);
    await rejects(b.api.joinGame(game), 'game_not_open');
  });

  it('checks every move: turn, number, point and seat', async () => {
    const { game, black, white } = await playing();
    const outsider = await member('Outsider');
    await rejects(white.api.play(game, 1, at('H8')), 'not_your_turn');
    await rejects(black.api.play(game, 2, at('H8')), 'out_of_sync');
    await rejects(black.api.play(game, 1, 225), 'bad_point');
    await rejects(outsider.api.play(game, 1, at('H8')), 'not_your_game');
    await black.api.play(game, 1, at('H8'));
    await rejects(white.api.play(game, 2, at('H8')), 'occupied');
    await rejects(black.api.play(game, 2, at('J8')), 'not_your_turn');
  });

  it('ends the game at five in a row, as the rules on the phone do', async () => {
    const { game, black, white } = await playing();
    const names = ['A1', 'A3', 'B2', 'B4', 'C3', 'C5', 'D4', 'D6', 'E5'];
    for (const [i, name] of names.entries()) await (i % 2 ? white : black).api.play(game, i + 1, at(name));
    const { game: row, events } = await white.api.loadGame(game);
    assert.equal(row.status, 'over');
    assert.deepEqual(row.result, { winner: 'black', reason: 'five' });
    const replayed = replay(events.map((e) => e.event as Move));
    assert.deepEqual(replayed.result, row.result);
    await rejects(white.api.play(game, 10, at('P15')), 'game_not_running');
  });

  it('counts six in a row and every direction the way the rules do', async () => {
    const { game, black, white } = await playing();
    // Black A1–C1 and E1–F1, then D1 joins them into six; White plays out of the way.
    const names = ['A1', 'A3', 'B1', 'B3', 'C1', 'C3', 'E1', 'D3', 'F1', 'G3', 'D1'];
    let local = newGame();
    for (const [i, name] of names.entries()) {
      await (i % 2 ? white : black).api.play(game, i + 1, at(name));
      const r = play(local, at(name));
      assert.ok(r.ok);
      local = r.state;
    }
    const { game: row } = await black.api.loadGame(game);
    assert.deepEqual(row.result, local.result);
  });

  it('a resignation gives the other player the game', async () => {
    const { game, black, white } = await playing();
    await black.api.play(game, 1, at('H8'));
    await black.api.resign(game, 2);
    const { game: row, events } = await white.api.loadGame(game);
    assert.deepEqual(row.result, { winner: 'white', reason: 'resignation' });
    assert.deepEqual(events.at(-1)?.event, { kind: 'resign', color: 'black' });
  });

  it('phones write only through the functions', async () => {
    const { game, black } = await playing();
    const direct = await black.db.from('games').update({ status: 'over' }).eq('id', game).select();
    assert.ok(direct.error || !direct.data?.length, 'a phone cannot change a game row');
    const event = await black.db.from('game_events').insert({ game_id: game, n: 1, player: black.id, event: {} });
    assert.ok(event.error, 'a phone cannot add an event');
  });
});

describe('Gomoku notifications', () => {
  /** Runs `body` in a rolled-back transaction with pg_net installed; returns the requests it queued. */
  async function queued(body: (sql: pg.Client) => Promise<void>) {
    const sql = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
    await sql.connect();
    try {
      await sql.query('begin');
      await sql.query('create extension if not exists pg_net');
      await sql.query(
        `insert into ${SCHEMA}.settings (key, value) values ('push_url', 'http://127.0.0.1:9/shoutan-push'), ('push_secret', 's')
           on conflict (key) do update set value = excluded.value`,
      );
      await body(sql);
      const r = await sql.query(`select convert_from(body, 'utf8')::jsonb as body from net.http_request_queue order by id`);
      return r.rows.map((row: { body: unknown }) => row.body);
    } finally {
      await sql.query('rollback');
      await sql.end();
    }
  }

  it('tells the invited member, and the player whose turn it becomes', async () => {
    const a = await member('Asker');
    const b = await member('Asked');
    const requests = await queued(async (sql) => {
      await sql.query(`insert into ${GAME_SCHEMA}.games (rules_version, black, created_by, invited) values (1, $1, $1, $2)`, [a.id, b.id]);
    });
    assert.equal(requests.length, 1);
    assert.deepEqual(
      { ...(requests[0] as object), id: undefined },
      {
        game: 'gomoku',
        id: undefined,
        kind: 'invitation',
        player: b.id,
        from: a.id,
        args: {},
      },
    );

    const { game, black, white } = await playing();
    const turns = await queued(async (sql) => {
      await sql.query(`update ${GAME_SCHEMA}.games set move_count = 1, to_play = 'white' where id = $1`, [game]);
      await sql.query(`update ${GAME_SCHEMA}.games set move_count = 2, status = 'over' where id = $1`, [game]);
    });
    assert.deepEqual(turns, [{ game: 'gomoku', id: game, kind: 'turn', player: white.id, from: black.id, args: {} }]);
  });
});
