/**
 * Checkers online games against the local Supabase stack: opening and joining, the server's checks on
 * every turn (whose piece, how men and kings move, compulsory jumps, finishing a multi-jump, stopping
 * on crowning, each piece jumped once), the result it decides (the same as the rules on the phone), and
 * the calls to `shoutan-push`.
 */
import { emailSession } from '../../scripts/lib/test-identity';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import pg from 'pg';
import { ApiError } from '../../src/net/api';
import { CheckersApi, moveOf } from '../../src/games/checkers/online/api';
import { botTurn } from '../../src/games/checkers/rules/bot';
import { GAMES } from '../../src/games/checkers/rules/__tests__/games/games';
import { playNumbers } from '../../src/games/checkers/rules/__tests__/helpers';
import {
  KING,
  EMPTY,
  WHITE,
  fromFen,
  kindOf,
  newGame,
  play,
  positionKey,
  replay,
  squareFromName,
  type Turn,
} from '../../src/games/checkers/rules/rules';

const url = process.env.SUPABASE_URL!;
const SCHEMA = process.env.SUPABASE_SCHEMA ?? 'shoutan_app';
const GAME_SCHEMA = process.env.SUPABASE_CHECKERS_SCHEMA ?? 'shoutan_app_checkers';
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
  const api = new CheckersApi(db, SCHEMA, undefined, GAME_SCHEMA);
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

/** A turn written as its squares in standard numbering, such as `9-18-27`. */
const path = (squares: string): Turn => ({ path: squares.split('-').map(squareFromName) });

/** Plays turns such as "11-15" in turn through the server, from event `n`, the side to move first. */
async function turns(g: Game, list: string, n = 1, black = true) {
  for (const t of list.split(' ')) {
    await (black ? g.black : g.white).api.play(g.game, n++, path(t));
    black = !black;
  }
}

/** The server's board text for a position: '.' empty, 'b'/'B' Black's man and king, 'w'/'W' White's. */
const boardText = (board: readonly number[]) =>
  board
    .map((p) => {
      if (p === EMPTY) return '.';
      const letter = p & WHITE ? 'w' : 'b';
      return kindOf(p) === KING ? letter.toUpperCase() : letter;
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
async function setPosition(game: string, fen: string, quiet = 0) {
  const p = fromFen(fen);
  await sql(`update ${GAME_SCHEMA}.games set board = $2, to_play = $3, quiet = $4, fresh_from = 0, move_count = 0 where id = $1`, [
    game,
    boardText(p.board),
    p.toPlay,
    quiet,
  ]);
}

const rowOf = async (g: Game) => (await g.black.api.loadGame(g.game)).game;
const boardOf = async (g: Game) =>
  (await sql<{ board: string }>(`select board from ${GAME_SCHEMA}.games where id = $1`, [g.game]))[0].board;

after(() => Promise.all(clients.map((c) => c.removeAllChannels())));

describe('Checkers games', () => {
  it('a member opens a game, another joins it, and both see it', async () => {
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

  it('checks every turn: turn, number, seat, squares, whose piece, and how it moves', async () => {
    const g = await playing();
    const outsider = await member('Outsider');
    await rejects(g.white.api.play(g.game, 1, path('22-18')), 'not_your_turn');
    await rejects(g.black.api.play(g.game, 2, path('11-15')), 'out_of_sync');
    await rejects(outsider.api.play(g.game, 1, path('11-15')), 'not_your_game');
    await rejects(g.black.api.play(g.game, 1, { path: [10, 32] }), 'bad_square');
    await rejects(g.black.api.play(g.game, 1, { path: [10] }), 'bad_square');
    await rejects(g.black.api.play(g.game, 1, path('22-18')), 'not_yours');
    await rejects(g.black.api.play(g.game, 1, path('15-19')), 'not_yours');
    for (const t of [
      '11-16-20', // a step is one square
      '7-11', // onto a piece
      '11-18', // a jump needs a piece between
      '9-5', // a man doesn't step back
      '12-15', // nor sideways
    ])
      await rejects(g.black.api.play(g.game, 1, path(t)), 'illegal');
    await turns(g, '11-15 23-18 10-14 18-11 8-15');
    const { events } = await g.white.api.loadGame(g.game);
    assert.deepEqual(
      events.map((e) => moveOf(e.event)),
      [
        { color: 'black', ...path('11-15') },
        { color: 'white', ...path('23-18') },
        { color: 'black', ...path('10-14') },
        { color: 'white', ...path('18-11') },
        { color: 'black', ...path('8-15') },
      ],
    );
  });

  it('makes a player jump when they can, lets them choose which, and makes them finish', async () => {
    const g = await playing();
    await setPosition(g.game, 'B:W14,16,23:B9,11');
    await rejects(g.black.api.play(g.game, 1, path('11-15')), 'illegal');
    await rejects(g.black.api.play(g.game, 1, path('9-18')), 'illegal');
    await g.black.api.play(g.game, 1, path('11-20'));
    const other = await playing();
    await setPosition(other.game, 'B:W14,16,23:B9,11');
    await other.black.api.play(other.game, 1, path('9-18-27'));
    assert.equal(await boardOf(other), boardText(fromFen('W:W16:B11,27').board));
  });

  it('lets a man jump only forward and a king either way, each piece once', async () => {
    const man = await playing();
    await setPosition(man.game, 'B:W14:B18');
    await rejects(man.black.api.play(man.game, 1, path('18-9')), 'illegal');
    await man.black.api.play(man.game, 1, path('18-22'));
    const king = await playing();
    await setPosition(king.game, 'B:W14,15,22,23,32:BK10');
    await rejects(king.black.api.play(king.game, 1, path('10-19-26-17')), 'illegal');
    await rejects(king.black.api.play(king.game, 1, path('10-19-26-17-10-19')), 'illegal');
    await king.black.api.play(king.game, 1, path('10-19-26-17-10'));
    assert.equal(await boardOf(king), boardText(fromFen('W:W32:BK10').board));
  });

  it('crowns a man on the far row, and a jump that crowns ends the turn', async () => {
    const g = await playing();
    await setPosition(g.game, 'B:W26,27:B22');
    await rejects(g.black.api.play(g.game, 1, path('22-31-24')), 'illegal');
    await g.black.api.play(g.game, 1, path('22-31'));
    assert.equal(await boardOf(g), boardText(fromFen('W:W27:BK31').board));
  });

  it('ends when the other player has no pieces, or none that can move, and refuses moves after the end', async () => {
    const captured = await playing();
    await setPosition(captured.game, 'B:W14:B9');
    await captured.black.api.play(captured.game, 1, path('9-18'));
    assert.deepEqual((await rowOf(captured)).result, { winner: 'black', reason: 'captured' });
    assert.equal((await rowOf(captured)).status, 'over');
    await rejects(captured.white.api.play(captured.game, 2, path('1-5')), 'game_not_running');

    const blocked = await playing();
    await setPosition(blocked.game, 'W:W21,32:B28');
    await blocked.white.api.play(blocked.game, 1, path('21-17'));
    assert.deepEqual((await rowOf(blocked)).result, { winner: 'white', reason: 'blocked' });
  });

  it('draws by a third repetition and by forty moves each with no jump and no man moved', async () => {
    // Chinook–Tinsley, London 1992, game 5: the masters played on past a third repetition.
    const repeated = GAMES.find((x) => x.repetition)!;
    const moves = playNumbers(newGame(), repeated.moves.split(' ').slice(0, repeated.repetition).join(' ')).moves;
    const g = await playing();
    for (const [i, m] of moves.entries()) {
      await (i % 2 === 0 ? g.black : g.white).api.play(g.game, i + 1, { path: 'path' in m ? m.path : [] });
      if (i === moves.length - 2) assert.equal((await rowOf(g)).result, null);
    }
    assert.deepEqual((await rowOf(g)).result, { winner: null, reason: 'repetition' });

    const quiet = await playing();
    await setPosition(quiet.game, 'B:WK32:BK1', 79);
    await quiet.black.api.play(quiet.game, 1, path('1-6'));
    assert.deepEqual((await rowOf(quiet)).result, { winner: null, reason: 'moveLimit' });

    const lastJump = await playing();
    await setPosition(lastJump.game, 'B:W14:BK10', 79);
    await lastJump.black.api.play(lastJump.game, 1, path('10-17'));
    assert.deepEqual((await rowOf(lastJump)).result, { winner: 'black', reason: 'captured' });
  });

  // Seeds whose games end in each way a game between bots ends by itself, at this budget.
  for (const [seed, end] of [
    [93, 'captured'],
    [71, 'blocked'],
    [109, 'repetition'],
    [104, 'moveLimit'],
  ] as const) {
    it(`agrees with the rules on the phone over a whole game (bot against bot, seed ${seed}, ${end})`, async () => {
      const g = await playing();
      let local = newGame();
      for (let n = 1; !local.result && n <= 800; n++) {
        const turn = botTurn(local, seed * 1000 + n, 400);
        await (local.toPlay === 'black' ? g.black : g.white).api.play(g.game, n, turn);
        const r = play(local, turn);
        assert.ok(r.ok);
        local = r.state;
      }
      const { game: row, events } = await g.black.api.loadGame(g.game);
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
    await turns(g, '11-15');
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

describe('Checkers notifications', () => {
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
      await c.query(`insert into ${GAME_SCHEMA}.games (rules_version, black, created_by, invited) values (1, $1, $1, $2)`, [a.id, b.id]);
    });
    assert.equal(requests.length, 1);
    assert.deepEqual(
      { ...(requests[0] as object), id: undefined },
      { game: 'checkers', id: undefined, kind: 'invitation', player: b.id, from: a.id, args: {} },
    );

    const { game, black, white } = await playing();
    const turnsQueued = await queued(async (c) => {
      await c.query(`update ${GAME_SCHEMA}.games set move_count = 1, to_play = 'white' where id = $1`, [game]);
      await c.query(`update ${GAME_SCHEMA}.games set move_count = 2, status = 'over' where id = $1`, [game]);
    });
    assert.deepEqual(turnsQueued, [{ game: 'checkers', id: game, kind: 'turn', player: white.id, from: black.id, args: {} }]);
  });
});
