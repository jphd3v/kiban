/**
 * Nine Men's Morris online games against the local Supabase stack: opening and joining, the server's
 * checks on every turn, the result it decides (the same as the rules on the phone), and the calls to
 * `shoutan-push`.
 */
import { emailSession } from '../../scripts/lib/test-identity';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import pg from 'pg';
import { ApiError } from '../../src/net/api';
import { MillApi } from '../../src/games/mill/online/api';
import { botTurn } from '../../src/games/mill/rules/bot';
import { newGame, play, pointFromName, replay, type Move, type Turn } from '../../src/games/mill/rules/rules';

const url = process.env.SUPABASE_URL!;
const SCHEMA = process.env.SUPABASE_SCHEMA ?? 'shoutan_app';
const GAME_SCHEMA = process.env.SUPABASE_MILL_SCHEMA ?? 'shoutan_app_mill';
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
  const api = new MillApi(db, SCHEMA, undefined, GAME_SCHEMA);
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

/** A running game: `white` opened it, `black` joined. */
async function playing() {
  const white = await member('White');
  const black = await member('Black');
  const game = await white.api.openGame('white');
  await black.api.joinGame(game);
  return { game, white, black };
}

const P = pointFromName;
const place = (to: string, remove?: string): Turn => ({ kind: 'place', to: P(to), ...(remove && { remove: P(remove) }) });
const move = (from: string, to: string, remove?: string): Turn => ({
  kind: 'move',
  from: P(from),
  to: P(to),
  ...(remove && { remove: P(remove) }),
});

/** Sets a running game's position directly, as only the database's owner can: a moving phase unless `inHand` says otherwise. */
async function setPosition(game: string, white: string[], black: string[], opts: { quiet?: number; inHand?: [number, number] } = {}) {
  const board = Array<string>(24).fill('.');
  for (const n of white) board[P(n)] = 'w';
  for (const n of black) board[P(n)] = 'b';
  const sql = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
  await sql.connect();
  try {
    await sql.query(
      `update ${GAME_SCHEMA}.games set board = $2, in_hand_white = $3, in_hand_black = $4, quiet = $5, to_play = 'white', move_count = 0 where id = $1`,
      [game, board.join(''), opts.inHand?.[0] ?? 0, opts.inHand?.[1] ?? 0, opts.quiet ?? 0],
    );
  } finally {
    await sql.end();
  }
}

after(() => Promise.all(clients.map((c) => c.removeAllChannels())));

describe('Mill games', () => {
  it('a member opens a game, another joins it, and both see it', async () => {
    const { game, white, black } = await playing();
    const row = (await white.api.listGames(white.id)).find((g) => g.id === game);
    assert.equal(row?.status, 'playing');
    assert.equal(row?.white, white.id);
    assert.equal(row?.black, black.id);
    assert.equal(row?.to_play, 'white');
    assert.ok((await black.api.listGames(black.id)).some((g) => g.id === game));
  });

  it('refuses joining one’s own game, a taken one, and one addressed to someone else', async () => {
    const a = await member('Opener');
    const b = await member('Joiner');
    const c = await member('Latecomer');
    const own = await a.api.openGame('black');
    await rejects(a.api.joinGame(own), 'own_game');
    await b.api.joinGame(own);
    await rejects(c.api.joinGame(own), 'game_not_open');
    const asked = await a.api.openGame('white', b.id);
    await rejects(c.api.joinGame(asked), 'not_invited');
    await rejects(a.api.cancelGame(own), 'game_not_open');
  });

  it('checks every placement: turn, number, seat, point, and placing before moving', async () => {
    const { game, white, black } = await playing();
    const outsider = await member('Outsider');
    await rejects(black.api.play(game, 1, place('a7')), 'not_your_turn');
    await rejects(white.api.play(game, 2, place('a7')), 'out_of_sync');
    await rejects(outsider.api.play(game, 1, place('a7')), 'not_your_game');
    await rejects(white.api.play(game, 1, { kind: 'place', to: 24 }), 'bad_point');
    await rejects(white.api.play(game, 1, move('a7', 'a4')), 'must_place');
    await white.api.play(game, 1, place('a7'));
    await rejects(black.api.play(game, 2, place('a7')), 'occupied');
  });

  it('asks a mill for a removal, protects pieces in mills, and refuses a removal without one', async () => {
    const { game, white, black } = await playing();
    await setPosition(game, ['a7', 'd7', 'a1', 'd1', 'g1'], ['b6', 'd6', 'f6', 'g4'], { inHand: [1, 1] });
    // a1-d1-g1 is White's; Black's b6-d6-f6 is a mill, so only g4 may go.
    await rejects(white.api.play(game, 1, place('g7')), 'remove_required');
    await rejects(white.api.play(game, 1, place('c5', 'g4')), 'no_mill');
    await rejects(white.api.play(game, 1, place('g7', 'd6')), 'cannot_remove');
    await rejects(white.api.play(game, 1, place('g7', 'a1')), 'cannot_remove');
    await white.api.play(game, 1, place('g7', 'g4'));
    const { events } = await black.api.loadGame(game);
    assert.deepEqual(events[0].event, { kind: 'place', color: 'white', to: P('g7'), remove: P('g4') });
  });

  it('moves along the lines only, and flies with three pieces', async () => {
    const { game, white, black } = await playing();
    await setPosition(game, ['a7', 'd2', 'g1', 'b4'], ['d7', 'f4', 'b2']);
    await rejects(white.api.play(game, 1, place('c5')), 'must_move');
    await rejects(white.api.play(game, 1, move('d7', 'd6')), 'not_yours');
    await rejects(white.api.play(game, 1, move('a7', 'a1')), 'not_adjacent');
    await white.api.play(game, 1, move('a7', 'a4'));
    // Black has three pieces: it flies.
    await black.api.play(game, 2, move('d7', 'e3'));
  });

  it('ends the game when a player is blocked, or left with two pieces', async () => {
    const blocked = await playing();
    await setPosition(blocked.game, ['a4', 'g7', 'd6', 'f4', 'd2'], ['a7', 'd7', 'g1', 'g4']);
    await blocked.white.api.play(blocked.game, 1, move('d2', 'd1'));
    const { game: b } = await blocked.black.api.loadGame(blocked.game);
    assert.equal(b.status, 'over');
    assert.deepEqual(b.result, { winner: 'white', reason: 'blocked' });
    await rejects(blocked.black.api.play(blocked.game, 2, move('a7', 'a4')), 'game_not_running');

    const pieces = await playing();
    await setPosition(pieces.game, ['a1', 'g1', 'd2', 'f4'], ['b6', 'd6', 'a7']);
    await pieces.white.api.play(pieces.game, 1, move('d2', 'd1', 'a7'));
    assert.deepEqual((await pieces.black.api.loadGame(pieces.game)).game.result, { winner: 'white', reason: 'pieces' });
  });

  it('draws at the fiftieth move without a mill', async () => {
    const { game, white, black } = await playing();
    await setPosition(game, ['a7', 'd7', 'g1'], ['b2', 'd1', 'f6'], { quiet: 49 });
    await white.api.play(game, 1, move('a7', 'a4'));
    assert.deepEqual((await black.api.loadGame(game)).game.result, { winner: null, reason: 'draw' });
  });

  for (const seed of [0, 100]) {
    it(`agrees with the rules on the phone over a whole game (bot against bot, seed ${seed})`, async () => {
      const { game, white, black } = await playing();
      let local = newGame();
      for (let n = 1; !local.result; n++) {
        const turn = botTurn(local, seed + n - 1);
        await (local.toPlay === 'white' ? white : black).api.play(game, n, turn);
        const r = play(local, turn);
        assert.ok(r.ok);
        local = r.state;
      }
      const { game: row, events } = await white.api.loadGame(game);
      assert.equal(row.status, 'over');
      assert.deepEqual(row.result, local.result);
      assert.deepEqual(replay(events.map((e) => e.event as Move)).board, local.board);
    });
  }

  it('a resignation gives the other player the game', async () => {
    const { game, white, black } = await playing();
    await white.api.play(game, 1, place('a7'));
    await white.api.resign(game, 2);
    const { game: row, events } = await black.api.loadGame(game);
    assert.deepEqual(row.result, { winner: 'black', reason: 'resignation' });
    assert.deepEqual(events.at(-1)?.event, { kind: 'resign', color: 'white' });
  });

  it('phones write only through the functions', async () => {
    const { game, white } = await playing();
    const direct = await white.db.from('games').update({ status: 'over' }).eq('id', game).select();
    assert.ok(direct.error || !direct.data?.length, 'a phone cannot change a game row');
    const event = await white.db.from('game_events').insert({ game_id: game, n: 1, player: white.id, event: {} });
    assert.ok(event.error, 'a phone cannot add an event');
  });
});

describe('Mill notifications', () => {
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
      await sql.query(`insert into ${GAME_SCHEMA}.games (rules_version, white, created_by, invited) values (1, $1, $1, $2)`, [a.id, b.id]);
    });
    assert.equal(requests.length, 1);
    assert.deepEqual(
      { ...(requests[0] as object), id: undefined },
      { game: 'mill', id: undefined, kind: 'invitation', player: b.id, from: a.id, args: {} },
    );

    const { game, white, black } = await playing();
    const turns = await queued(async (sql) => {
      await sql.query(`update ${GAME_SCHEMA}.games set move_count = 1, to_play = 'black' where id = $1`, [game]);
      await sql.query(`update ${GAME_SCHEMA}.games set move_count = 2, status = 'over' where id = $1`, [game]);
    });
    assert.deepEqual(turns, [{ game: 'mill', id: game, kind: 'turn', player: black.id, from: white.id, args: {} }]);
  });
});
