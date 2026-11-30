#!/usr/bin/env node
// Runs the database tests against the local stack, brought up to date by scripts/db-local.mjs.
import { createClient } from '@supabase/supabase-js';
import { execFileSync, spawnSync } from 'node:child_process';
import { APP_SCHEMA, GAME_IDS, gameSchema } from './lib/schema.mjs';

const supabase = (...args) => execFileSync('npx', ['supabase', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

let status;
try {
  status = JSON.parse(supabase('status', '-o', 'json'));
} catch {
  console.error('The local Supabase stack is not running. Start it with `npm run db:start` (needs Docker).');
  process.exit(1);
}

execFileSync('node', ['scripts/db-local.mjs'], { stdio: 'inherit' });
execFileSync('docker', ['exec', '-i', 'supabase_db_kiban', 'psql', '-q', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], {
  input: `
delete from shoutan_app.reports;
insert into shoutan_app.settings (key, value) values ('reports_per_day', '100000') on conflict (key) do update set value = excluded.value;
alter role shoutan_app_reports password 'local-reports-login';
notify pgrst, 'reload schema';`,
  stdio: ['pipe', 'ignore', 'inherit'],
});
await waitForRealtime(status.API_URL, status.PUBLISHABLE_KEY);

const env = {
  ...process.env,
  SUPABASE_URL: status.API_URL,
  SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: status.SECRET_KEY,
  SUPABASE_DB_URL: status.DB_URL,
  SUPABASE_SCHEMA: APP_SCHEMA,
  ...Object.fromEntries(GAME_IDS.map((id) => [`SUPABASE_${id.toUpperCase()}_SCHEMA`, gameSchema(id)])),
  GO_REPORTS_DATABASE_URL: Object.assign(new URL(status.DB_URL), { username: 'shoutan_app_reports', password: 'local-reports-login' }).href,
};
const r = spawnSync(
  'npx',
  ['tsx', '--test', '--test-concurrency=1', '--test-timeout=20000', ...process.argv.slice(2), 'supabase/tests/*.test.ts'],
  { stdio: 'inherit', env },
);
process.exit(r.status ?? 1);

/** Realtime accepts connections a few seconds after the database does. */
async function waitForRealtime(url, key) {
  const db = createClient(url, key, { auth: { persistSession: false } });
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const ok = await new Promise((resolve) => {
      const channel = db.channel(`ready-${Date.now()}`).subscribe((s) => {
        if (s === 'SUBSCRIBED' || s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') {
          void db.removeChannel(channel);
          resolve(s === 'SUBSCRIBED');
        }
      });
    });
    if (ok) {
      await db.realtime.disconnect();
      return;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.error('Realtime did not become ready within 60 s.');
  process.exit(1);
}
