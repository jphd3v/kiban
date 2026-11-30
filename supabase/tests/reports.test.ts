/**
 * The reports login (shoutan_app_reports) as the report poller and release checks use it:
 * it reads reports and sets their status, and is refused everything else.
 */
import { createClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import pg from 'pg';
import { GoApi } from '../../src/games/go/online/api';
import { authAdmin, emailSession } from '../../scripts/lib/test-identity';
import { pushSource } from '../../scripts/lib/push.mjs';

const SCHEMA = process.env.SUPABASE_SCHEMA ?? 'shoutan_app';
const GAME_SCHEMA = process.env.SUPABASE_GO_SCHEMA ?? 'shoutan_app_go';
const reportsUrl = process.env.GO_REPORTS_DATABASE_URL!;
const env = { ...process.env, GO_SCHEMAS: SCHEMA };
const cli = (...args: string[]) => execFileSync(process.execPath, ['scripts/reports.mjs', ...args], { encoding: 'utf8', env });

const phoneDb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const reports = new pg.Client({ connectionString: reportsUrl });

after(async () => {
  await reports.end();
  await phoneDb.realtime.disconnect();
});

describe('reports login', () => {
  it('lists new reports and sets their status and notes', async () => {
    const message = `Reports test ${Date.now()}`;
    await emailSession(authAdmin(), phoneDb);
    const phone = new GoApi(phoneDb, SCHEMA, undefined, GAME_SCHEMA);
    await phone.register(`Reports ${Date.now().toString(36)}`, 'local-family');
    await phone.sendReports([{ kind: 'bug', message, details: { game: '9x9' } }]);

    const listed = JSON.parse(cli('list'))[SCHEMA] as { id: number; message: string; status: string }[];
    const report = listed.find((r) => r.message === message);
    assert.ok(report, 'new report listed');

    assert.match(cli('set', SCHEMA, String(report.id), 'accepted', 'Reproduced'), /is now accepted/);
    const accepted = JSON.parse(cli('list', '--status', 'accepted'))[SCHEMA] as { id: number; notes: string }[];
    assert.equal(accepted.find((r) => r.id === report.id)?.notes, 'Reproduced');
  });

  it('cannot read players, games, events or family codes, nor rewrite or add reports', async () => {
    await reports.connect();
    for (const table of ['players', 'settings']) {
      await assert.rejects(reports.query(`select * from ${SCHEMA}.${table} limit 1`), /permission denied/, table);
    }
    for (const table of ['games', 'game_events']) {
      await assert.rejects(reports.query(`select * from ${GAME_SCHEMA}.${table} limit 1`), /permission denied/, table);
    }
    await assert.rejects(reports.query(`update ${SCHEMA}.reports set message = 'x'`), /permission denied/);
    await assert.rejects(reports.query(`insert into ${SCHEMA}.reports (kind, message) values ('bug', 'x')`), /permission denied/);
    await assert.rejects(reports.query(`delete from ${SCHEMA}.reports`), /permission denied/);
    await assert.rejects(reports.query('select * from auth.users limit 1'), /permission denied/);
  });

  it('confirms the hosted schema has every migration', { skip: SCHEMA === 'public' && 'only split schemas keep a ledger' }, () => {
    const out = execFileSync(process.execPath, ['scripts/check-hosted-schema.mjs'], { encoding: 'utf8', env });
    assert.match(out, /has all \d+ migrations/);
    assert.match(out, /has no push notifications set up/);
  });
});

describe('the deployed push function', { skip: SCHEMA === 'public' && 'only split schemas keep a ledger' }, () => {
  /** Records `source` as the deployed function's, as `npm run infra` does, beside a push secret; runs `body`; then removes both. */
  async function deployed(source: string, body: () => Promise<void> | void) {
    const admin = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
    await admin.connect();
    try {
      await admin.query(
        `insert into ${SCHEMA}.settings (key, value) values ('push_source', $1), ('push_secret', 'the-secret')
           on conflict (key) do update set value = excluded.value`,
        [source],
      );
      await body();
    } finally {
      await admin.query(`delete from ${SCHEMA}.settings where key in ('push_source', 'push_secret')`);
      await admin.end();
    }
  }
  const check = () => execFileSync(process.execPath, ['scripts/check-hosted-schema.mjs'], { encoding: 'utf8', env, stdio: 'pipe' });

  it('lets the reports login read its source hash, and not the secret beside it', async () => {
    const login = new pg.Client({ connectionString: reportsUrl });
    await login.connect();
    try {
      await deployed('abc123', async () => {
        const r = await login.query(`select ${SCHEMA}.deployed_push_source() as source`);
        assert.equal(r.rows[0].source, 'abc123');
        await assert.rejects(login.query(`select value from ${SCHEMA}.settings where key = 'push_secret'`), /permission denied/);
      });
    } finally {
      await login.end();
    }
  });

  it('passes a release whose push function is the one deployed', async () => {
    await deployed(pushSource(), () => assert.match(check(), /shoutan-push is deployed from this checkout/));
  });

  it('stops a release whose push function differs from the one deployed', async () => {
    await deployed('an-older-source', () =>
      assert.throws(check, (e: { status: number; stderr: string }) => e.status === 1 && /Run `npm run infra` to deploy it/.test(e.stderr)),
    );
  });
});
