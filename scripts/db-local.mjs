#!/usr/bin/env node
// Brings the local Supabase stack up to date: `npx supabase db reset` replays the history up to the
// cutover, and this installs every later migration with the same SQL `npm run infra` runs on the
// hosted project. test:db and test:online run it first; safe to run any number of times.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { localSchemas, schemaSql } from './lib/schema.mjs';

const schemas = localSchemas();
const exposed = JSON.parse(readFileSync('supabase/config.toml', 'utf8').match(/^schemas = (\[.*\])$/m)?.[1] ?? '[]');
const unexposed = schemas.filter((s) => !exposed.includes(s));
if (unexposed.length) {
  console.error(`supabase/config.toml does not expose ${unexposed.join(', ')}: add it to schemas under [api].`);
  process.exit(1);
}

execFileSync('docker', ['exec', '-i', 'supabase_db_kiban', 'psql', '-q', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], {
  input: [...schemas.map((s) => schemaSql(s)), "notify pgrst, 'reload schema';"].join('\n'),
  stdio: ['pipe', 'ignore', 'inherit'],
});
console.log(`Local database: ${schemas.join(', ')} up to date.`);
