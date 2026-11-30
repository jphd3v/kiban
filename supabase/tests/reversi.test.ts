/**
 * Reversi online games against the local Supabase stack: opening and joining, the server's checks on
 * every move (whose turn, the square, that it turns something over), the discs it turns, the passes
 * and the result it decides (the same as the rules on the phone, over real games and bot games), and
 * the calls to `shoutan-push`.
 */
import { emailSession } from '../../scripts/lib/test-identity';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import pg from 'pg';
import { ApiError } from '../../src/net/api';
import { ReversiApi, moveOf } from '../../src/games/reversi/online/api';
import { botMove } from '../../src/games/reversi/rules/bot';
import { GAMES } from '../../src/games/reversi/rules/__tests__/games/games';
import { BLACK, EMPTY, fromText, newGame, play, replay, squareFromName, type GameState } from '../../src/games/reversi/rules/rules';

const url = process.env.SUPABASE_URL!;
const SCHEMA = process.env.SUPABASE_SCHEMA ?? 'shoutan_app';
const GAME_SCHEMA = process.env.SUPABASE_REVERSI_SCHEMA ?? 'shoutan_app_reversi';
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
  const api = new ReversiApi(db, SCHEMA, undefined, GAME_SCHEMA);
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
type Game = Awaited<ReturnType<typeof playing>>;

const S = squareFromName;

/** The server's board text for a position: '.' empty, 'b' and 'w' the discs. */
const boardText = (board: readonly number[]) => board.map((d) => (d === EMPTY ? '.' : d === BLACK ? 'b' : 'w')).join('');

async function sql<T>(text: string, values: unknown[]): Promise<T[]> {
  const c = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
  await c.connect();
  try {
    return (await c.query(text, values)).rows as T[];
  } finally {
    await c.end();
  }
}

/** Sets a running game's position directly, as only the database's owner can. */
async function setPosition(game: string, p: GameState) {
  await sql(`update ${GAME_SCHEMA}.games set board = $2, to_play = $3, move_count = 0 where id = $1`, [game, boardText(p.board), p.toPlay]);
}

/** A position from rows written top to bottom, X for Black and O for White. */
const position = (rows: string[], toPlay: 'X' | 'O' = 'X') => fromText(rows.join('').replace(/\./g, '-') + ' ' + toPlay);

const rowOf = async (g: Game) => (await g.black.api.loadGame(g.game)).game;
const boardOf = async (g: Game) =>
  (await sql<{ board: string }>(`select board from ${GAME_SCHEMA}.games where id = $1`, [g.game]))[0].board;

/** Plays `moves` through the server from the start, each by the side the rules say is to move, checking the turn after each. */
async function playThrough(g: Game, squares: readonly number[]): Promise<GameState> {
  let local = newGame();
  for (const [i, square] of squares.entries()) {
    await (local.toPlay === 'black' ? g.black : g.white).api.play(g.game, i + 1, square);
    const r = play(local, square);
    assert.ok(r.ok);
    local = r.state;
    if (!local.result) assert.equal((await rowOf(g)).to_play, local.toPlay, `to play after move ${i + 1}`);
  }
  return local;
}

after(() => Promise.all(clients.map((c) => c.removeAllChannels())));

describe('Reversi games', () => {
  it('a member opens a game, another joins it, and both see it from the cross', async () => {
    const { game, black, white } = await playing();
    const row = (await black.api.listGames(black.id)).find((g) => g.id === game);
    assert.equal(row?.status, 'playing');
    assert.equal(row?.black, black.id);
    assert.equal(row?.white, white.id);
    assert.equal(row?.to_play, 'black');
    assert.ok((await white.api.listGames(white.id)).some((g) => g.id === game));
    assert.equal(await boardOf({ game, black, white }), boardText(newGame().board));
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
    await rejects(a.api.cancelGame(own), 'game_not_open');
    await rejects(a.api.openGame('red' as never), 'bad_color');
  });

  it('checks every move: turn, number, seat, square, and that it turns a disc over', async () => {
    const g = await playing();
    const outsider = await member('Outsider');
    await rejects(g.white.api.play(g.game, 1, S('f4')), 'not_your_turn');
    await rejects(g.black.api.play(g.game, 2, S('f5')), 'out_of_sync');
    await rejects(outsider.api.play(g.game, 1, S('f5')), 'not_your_game');
    await rejects(g.black.api.play(g.game, 1, 64), 'bad_square');
    await rejects(g.black.api.play(g.game, 1, -1), 'bad_square');
    await rejects(g.black.api.play(g.game, 1, S('d4')), 'illegal');
    await rejects(g.black.api.play(g.game, 1, S('a1')), 'illegal');
    await rejects(g.black.api.play(g.game, 1, S('f4')), 'illegal');
    const local = await playThrough(g, ['f5', 'd6', 'c3'].map(S));
    assert.equal(await boardOf(g), boardText(local.board));
    const { events } = await g.white.api.loadGame(g.game);
    assert.deepEqual(
      events.map((e) => moveOf(e.event)),
      [
        { color: 'black', square: S('f5') },
        { color: 'white', square: S('d6') },
        { color: 'black', square: S('c3') },
      ],
    );
  });

  it('turns over the discs closed in, in all eight directions at once', async () => {
    const g = await playing();
    const ring = position(['........', '.X.X.X..', '..OOO...', '.XO.OX..', '..OOO...', '.X.X.X..', '........', '........']);
    await setPosition(g.game, ring);
    await g.black.api.play(g.game, 1, S('d4'));
    const r = play(ring, S('d4'));
    assert.ok(r.ok);
    assert.equal(await boardOf(g), boardText(r.state.board));
  });

  it('passes a player with no move, so the other moves again, and ends when neither can, counting the empty squares for the winner', async () => {
    const g = await playing();
    const corners = position(['XO......', '........', '........', '........', '........', '........', '........', 'XO......']);
    await setPosition(g.game, corners);
    await g.black.api.play(g.game, 1, S('c1'));
    const passed = await rowOf(g);
    assert.equal(passed.to_play, 'black');
    assert.equal(passed.status, 'playing');
    await rejects(g.white.api.play(g.game, 2, S('c8')), 'not_your_turn');
    await g.black.api.play(g.game, 2, S('c8'));
    const end = await rowOf(g);
    assert.equal(end.status, 'over');
    assert.deepEqual(end.result, { winner: 'black', reason: 'count', black: 64, white: 0 });
    await rejects(g.white.api.play(g.game, 3, S('d1')), 'game_not_running');
  });

  // Real games, each ending its own way: passes in the middle, a square left empty, a draw.
  for (const name of ['Kraczyk', 'Wettergren', 'Takanashi']) {
    const record = GAMES.find((x) => x.name.startsWith(name))!;
    it(`agrees with the rules on the phone over ${record.name}, ${record.black}–${record.white}`, async () => {
      const g = await playing();
      const squares = record.transcript.match(/../g)!.map(S);
      const local = await playThrough(g, squares);
      const { game: row, events } = await g.black.api.loadGame(g.game);
      assert.deepEqual(row.result, local.result);
      assert.deepEqual(row.result, {
        winner: record.black === record.white ? null : record.black > record.white ? 'black' : 'white',
        reason: 'count',
        black: record.black,
        white: record.white,
      });
      assert.equal(await boardOf(g), boardText(local.board));
      assert.deepEqual(replay(events.map((e) => moveOf(e.event))).result, local.result);
    });
  }

  for (const seed of [1, 2]) {
    it(`agrees with the rules on the phone over a whole game (bot against bot, seed ${seed})`, async () => {
      const g = await playing();
      let local = newGame();
      const squares: number[] = [];
      while (!local.result) {
        const square = botMove(local, seed * 1000 + squares.length, 300);
        squares.push(square);
        const r = play(local, square);
        assert.ok(r.ok);
        local = r.state;
      }
      const played = await playThrough(g, squares);
      const row = await rowOf(g);
      assert.equal(row.status, 'over');
      assert.deepEqual(row.result, played.result);
      assert.equal(await boardOf(g), boardText(played.board));
    });
  }

  it('a resignation gives the other player the game', async () => {
    const g = await playing();
    await g.black.api.play(g.game, 1, S('f5'));
    await g.white.api.resign(g.game, 2);
    const { game: row, events } = await g.black.api.loadGame(g.game);
    assert.deepEqual(row.result, { winner: 'black', reason: 'resignation' });
    assert.deepEqual(events.at(-1)?.event, { kind: 'resign', color: 'white' });
  });

  it('phones write only through the functions', async () => {
    const { game, black } = await playing();
    const direct = await black.db.from('games').update({ status: 'over' }).eq('id', game).select();
    assert.ok(direct.error || !direct.data?.length, 'a phone cannot change a game row');
    const event = await black.db.from('game_events').insert({ game_id: game, n: 1, player: black.id, event: {} });
    assert.ok(event.error, 'a phone cannot add an event');
  });
});

describe('Reversi notifications', () => {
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

  it('tells the invited member, and the player whose turn it becomes, but no one when the other side passes', async () => {
    const a = await member('Asker');
    const b = await member('Asked');
    const requests = await queued(async (c) => {
      await c.query(`insert into ${GAME_SCHEMA}.games (rules_version, black, created_by, invited) values (1, $1, $1, $2)`, [a.id, b.id]);
    });
    assert.equal(requests.length, 1);
    assert.deepEqual(
      { ...(requests[0] as object), id: undefined },
      { game: 'reversi', id: undefined, kind: 'invitation', player: b.id, from: a.id, args: {} },
    );

    const { game, black, white } = await playing();
    const turnsQueued = await queued(async (c) => {
      await c.query(`update ${GAME_SCHEMA}.games set move_count = 1, to_play = 'white' where id = $1`, [game]);
      // White moves and Black must pass: the turn stays with White, who is looking at the game.
      await c.query(`update ${GAME_SCHEMA}.games set move_count = 2 where id = $1`, [game]);
      await c.query(`update ${GAME_SCHEMA}.games set move_count = 3, status = 'over' where id = $1`, [game]);
    });
    assert.deepEqual(turnsQueued, [{ game: 'reversi', id: game, kind: 'turn', player: white.id, from: black.id, args: {} }]);
  });
});
