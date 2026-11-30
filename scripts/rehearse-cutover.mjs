#!/usr/bin/env node
// Rehearses the hosted cutover on a backup of the released app's `go` schema, in the local database:
// restores the backup, splits it and installs the later migrations as `npm run infra -- --split`
// does, checks that every row, player, game, rating and ledger entry arrived and that every online
// game still replays, then rolls everything back.
// Usage: npm run rehearse:cutover -- <go.sql>, a plain `pg_dump -n go` of the hosted project
// (docs/releasing.md, "The cutover"). Needs the local stack: npm run db:start.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEvent, replay, summary } from '../src/games/go/online/log.ts';
import { hostedSchemas, schemaSql, splitSql } from './lib/schema.mjs';

const file = process.argv[2];
if (!file) {
  console.error('Usage: npm run rehearse:cutover -- <go.sql>, a plain pg_dump -n go of the hosted project.');
  process.exit(2);
}
// The local cluster has its own shoutan_app roles and schemas, so the rehearsal splits into others.
const rename = (sql) => sql.replaceAll('shoutan_app', 'rehearse_shoutan_app');
const APP = 'rehearse_shoutan_app';
const GAME = 'rehearse_shoutan_app_go';
const withoutTransaction = (sql) => sql.replace(/^begin;$/m, '').replace(/^commit;$/m, '');
const TABLES = {
  settings: APP,
  players: APP,
  reports: APP,
  releases: APP,
  devices: APP,
  games: GAME,
  game_events: GAME,
  game_records: GAME,
};

// Local auth.users holds none of the hosted players, so the restore keeps their keys unchecked.
const dump = readFileSync(file, 'utf8').replace(/^(.*REFERENCES auth\.\w+\s*\([^)]*\).*?);$/gm, '$1 NOT VALID;');
if (!/^CREATE SCHEMA go;$/m.test(dump)) {
  console.error(`${file} is not a plain pg_dump of the go schema.`);
  process.exit(2);
}

const sql = `\\set ON_ERROR_STOP 1
begin;
do $$ begin
  if to_regnamespace('go') is not null then raise exception 'The local database has a go schema already'; end if;
  if not exists (select 1 from pg_roles where rolname = 'go_owner') then create role go_owner nologin inherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'go_reports') then create role go_reports login noinherit; end if;
end $$;
grant authenticated to go_owner;
grant go_owner to postgres;

${dump}

set local role postgres;
create temp table before_rows (name text primary key, n bigint);
insert into before_rows ${Object.keys(TABLES)
  .map((t) => `select '${t}', count(*) from go.${t}`)
  .join(' union all ')} union all select 'player_profiles', count(*) from go.players;
create temp table before_ratings as select id, level, rating_since, rating, rated_games from go.players;
create temp table before_games as select id from go.games;
create temp table before_ledger (name text);
do $$ begin
  if to_regclass('go.applied_migrations') is not null then insert into before_ledger select name from go.applied_migrations; end if;
end $$;

${withoutTransaction(rename(splitSql('go')))}
${hostedSchemas()
  .map((schema) => withoutTransaction(rename(schemaSql(schema))))
  .join('\n')}
set local search_path to default;

select 'ROWS ' || b.name || ' ' || b.n || ' ' || a.n from before_rows b
  join (${[...Object.entries(TABLES), ['player_profiles', GAME]]
    .map(([t, s]) => `select '${t}' as name, count(*) as n from ${s}.${t}`)
    .join(' union all ')}) a using (name);
select 'RATINGS ' || count(*) from before_ratings b left join ${GAME}.player_profiles p using (id)
  where p.id is null or (b.level, b.rating_since, b.rating, b.rated_games) is distinct from (p.level, p.rating_since, p.rating, p.rated_games);
select 'PLAYERS ' || count(*) from before_ratings b where not exists (select 1 from ${APP}.players p where p.id = b.id);
select 'GAMES ' || count(*) from before_games b where not exists (select 1 from ${GAME}.games g where g.id = b.id);
select 'LEDGER ' || count(*) from before_ledger b
  where not exists (select 1 from ${APP}.applied_migrations a where a.name = b.name)
     or not exists (select 1 from ${GAME}.applied_migrations a where a.name = b.name);
select 'GAME ' || json_build_object(
  'id', g.id, 'size', g.size, 'komi', g.komi, 'rules_version', g.rules_version, 'handicap', g.handicap,
  'status', g.status, 'head_hash', g.head_hash,
  'events', coalesce((select json_agg(e.event order by e.n) from ${GAME}.game_events e where e.game_id = g.id), '[]'))
from ${GAME}.games g;
rollback;
`;

const out = execFileSync('docker', ['exec', '-i', 'supabase_db_kiban', 'psql', '-q', '-At', '-U', 'supabase_admin', '-d', 'postgres'], {
  input: sql,
  maxBuffer: 1 << 30,
  stdio: ['pipe', 'pipe', 'inherit'],
}).toString();

const problems = [];
const lines = out.split('\n');
const value = (tag) => Number(lines.find((l) => l.startsWith(`${tag} `))?.split(' ')[1]);
for (const l of lines.filter((l) => l.startsWith('ROWS '))) {
  const [, name, before, after] = l.split(' ');
  console.log(`${name}: ${before} before, ${after} after`);
  if (before !== after) problems.push(`${name}: ${before} rows before the split, ${after} after`);
}
for (const [tag, what] of [
  ['RATINGS', 'player(s) lost their level or rating'],
  ['PLAYERS', 'player ID(s) missing'],
  ['GAMES', 'game ID(s) missing'],
  ['LEDGER', 'ledger entr(ies) missing from a new ledger'],
]) {
  const n = value(tag);
  if (n !== 0) problems.push(`${Number.isNaN(n) ? 'no answer' : n}: ${what}`);
}

let replayed = 0;
let disputed = 0;
for (const l of lines.filter((l) => l.startsWith('GAME '))) {
  const g = JSON.parse(l.slice(5));
  const meta = { id: g.id, size: g.size, komi: Number(g.komi), rulesVersion: g.rules_version, handicap: g.handicap };
  const events = g.events.map((e) => parseEvent(e, g.size));
  const r = events.includes(null) ? null : replay(meta, events);
  // A disputed game stopped because a phone could not replay it; it stays stopped.
  if (g.status === 'disputed') {
    disputed++;
    continue;
  }
  if (!r?.ok) {
    problems.push(`game ${g.id} no longer replays${r ? ` (${r.reason} at event ${r.index + 1})` : ' (unreadable event)'}`);
    continue;
  }
  const head = events.length ? r.state.head : null;
  if (g.status !== 'open' && (summary(r.state).status !== g.status || head !== g.head_hash)) {
    problems.push(`game ${g.id} replays to a different ${head !== g.head_hash ? 'head' : 'status'}`);
    continue;
  }
  replayed++;
}
console.log(`Games: ${replayed} replay as stored${disputed ? `, ${disputed} disputed before the backup` : ''}.`);
if (problems.length) {
  console.error(`The rehearsal failed; do not run the cutover:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('Rehearsal passed: every row, player, game, rating and ledger entry arrived, and every game replays. Rolled back.');
