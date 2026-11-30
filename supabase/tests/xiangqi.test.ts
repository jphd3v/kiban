/**
 * Xiangqi online games against the local Supabase stack: opening and joining, the server's checks on
 * every move (the palace, blocked horses and elephants, cannon screens, the facing generals), the
 * result it decides (the same as the rules on the phone, perpetual check included), and the calls to
 * `shoutan-push`.
 */
import { emailSession } from '../../scripts/lib/test-identity';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import pg from 'pg';
import { ApiError } from '../../src/net/api';
import { XiangqiApi, moveOf } from '../../src/games/xiangqi/online/api';
import { botTurn } from '../../src/games/xiangqi/rules/bot';
import {
  BLACK,
  EMPTY,
  fromFen,
  kindOf,
  newGame,
  play,
  pointFromName,
  positionKey,
  replay,
  type Turn,
} from '../../src/games/xiangqi/rules/rules';

const url = process.env.SUPABASE_URL!;
const SCHEMA = process.env.SUPABASE_SCHEMA ?? 'shoutan_app';
const GAME_SCHEMA = process.env.SUPABASE_XIANGQI_SCHEMA ?? 'shoutan_app_xiangqi';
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
  const api = new XiangqiApi(db, SCHEMA, undefined, GAME_SCHEMA);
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

/** A running game: `red` opened it, `black` joined. */
async function playing() {
  const red = await member('Red');
  const black = await member('Black');
  const game = await red.api.openGame('red');
  await black.api.joinGame(game);
  return { game, red, black };
}
type Game = Awaited<ReturnType<typeof playing>>;

const P = pointFromName;
const mv = (from: string, to: string): Turn => ({ from: P(from), to: P(to) });

/** Plays moves given as "h2e2" in turn through the server, from event `n`, the side to move first. */
async function moves(g: Game, list: string, n = 1, red = true) {
  for (const m of list.split(' ')) {
    await (red ? g.red : g.black).api.play(g.game, n++, mv(m.slice(0, 2), m.slice(2, 4)));
    red = !red;
  }
}

/** The server's board text for a position: '.' empty, UCCI letters for pieces, a0 first. */
const boardText = (board: readonly number[]) =>
  board
    .map((p) => {
      if (p === EMPTY) return '.';
      const letter = 'pabnrck'[kindOf(p) - 1];
      return p & BLACK ? letter : letter.toUpperCase();
    })
    .join('');

async function sql<T>(text: string, values: unknown[]): Promise<T[]> {
  const c = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
  await c.connect();
  try {
    return (await c.query(text, values)).rows as T[];
  } finally {
    await c.end();
  }
}

/** Sets a running game's position from FEN directly, as only the database's owner can. */
async function setPosition(game: string, fen: string) {
  const p = fromFen(fen);
  await sql(`update ${GAME_SCHEMA}.games set board = $2, to_play = $3, halfmoves = $4, fresh_from = 0, move_count = 0 where id = $1`, [
    game,
    boardText(p.board),
    p.toPlay,
    p.halfmoves,
  ]);
}

const rowOf = async (g: Game) => (await g.red.api.loadGame(g.game)).game;
const boardOf = async (g: Game) =>
  (await sql<{ board: string }>(`select board from ${GAME_SCHEMA}.games where id = $1`, [g.game]))[0].board;

after(() => Promise.all(clients.map((c) => c.removeAllChannels())));

describe('Xiangqi games', () => {
  it('a member opens a game, another joins it, and both see it', async () => {
    const { game, red, black } = await playing();
    const row = (await red.api.listGames(red.id)).find((g) => g.id === game);
    assert.equal(row?.status, 'playing');
    assert.equal(row?.red, red.id);
    assert.equal(row?.black, black.id);
    assert.equal(row?.to_play, 'red');
    assert.ok((await black.api.listGames(black.id)).some((g) => g.id === game));
    assert.equal(await boardOf({ game, red, black }), boardText(newGame().board));
  });

  it('refuses joining one’s own game, a taken one, and one addressed to someone else', async () => {
    const a = await member('Opener');
    const b = await member('Joiner');
    const c = await member('Latecomer');
    const own = await a.api.openGame('black');
    await rejects(a.api.joinGame(own), 'own_game');
    await b.api.joinGame(own);
    await rejects(c.api.joinGame(own), 'game_not_open');
    const asked = await a.api.openGame('red', b.id);
    await rejects(c.api.joinGame(asked), 'not_invited');
    await rejects(a.api.cancelGame(own), 'game_not_open');
    await rejects(a.api.openGame('white' as never), 'bad_color');
  });

  it('checks every move: turn, number, seat, points, whose piece, and how it moves', async () => {
    const g = await playing();
    const outsider = await member('Outsider');
    await rejects(g.black.api.play(g.game, 1, mv('h9', 'g7')), 'not_your_turn');
    await rejects(g.red.api.play(g.game, 2, mv('h2', 'e2')), 'out_of_sync');
    await rejects(outsider.api.play(g.game, 1, mv('h2', 'e2')), 'not_your_game');
    await rejects(g.red.api.play(g.game, 1, { from: 7, to: 90 }), 'bad_point');
    await rejects(g.red.api.play(g.game, 1, mv('h9', 'g7')), 'not_yours');
    await rejects(g.red.api.play(g.game, 1, mv('e5', 'e6')), 'not_yours');
    for (const [from, to] of [
      ['h0', 'h2'], // a horse moves one along and one diagonally
      ['c0', 'e3'], // an elephant moves exactly two diagonally
      ['d0', 'd1'], // an advisor moves diagonally
      ['e0', 'e2'], // the general moves one point
      ['a3', 'b3'], // a soldier steps sideways only across the river
      ['a0', 'a4'], // a chariot is blocked by its own soldier
      ['b2', 'b8'], // a cannon slides only to a free point, past none
      ['b2', 'b7'], // and takes only over exactly one screen
    ])
      await rejects(g.red.api.play(g.game, 1, mv(from, to)), 'illegal');
    await moves(g, 'h2e2 h9g7 b2b9');
    const { events } = await g.black.api.loadGame(g.game);
    assert.deepEqual(
      events.map((e) => moveOf(e.event)),
      [
        { color: 'red', ...mv('h2', 'e2') },
        { color: 'black', ...mv('h9', 'g7') },
        { color: 'red', ...mv('b2', 'b9') },
      ],
    );
  });

  it('blocks a horse at its leg and an elephant at its eye, and keeps elephants and the palace pieces home', async () => {
    const g = await playing();
    await setPosition(g.game, '3k5/9/9/9/4P4/4N4/3P5/4B4/4A4/5K3 w - - 0 1');
    await rejects(g.red.api.play(g.game, 1, mv('e4', 'd6')), 'illegal');
    await rejects(g.red.api.play(g.game, 1, mv('e2', 'c4')), 'illegal');
    await rejects(g.red.api.play(g.game, 1, mv('e1', 'e0')), 'illegal');
    await rejects(g.red.api.play(g.game, 1, mv('f0', 'g0')), 'illegal');
    const river = await playing();
    await setPosition(river.game, '3k5/9/9/9/9/2B6/9/9/9/5K3 w - - 0 1');
    await rejects(river.red.api.play(river.game, 1, mv('c4', 'e6')), 'illegal');
    await river.red.api.play(river.game, 1, mv('c4', 'e2'));
  });

  it('allows only moves that leave the general safe, and never the generals facing', async () => {
    const facing = await playing();
    await setPosition(facing.game, '4k4/9/9/9/4N4/9/9/9/9/4K4 w - - 0 1');
    await rejects(facing.red.api.play(facing.game, 1, mv('e5', 'c6')), 'illegal');
    const step = await playing();
    await setPosition(step.game, '3k5/9/9/9/9/9/9/9/9/4K4 w - - 0 1');
    await rejects(step.red.api.play(step.game, 1, mv('e0', 'd0')), 'illegal');
    const checked = await playing();
    await setPosition(checked.game, '3k5/9/9/9/4r4/9/9/9/9/2N1K4 w - - 0 1');
    await rejects(checked.red.api.play(checked.game, 1, mv('c0', 'd2')), 'illegal');
    await rejects(checked.red.api.play(checked.game, 1, mv('e0', 'e1')), 'illegal');
    await checked.red.api.play(checked.game, 1, mv('c0', 'e1'));
  });

  it('ends when the other player has no move, in check or not, and refuses moves after the end', async () => {
    const mate = await playing();
    await setPosition(mate.game, '4k4/R8/9/9/9/9/9/9/7R1/3K5 w - - 0 1');
    await mate.red.api.play(mate.game, 1, mv('h1', 'h9'));
    assert.deepEqual((await rowOf(mate)).result, { winner: 'red', reason: 'checkmate' });
    assert.equal((await rowOf(mate)).status, 'over');
    await rejects(mate.black.api.play(mate.game, 2, mv('e9', 'e8')), 'game_not_running');

    const stalemate = await playing();
    await setPosition(stalemate.game, '4k4/9/4P4/9/9/9/9/9/6R2/3K5 w - - 0 1');
    await stalemate.red.api.play(stalemate.game, 1, mv('g1', 'f1'));
    assert.deepEqual((await rowOf(stalemate)).result, { winner: 'red', reason: 'stalemate' });
  });

  it('draws by too little material, a third repetition and the sixty-move rule', async () => {
    const material = await playing();
    await setPosition(material.game, '4k4/9/9/9/9/9/9/9/3p5/2BK5 w - - 0 1');
    await material.red.api.play(material.game, 1, mv('d0', 'd1'));
    assert.deepEqual((await rowOf(material)).result, { winner: null, reason: 'material' });

    const repetition = await playing();
    await moves(repetition, 'h0g2 h9g7 g2h0 g7h9 h0g2 h9g7 g2h0');
    assert.equal((await rowOf(repetition)).result, null);
    await moves(repetition, 'g7h9', 8, false);
    assert.deepEqual((await rowOf(repetition)).result, { winner: null, reason: 'repetition' });

    const quiet = await playing();
    await setPosition(quiet.game, '3k5/9/9/9/9/9/9/9/9/R3K4 w - - 119 80');
    await quiet.red.api.play(quiet.game, 1, mv('a0', 'a1'));
    assert.deepEqual((await rowOf(quiet)).result, { winner: null, reason: 'moveLimit' });

    const lastMate = await playing();
    await setPosition(lastMate.game, '4k4/R8/9/9/9/9/9/9/7R1/3K5 w - - 119 80');
    await lastMate.red.api.play(lastMate.game, 1, mv('h1', 'h9'));
    assert.deepEqual((await rowOf(lastMate)).result, { winner: 'red', reason: 'checkmate' });
  });

  it('counts repetitions afresh after a soldier steps forward', async () => {
    const g = await playing();
    await moves(g, 'h0g2 h9g7 g2h0 g7h9 c3c4 c6c5 h0g2 h9g7 g2h0 g7h9');
    assert.equal((await rowOf(g)).result, null);
  });

  it('gives the game to the player checked again and again, as the phone does', async () => {
    const g = await playing();
    await setPosition(g.game, '5k3/9/R8/9/7rr/9/9/9/9/3K5 w - - 0 1');
    await moves(g, 'a7a9 f9f8 a9a8 f8f9 a8a9 f9f8 a9a8 f8f9');
    assert.equal((await rowOf(g)).result, null);
    await moves(g, 'a8a9', 9);
    assert.deepEqual((await rowOf(g)).result, { winner: 'black', reason: 'perpetualCheck' });
  });

  // Seeds whose games end in each way a game between bots ends by itself, at this budget.
  for (const [seed, end] of [
    [39, 'checkmate'],
    [5, 'stalemate'],
    [22, 'repetition'],
    [16, 'moveLimit'],
    [59, 'material'],
  ] as const) {
    it(`agrees with the rules on the phone over a whole game (bot against bot, seed ${seed}, ${end})`, async () => {
      const g = await playing();
      let local = newGame();
      for (let n = 1; !local.result && n <= 800; n++) {
        const turn = botTurn(local, seed * 1000 + n, 400);
        await (local.toPlay === 'red' ? g.red : g.black).api.play(g.game, n, turn);
        const r = play(local, turn);
        assert.ok(r.ok);
        local = r.state;
      }
      const { game: row, events } = await g.red.api.loadGame(g.game);
      assert.equal(local.result?.reason, end);
      assert.deepEqual(row.result, local.result);
      assert.equal(row.status, 'over');
      assert.equal(await boardOf(g), boardText(local.board));
      assert.equal(replay(events.map((e) => moveOf(e.event))).toPlay, local.toPlay);
      const positions = await sql<{ position: string }>(`select position from ${GAME_SCHEMA}.game_events where game_id = $1 order by n`, [
        g.game,
      ]);
      assert.equal(positions.at(-1)?.position, positionKey(local));
    });
  }

  it('a resignation gives the other player the game', async () => {
    const g = await playing();
    await moves(g, 'h2e2');
    await g.red.api.resign(g.game, 2);
    const { game: row, events } = await g.black.api.loadGame(g.game);
    assert.deepEqual(row.result, { winner: 'black', reason: 'resignation' });
    assert.deepEqual(events.at(-1)?.event, { kind: 'resign', color: 'red' });
  });

  it('phones write only through the functions', async () => {
    const { game, red } = await playing();
    const direct = await red.db.from('games').update({ status: 'over' }).eq('id', game).select();
    assert.ok(direct.error || !direct.data?.length, 'a phone cannot change a game row');
    const event = await red.db.from('game_events').insert({ game_id: game, n: 1, player: red.id, event: {} });
    assert.ok(event.error, 'a phone cannot add an event');
  });
});

describe('Xiangqi notifications', () => {
  /** Runs `body` in a rolled-back transaction with pg_net installed; returns the requests it queued. */
  async function queued(body: (c: pg.Client) => Promise<void>) {
    const c = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
    await c.connect();
    try {
      await c.query('begin');
      await c.query('create extension if not exists pg_net');
      await c.query(
        `insert into ${SCHEMA}.settings (key, value) values ('push_url', 'http://127.0.0.1:9/shoutan-push'), ('push_secret', 's')
           on conflict (key) do update set value = excluded.value`,
      );
      await body(c);
      const r = await c.query(`select convert_from(body, 'utf8')::jsonb as body from net.http_request_queue order by id`);
      return r.rows.map((row: { body: unknown }) => row.body);
    } finally {
      await c.query('rollback');
      await c.end();
    }
  }

  it('tells the invited member, and the player whose turn it becomes', async () => {
    const a = await member('Asker');
    const b = await member('Asked');
    const requests = await queued(async (c) => {
      await c.query(`insert into ${GAME_SCHEMA}.games (rules_version, red, created_by, invited) values (1, $1, $1, $2)`, [a.id, b.id]);
    });
    assert.equal(requests.length, 1);
    assert.deepEqual(
      { ...(requests[0] as object), id: undefined },
      { game: 'xiangqi', id: undefined, kind: 'invitation', player: b.id, from: a.id, args: {} },
    );

    const { game, red, black } = await playing();
    const turns = await queued(async (c) => {
      await c.query(`update ${GAME_SCHEMA}.games set move_count = 1, to_play = 'black' where id = $1`, [game]);
      await c.query(`update ${GAME_SCHEMA}.games set move_count = 2, status = 'over' where id = $1`, [game]);
    });
    assert.deepEqual(turns, [{ game: 'xiangqi', id: game, kind: 'turn', player: black.id, from: red.id, args: {} }]);
  });
});
