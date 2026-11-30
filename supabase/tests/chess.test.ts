/**
 * Chess online games against the local Supabase stack: opening and joining, the server's checks on
 * every move (castling, en passant and promotion included), the result it decides (the same as the
 * rules on the phone), and the calls to `shoutan-push`.
 */
import { emailSession } from '../../scripts/lib/test-identity';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import pg from 'pg';
import { ApiError } from '../../src/net/api';
import { ChessApi, moveOf } from '../../src/games/chess/online/api';
import { botTurn } from '../../src/games/chess/rules/bot';
import {
  BLACK,
  EMPTY,
  fromFen,
  kindOf,
  newGame,
  play,
  positionKey,
  replay,
  squareFromName,
  type Promotion,
  type Turn,
} from '../../src/games/chess/rules/rules';

const url = process.env.SUPABASE_URL!;
const SCHEMA = process.env.SUPABASE_SCHEMA ?? 'shoutan_app';
const GAME_SCHEMA = process.env.SUPABASE_CHESS_SCHEMA ?? 'shoutan_app_chess';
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
  const api = new ChessApi(db, SCHEMA, undefined, GAME_SCHEMA);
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

const S = squareFromName;
const mv = (from: string, to: string, promotion?: Promotion): Turn => ({ from: S(from), to: S(to), ...(promotion && { promotion }) });

/** Plays moves given as "e2e4" or "a7a8q" in turn, White first, through the server from event `n`. */
async function moves(g: Awaited<ReturnType<typeof playing>>, list: string, n = 1) {
  for (const m of list.split(' ')) {
    const side = n % 2 === 1 ? g.white : g.black;
    await side.api.play(g.game, n++, mv(m.slice(0, 2), m.slice(2, 4), (m[4] as Promotion | undefined) ?? undefined));
  }
}

/** The server's board text for a position: '.' empty, FEN letters for pieces, a1 first. */
const boardText = (board: readonly number[]) =>
  board
    .map((p) => {
      if (p === EMPTY) return '.';
      const letter = 'pnbrqk'[kindOf(p) - 1];
      return p & BLACK ? letter : letter.toUpperCase();
    })
    .join('');

/** Sets a running game's position from FEN directly, as only the database's owner can. */
async function setPosition(game: string, fen: string) {
  const p = fromFen(fen);
  const castling = fen.split(' ')[2];
  const sql = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
  await sql.connect();
  try {
    await sql.query(
      `update ${GAME_SCHEMA}.games set board = $2, to_play = $3, castling = $4, en_passant = $5, halfmoves = $6, move_count = 0 where id = $1`,
      [game, boardText(p.board), p.toPlay, castling === '-' ? '' : castling, p.enPassant, p.halfmoves],
    );
  } finally {
    await sql.end();
  }
}

const rowOf = async (g: Awaited<ReturnType<typeof playing>>) => (await g.white.api.loadGame(g.game)).game;
const boardOf = async (g: Awaited<ReturnType<typeof playing>>) => {
  const sql = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
  await sql.connect();
  try {
    return (await sql.query(`select board, castling from ${GAME_SCHEMA}.games where id = $1`, [g.game])).rows[0] as {
      board: string;
      castling: string;
    };
  } finally {
    await sql.end();
  }
};
const at = (board: string, square: string) => board[S(square)];

after(() => Promise.all(clients.map((c) => c.removeAllChannels())));

describe('Chess games', () => {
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

  it('checks every move: turn, number, seat, squares, whose piece, and how it moves', async () => {
    const g = await playing();
    const outsider = await member('Outsider');
    await rejects(g.black.api.play(g.game, 1, mv('e7', 'e5')), 'not_your_turn');
    await rejects(g.white.api.play(g.game, 2, mv('e2', 'e4')), 'out_of_sync');
    await rejects(outsider.api.play(g.game, 1, mv('e2', 'e4')), 'not_your_game');
    await rejects(g.white.api.play(g.game, 1, { from: 12, to: 64 }), 'bad_square');
    await rejects(g.white.api.play(g.game, 1, mv('e7', 'e5')), 'not_yours');
    await rejects(g.white.api.play(g.game, 1, mv('e4', 'e5')), 'not_yours');
    await rejects(g.white.api.play(g.game, 1, mv('e2', 'e5')), 'illegal');
    await rejects(g.white.api.play(g.game, 1, mv('f1', 'c4')), 'illegal');
    await rejects(g.white.api.play(g.game, 1, mv('g1', 'e2')), 'illegal');
    await rejects(g.white.api.play(g.game, 1, mv('e2', 'e4', 'q')), 'cannot_promote');
    await moves(g, 'e2e4 e7e5 g1f3');
    const { events } = await g.black.api.loadGame(g.game);
    assert.deepEqual(
      events.map((e) => moveOf(e.event)),
      [
        { color: 'white', ...mv('e2', 'e4') },
        { color: 'black', ...mv('e7', 'e5') },
        { color: 'white', ...mv('g1', 'f3') },
      ],
    );
  });

  it('allows only moves that leave the king safe', async () => {
    const pinned = await playing();
    await setPosition(pinned.game, '4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1');
    await rejects(pinned.white.api.play(pinned.game, 1, mv('e2', 'c3')), 'illegal');
    await rejects(pinned.white.api.play(pinned.game, 1, mv('e1', 'e2')), 'illegal');
    const checked = await playing();
    await setPosition(checked.game, '4k3/8/8/8/8/8/8/R3K2r w Q - 0 1');
    await rejects(checked.white.api.play(checked.game, 1, mv('a1', 'a8')), 'illegal');
    await rejects(checked.white.api.play(checked.game, 1, mv('e1', 'c1')), 'illegal');
    await rejects(checked.white.api.play(checked.game, 1, mv('e1', 'd1')), 'illegal');
    await checked.white.api.play(checked.game, 1, mv('e1', 'e2'));
  });

  it('castles on either side, moving the rook, and ends the rights for good', async () => {
    const g = await playing();
    await setPosition(g.game, 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1');
    await g.white.api.play(g.game, 1, mv('e1', 'g1'));
    await g.black.api.play(g.game, 2, mv('e8', 'c8'));
    const { board, castling } = await boardOf(g);
    assert.deepEqual([at(board, 'g1'), at(board, 'f1'), at(board, 'h1')], ['K', 'R', '.']);
    assert.deepEqual([at(board, 'c8'), at(board, 'd8'), at(board, 'a8')], ['k', 'r', '.']);
    assert.equal(castling, '');

    const rook = await playing();
    await setPosition(rook.game, 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    await moves(rook, 'h1g1 a8b8 g1h1 b8a8');
    await rejects(rook.white.api.play(rook.game, 5, mv('e1', 'g1')), 'illegal');
    assert.equal((await boardOf(rook)).castling, 'Qk');
    await rook.white.api.play(rook.game, 5, mv('e1', 'c1'));
  });

  it('refuses castling out of check, through an attacked square, or past a piece', async () => {
    for (const fen of ['4k3/8/8/8/8/8/4r3/R3K2R w KQ - 0 1', '4k3/8/8/8/8/8/5r2/R3K2R w KQ - 0 1', '4k3/8/8/8/8/8/6r1/R3K2R w KQ - 0 1']) {
      const g = await playing();
      await setPosition(g.game, fen);
      await rejects(g.white.api.play(g.game, 1, mv('e1', 'g1')), 'illegal');
    }
    const blocked = await playing();
    await setPosition(blocked.game, '4k3/8/8/8/8/8/8/RN2K2R w KQ - 0 1');
    await rejects(blocked.white.api.play(blocked.game, 1, mv('e1', 'c1')), 'illegal');
    // The rook may pass an attacked b1.
    const passing = await playing();
    await setPosition(passing.game, '4k3/8/8/8/8/8/1r6/R3K2R w KQ - 0 1');
    await passing.white.api.play(passing.game, 1, mv('e1', 'c1'));
  });

  it('takes en passant on the next move only, removing the pawn passed', async () => {
    const g = await playing();
    await moves(g, 'e2e4 a7a6 e4e5 d7d5 e5d6');
    const { board } = await boardOf(g);
    assert.deepEqual([at(board, 'd6'), at(board, 'd5')], ['P', '.']);

    const late = await playing();
    await moves(late, 'e2e4 a7a6 e4e5 d7d5 g1f3 h7h6');
    await rejects(late.white.api.play(late.game, 7, mv('e5', 'd6')), 'illegal');

    const pinned = await playing();
    await setPosition(pinned.game, '8/8/8/KPp4r/8/8/8/7k w - c6 0 1');
    await rejects(pinned.white.api.play(pinned.game, 1, mv('b5', 'c6')), 'illegal');
  });

  it('promotes to the piece chosen, and needs a choice', async () => {
    const g = await playing();
    await setPosition(g.game, '1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    await rejects(g.white.api.play(g.game, 1, mv('a7', 'a8')), 'promotion_required');
    await rejects(g.white.api.play(g.game, 1, { ...mv('a7', 'a8'), promotion: 'k' as Promotion }), 'cannot_promote');
    await g.white.api.play(g.game, 1, mv('a7', 'b8', 'n'));
    assert.equal(at((await boardOf(g)).board, 'b8'), 'N');
    const { events } = await g.black.api.loadGame(g.game);
    assert.deepEqual(moveOf(events[0].event), { color: 'white', ...mv('a7', 'b8', 'n') });
  });

  it('ends in checkmate, and refuses moves after the end', async () => {
    const g = await playing();
    await moves(g, 'f2f3 e7e5 g2g4 d8h4');
    assert.deepEqual((await rowOf(g)).result, { winner: 'black', reason: 'checkmate' });
    assert.equal((await rowOf(g)).status, 'over');
    await rejects(g.white.api.play(g.game, 5, mv('a2', 'a3')), 'game_not_running');
  });

  it('draws by stalemate, too little material, a third repetition and the fifty-move rule', async () => {
    const stalemate = await playing();
    await setPosition(stalemate.game, '7k/8/6K1/8/8/8/8/5Q2 w - - 0 1');
    await stalemate.white.api.play(stalemate.game, 1, mv('f1', 'f7'));
    assert.deepEqual((await rowOf(stalemate)).result, { winner: null, reason: 'stalemate' });

    const material = await playing();
    await setPosition(material.game, '1b6/8/8/3k4/8/4p3/4K3/7B w - - 0 1');
    await material.white.api.play(material.game, 1, mv('e2', 'e3'));
    assert.equal((await rowOf(material)).result, null);
    const bishops = await playing();
    await setPosition(bishops.game, '8/8/8/3k1b2/8/4p3/4K3/7B w - - 0 1');
    await bishops.white.api.play(bishops.game, 1, mv('e2', 'e3'));
    assert.deepEqual((await rowOf(bishops)).result, { winner: null, reason: 'material' });

    const repetition = await playing();
    await moves(repetition, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1');
    assert.equal((await rowOf(repetition)).result, null);
    await moves(repetition, 'f6g8', 8);
    assert.deepEqual((await rowOf(repetition)).result, { winner: null, reason: 'repetition' });

    const fifty = await playing();
    await setPosition(fifty.game, '4k3/8/8/8/8/8/8/R3K3 w - - 99 80');
    await fifty.white.api.play(fifty.game, 1, mv('a1', 'a2'));
    assert.deepEqual((await rowOf(fifty)).result, { winner: null, reason: 'fiftyMoves' });

    const mate = await playing();
    await setPosition(mate.game, '7k/8/6K1/8/8/8/8/R7 w - - 99 80');
    await mate.white.api.play(mate.game, 1, mv('a1', 'a8'));
    assert.deepEqual((await rowOf(mate)).result, { winner: 'white', reason: 'checkmate' });
  });

  it('counts en passant in a repeated position only when it can be played', async () => {
    const g = await playing();
    // After 1.e4 no black pawn can take on e3, so the position is the same as after 1.e4 reached otherwise.
    await moves(g, 'e2e4 g8f6 g1f3 f6g8 f3g1 g8f6 g1f3 f6g8 f3g1');
    assert.deepEqual((await rowOf(g)).result, { winner: null, reason: 'repetition' });
  });

  // Seeds whose games end in each way a game can end by itself, at this budget.
  for (const [seed, end] of [
    [0, 'checkmate'],
    [17, 'repetition'],
    [25, 'fiftyMoves'],
    [30, 'material'],
  ] as const) {
    it(`agrees with the rules on the phone over a whole game (bot against bot, seed ${seed}, ${end})`, async () => {
      const g = await playing();
      let local = newGame();
      for (let n = 1; !local.result && n <= 400; n++) {
        const turn = botTurn(local, seed * 1000 + n, 1_000);
        await (local.toPlay === 'white' ? g.white : g.black).api.play(g.game, n, turn);
        const r = play(local, turn);
        assert.ok(r.ok);
        local = r.state;
      }
      const { game: row, events } = await g.white.api.loadGame(g.game);
      assert.equal(local.result?.reason, end);
      assert.deepEqual(row.result, local.result);
      assert.equal(row.status, 'over');
      assert.equal((await boardOf(g)).board, boardText(local.board));
      assert.equal(replay(events.map((e) => moveOf(e.event))).toPlay, local.toPlay);
      const sql = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
      await sql.connect();
      try {
        const positions = (await sql.query(`select position from ${GAME_SCHEMA}.game_events where game_id = $1 order by n`, [g.game])).rows;
        assert.equal(positions.at(-1)?.position, positionKey(local));
      } finally {
        await sql.end();
      }
    });
  }

  it('a resignation gives the other player the game', async () => {
    const g = await playing();
    await moves(g, 'e2e4');
    await g.white.api.resign(g.game, 2);
    const { game: row, events } = await g.black.api.loadGame(g.game);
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

describe('Chess notifications', () => {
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
      { game: 'chess', id: undefined, kind: 'invitation', player: b.id, from: a.id, args: {} },
    );

    const { game, white, black } = await playing();
    const turns = await queued(async (sql) => {
      await sql.query(`update ${GAME_SCHEMA}.games set move_count = 1, to_play = 'black' where id = $1`, [game]);
      await sql.query(`update ${GAME_SCHEMA}.games set move_count = 2, status = 'over' where id = $1`, [game]);
    });
    assert.deepEqual(turns, [{ game: 'chess', id: game, kind: 'turn', player: black.id, from: white.id, args: {} }]);
  });
});
