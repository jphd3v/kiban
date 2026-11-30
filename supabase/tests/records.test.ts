/**
 * The records every game but Go keeps in the account, against the local Supabase stack: a member
 * keeps their own games and reads them back page by page, sending one again changes nothing, and no
 * one keeps a record naming someone else, takes another member's record id or reads another's records.
 */
import { emailSession } from '../../scripts/lib/test-identity';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, describe, it } from 'node:test';
import { Api, ApiError } from '../../src/net/api';

const url = process.env.SUPABASE_URL!;
const SCHEMA = process.env.SUPABASE_SCHEMA ?? 'shoutan_app';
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
  const api = new Api(db, SCHEMA);
  await api.register(`${name} ${RUN}${++registered}`, 'local-family');
  return { api, id: (await api.me())!.id };
}

async function rejects(p: Promise<unknown>, code: string) {
  await assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof ApiError, String(e));
    assert.equal(e.code === code ? code : e.message, code);
    return true;
  });
}

/** A Reversi game against the bot, as `src/results/finished.ts` writes it, with fields a later app might add. */
const record = (player: string, extra: Record<string, unknown> = {}) => ({
  format: 1,
  id: randomUUID(),
  game: 'reversi',
  rules: 1,
  mode: 'bot',
  startedAt: '2026-11-22T18:00:00.000Z',
  endedAt: '2026-11-22T18:03:27.500Z',
  utcOffset: 120,
  app: { build: 'kiban', variant: 'local', version: '1.0.0', versionCode: 500 },
  install: randomUUID(),
  seats: { black: { kind: 'you', name: 'Tester', player, account: player }, white: { kind: 'bot', seed: 11 } },
  you: 'black',
  moves: [{ color: 'black', square: 44 }],
  final: '---------------------------OX------XO--------------------------- X',
  result: null,
  ...extra,
});

describe('Kept records', () => {
  after(async () => {
    await Promise.all(clients.map((c) => c.removeAllChannels()));
  });

  it('keeps a member’s games whole and reads them back in the order kept, a page at a time', async () => {
    const me = await member('Keeper');
    const first = record(me.id, { later: { field: true } });
    const faceToFace = {
      ...record(me.id),
      mode: 'face_to_face',
      you: null,
      seats: { black: { kind: 'person' }, white: { kind: 'person' } },
    };
    await me.api.keepRecord(first, '1.0.0');
    await me.api.keepRecord(faceToFace, '1.0.0');
    await me.api.keepRecord(first, '1.0.1');

    const all = await me.api.myKeptRecords(null);
    assert.deepEqual(
      all.map((r) => r.record),
      [first, faceToFace],
    );
    const page = await me.api.myKeptRecords(null, 1);
    assert.deepEqual(
      page.map((r) => r.id),
      [first.id],
    );
    const rest = await me.api.myKeptRecords({ uploadedAt: page[0].uploaded_at, id: page[0].id });
    assert.deepEqual(
      rest.map((r) => r.id),
      [faceToFace.id],
    );
  });

  it('refuses a record that names someone else, is malformed, or takes another member’s id', async () => {
    const me = await member('Owner');
    const other = await member('Other');
    await rejects(me.api.keepRecord(record(other.id), '1.0.0'), 'bad_game');
    await rejects(me.api.keepRecord({ ...record(me.id), id: 'not-an-id' }, '1.0.0'), 'bad_game');
    await rejects(me.api.keepRecord({ ...record(me.id), endedAt: 'yesterday' }, '1.0.0'), 'bad_game');
    await rejects(me.api.keepRecord({ ...record(me.id), game: 'Reversi!' }, '1.0.0'), 'bad_game');
    await rejects(me.api.keepRecord({ ...record(me.id), big: 'x'.repeat(300_000) }, '1.0.0'), 'bad_game');

    const mine = record(me.id);
    await me.api.keepRecord(mine, '1.0.0');
    await rejects(other.api.keepRecord({ ...record(other.id), id: mine.id }, '1.0.0'), 'not_your_game');
    assert.deepEqual(await other.api.myKeptRecords(null), []);
  });

  it('keeps nothing for an account outside the family', async () => {
    const db = client();
    await emailSession(authAdmin, db);
    const api = new Api(db, SCHEMA);
    await rejects(api.keepRecord(record(randomUUID()), '1.0.0'), 'not_a_player');
    assert.deepEqual(await api.myKeptRecords(null), []);
  });
});
