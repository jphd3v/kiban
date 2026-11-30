/**
 * The limits every game shares (`shoutan_app.limit_open_games`, `limit_game_events`), attached to a
 * made-up game's tables by a game owner role, inside a transaction that is rolled back. Go's own
 * limits are checked through its functions in online.test.ts.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import pg from 'pg';

const SCHEMA = process.env.SUPABASE_SCHEMA ?? 'shoutan_app';
const OWNER = `${process.env.SUPABASE_GO_SCHEMA ?? 'shoutan_app_go'}_owner`;
const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
before(() => db.connect());
after(() => db.end());

/** Runs `body` as a game owner, against a fake game's `games` and `game_events` with limits of 2 and 3. */
async function fakeGame(body: () => Promise<void>) {
  await db.query('begin');
  try {
    await db.query(`create schema limits_fake authorization ${OWNER}`);
    await db.query(`set local role ${OWNER}`);
    await db.query(`create table limits_fake.games (id serial primary key, created_by uuid not null, status text not null);
      create table limits_fake.game_events (game int not null, n int not null);
      create trigger games_open_limit before insert on limits_fake.games
        for each row execute function ${SCHEMA}.limit_open_games('2');
      create trigger game_events_limit before insert on limits_fake.game_events
        for each row execute function ${SCHEMA}.limit_game_events('3');`);
    await body();
  } finally {
    await db.query('rollback');
  }
}
const insert = (sql: string, values: unknown[]) =>
  db.query('savepoint s').then(() =>
    db.query(sql, values).then(
      () => db.query('release savepoint s').then(() => null),
      async (e: Error) => {
        await db.query('rollback to savepoint s');
        return e.message;
      },
    ),
  );

describe('the limits every game shares', () => {
  it('counts only one creator’s open games in the game’s own table', async () => {
    await fakeGame(async () => {
      const [jane, john] = [randomUUID(), randomUUID()];
      const game = (who: string, status = 'open') =>
        insert('insert into limits_fake.games (created_by, status) values ($1, $2)', [who, status]);
      assert.equal(await game(jane), null);
      assert.equal(await game(jane, 'playing'), null);
      assert.equal(await game(jane), null);
      assert.equal(await game(jane), 'too_many_open_games');
      assert.equal(await game(john), null);
    });
  });

  it('stops a game’s log at its limit', async () => {
    await fakeGame(async () => {
      const event = (n: number) => insert('insert into limits_fake.game_events (game, n) values (1, $1)', [n]);
      assert.equal(await event(3), null);
      assert.equal(await event(4), 'game_too_long');
    });
  });

  it('phones may not call them', async () => {
    const { rows } = await db.query(`select
      has_function_privilege('authenticated', '${SCHEMA}.limit_open_games()', 'execute') as open_games,
      has_function_privilege('authenticated', '${SCHEMA}.limit_game_events()', 'execute') as events`);
    assert.deepEqual(rows[0], { open_games: false, events: false });
  });
});
