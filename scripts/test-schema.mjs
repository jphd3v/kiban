#!/usr/bin/env node
// Verifies the hosted install and one-time split against a fresh database, then rolls back.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { cutoverSql, ledgerNamesFor, localSchemas, migrationNamesFor, schemaSql } from './lib/schema.mjs';
const APP_SCHEMA = 'test_shoutan_app';
const GO_SCHEMA = 'test_shoutan_app_go';

const stripTransaction = (sql) => sql.replace(/^begin;$/m, '').replace(/^commit;$/m, '');
const migrations = readdirSync('supabase/migrations')
  .filter((f) => f.endsWith('.sql'))
  .sort();
/** What every game added after the cutover must hold: its owner owns it, and phones only call its functions. */
const gameChecks = (schema) => `do $$
declare stray text;
begin
  select string_agg(c.relname, ', ') into stray from pg_class c
    where c.relnamespace = '${schema}'::regnamespace and c.relkind = 'r' and c.relname <> 'applied_migrations'
      and pg_get_userbyid(c.relowner) <> '${schema}_owner';
  if stray is not null then raise exception '${schema} tables not owned by its owner: %', stray; end if;
  select string_agg(p.proname, ', ') into stray from pg_proc p
    where p.pronamespace = '${schema}'::regnamespace and pg_get_userbyid(p.proowner) <> '${schema}_owner';
  if stray is not null then raise exception '${schema} functions not owned by its owner: %', stray; end if;
  if (select rolcanlogin from pg_roles where rolname = '${schema}_owner') then raise exception '${schema} owner can log in'; end if;
  if not pg_has_role('${schema}_owner', 'authenticated', 'member') then raise exception '${schema} owner cannot call auth functions'; end if;
  select string_agg(p.proname, ', ') into stray from pg_proc p
    where p.pronamespace = '${schema}'::regnamespace and has_function_privilege('anon', p.oid, 'execute');
  if stray is not null then raise exception 'Anonymous calls into ${schema}: %', stray; end if;
  select string_agg(c.relname, ', ') into stray from pg_class c
    where c.relnamespace = '${schema}'::regnamespace and c.relkind = 'r'
      and (has_table_privilege('authenticated', c.oid, 'insert') or has_table_privilege('authenticated', c.oid, 'update') or has_table_privilege('authenticated', c.oid, 'delete'));
  if stray is not null then raise exception 'Phones write ${schema} tables directly: %', stray; end if;
  if has_table_privilege('authenticated', '${schema}.applied_migrations', 'select') then raise exception '${schema} migration list exposed'; end if;
end $$;`;

const sql = `\\set ON_ERROR_STOP 1
begin;
create function public.go_permission_probe() returns boolean language sql as 'select true';
grant execute on function public.go_permission_probe() to anon;

${stripTransaction(schemaSql('go'))}
-- The hosted cutover is a query of its own, so it starts on the default search path.
set local search_path to default;
${stripTransaction(cutoverSql('go').replaceAll('shoutan_app', 'test_shoutan_app'))}
${localSchemas()
  .map((schema) => stripTransaction(schemaSql(schema).replaceAll('shoutan_app', 'test_shoutan_app')))
  .join('\n')}

do $$ begin
  if (select count(*) from ${APP_SCHEMA}.applied_migrations) <> ${migrations.length + migrationNamesFor('shoutan_app').length} then raise exception 'Shared ledger does not record every migration'; end if;
  if (select count(*) from ${GO_SCHEMA}.applied_migrations) <> ${ledgerNamesFor('shoutan_app_go').length} then raise exception 'Go ledger does not record every migration'; end if;
end $$;

create table public.other_app_private (x int);
revoke all on public.other_app_private from anon, authenticated;
create table public.other_app_shared (x int);
grant select on public.other_app_shared to authenticated;

do $$
declare stray text;
begin
  select string_agg(c.relname, ', ') into stray from pg_class c
    where c.relnamespace = '${APP_SCHEMA}'::regnamespace and c.relkind = 'r' and c.relname <> 'applied_migrations'
      and pg_get_userbyid(c.relowner) <> '${APP_SCHEMA}_owner';
  if stray is not null then raise exception 'Shared tables not owned by shared owner: %', stray; end if;
  select string_agg(c.relname, ', ') into stray from pg_class c
    where c.relnamespace = '${GO_SCHEMA}'::regnamespace and c.relkind = 'r' and c.relname <> 'applied_migrations'
      and pg_get_userbyid(c.relowner) <> '${GO_SCHEMA}_owner';
  if stray is not null then raise exception 'Go tables not owned by game owner: %', stray; end if;
  select string_agg(p.proname, ', ') into stray from pg_proc p
    where p.pronamespace = '${APP_SCHEMA}'::regnamespace and pg_get_userbyid(p.proowner) <> '${APP_SCHEMA}_owner';
  if stray is not null then raise exception 'Shared functions not owned by shared owner: %', stray; end if;
  select string_agg(p.proname, ', ') into stray from pg_proc p
    where p.pronamespace = '${GO_SCHEMA}'::regnamespace and pg_get_userbyid(p.proowner) <> '${GO_SCHEMA}_owner';
  if stray is not null then raise exception 'Go functions not owned by game owner: %', stray; end if;
  if (select rolcanlogin from pg_roles where rolname = '${APP_SCHEMA}_owner') then raise exception 'Shared owner can log in'; end if;
  if (select rolcanlogin from pg_roles where rolname = '${GO_SCHEMA}_owner') then raise exception 'Game owner can log in'; end if;
  if (select rolsuper or rolcreaterole or rolcreatedb or rolbypassrls from pg_roles where rolname = '${APP_SCHEMA}_reports') then
    raise exception 'Reports role has elevated attributes';
  end if;
  if exists (select 1 from pg_auth_members where member = '${APP_SCHEMA}_reports'::regrole) then raise exception 'Reports role inherits a role'; end if;
  if has_table_privilege('${APP_SCHEMA}_owner', 'public.other_app_private', 'select') then raise exception 'Shared owner reaches another app'; end if;
  if not pg_has_role('${GO_SCHEMA}_owner', 'authenticated', 'member') then raise exception 'Game owner cannot call auth functions'; end if;
  if not pg_has_role('${APP_SCHEMA}_owner', 'authenticated', 'member') then raise exception 'Shared owner cannot call auth functions'; end if;
  if has_function_privilege('anon', '${APP_SCHEMA}.player_exists(uuid)', 'execute') then raise exception 'Anonymous player existence lookup allowed'; end if;
  if not has_function_privilege('${GO_SCHEMA}_owner', 'auth.uid()', 'execute') then raise exception 'Game owner cannot read the signed-in identity'; end if;
  if not has_function_privilege('${APP_SCHEMA}_owner', 'auth.jwt()', 'execute') then raise exception 'Shared owner cannot read the signed-in claims'; end if;
  if has_table_privilege('${APP_SCHEMA}_reports', 'public.other_app_private', 'select') then raise exception 'Reports reaches another app'; end if;
  if has_table_privilege('${APP_SCHEMA}_reports', 'public.other_app_shared', 'select') then raise exception 'Reports reaches signed-in data'; end if;
  if has_table_privilege('${APP_SCHEMA}_reports', '${GO_SCHEMA}.games', 'select') then raise exception 'Reports reads games'; end if;
  if has_table_privilege('${APP_SCHEMA}_reports', '${APP_SCHEMA}.settings', 'select') then raise exception 'Reports reads family codes'; end if;
  if has_table_privilege('${APP_SCHEMA}_reports', '${APP_SCHEMA}.game_records', 'select') then raise exception 'Reports reads game records'; end if;
  if has_column_privilege('${APP_SCHEMA}_reports', '${APP_SCHEMA}.reports', 'message', 'update') then raise exception 'Reports rewrites reports'; end if;
  if not has_column_privilege('${APP_SCHEMA}_reports', '${APP_SCHEMA}.reports', 'status', 'update') then raise exception 'Reports cannot triage'; end if;
end $$;

do $$ begin
  if not has_function_privilege('anon', 'public.go_permission_probe()', 'execute') then raise exception 'Existing privilege changed'; end if;
  if has_function_privilege('anon', '${GO_SCHEMA}.create_game(integer,text,integer)', 'execute') then raise exception 'Anonymous game creation allowed'; end if;
  if not has_function_privilege('authenticated', '${GO_SCHEMA}.create_game(integer,text,integer)', 'execute') then raise exception 'Phones cannot create games'; end if;
  if has_function_privilege('anon', '${GO_SCHEMA}.dispute_game(uuid,integer,text)', 'execute') then raise exception 'Anonymous dispute allowed'; end if;
  if not has_function_privilege('authenticated', '${GO_SCHEMA}.add_event(uuid,integer,jsonb,text,text,jsonb)', 'execute') then raise exception 'Phones cannot move'; end if;
  if has_table_privilege('authenticated', '${APP_SCHEMA}.settings', 'select') then raise exception 'Family code exposed'; end if;
  if has_table_privilege('authenticated', '${APP_SCHEMA}.reports', 'select') then raise exception 'Reports exposed'; end if;
  if has_table_privilege('authenticated', '${APP_SCHEMA}.game_records', 'select') then raise exception 'Game records exposed'; end if;
  if has_function_privilege('anon', '${APP_SCHEMA}.keep_record(jsonb,text)', 'execute') then raise exception 'Anonymous record kept'; end if;
  if not has_function_privilege('authenticated', '${APP_SCHEMA}.my_records(timestamp with time zone,uuid,integer)', 'execute') then raise exception 'Phones cannot read their records'; end if;
  if has_table_privilege('authenticated', '${APP_SCHEMA}.applied_migrations', 'select') then raise exception 'Shared migration list exposed'; end if;
  if has_table_privilege('authenticated', '${GO_SCHEMA}.applied_migrations', 'select') then raise exception 'Go migration list exposed'; end if;
  if has_table_privilege('authenticated', '${GO_SCHEMA}.game_events', 'update') then raise exception 'Phones can rewrite history'; end if;
  if not has_table_privilege('service_role', '${APP_SCHEMA}.reports', 'select') then raise exception 'Report polling denied'; end if;
  if has_function_privilege('anon', '${APP_SCHEMA}.save_device(text,text,text,text)', 'execute') then raise exception 'Anonymous push address saved'; end if;
  if not has_function_privilege('authenticated', '${APP_SCHEMA}.save_device(text,text,text,text)', 'execute') then raise exception 'Phones cannot save their push address'; end if;
  if not has_function_privilege('authenticated', '${APP_SCHEMA}.be_present(uuid)', 'execute') then raise exception 'Phones cannot say which game is open'; end if;
  if has_function_privilege('authenticated', '${GO_SCHEMA}.notify_turn()', 'execute') then raise exception 'Phones can call the push trigger'; end if;
  if has_table_privilege('authenticated', '${APP_SCHEMA}.devices', 'insert') or has_table_privilege('authenticated', '${APP_SCHEMA}.devices', 'update') then raise exception 'Phones write push addresses directly'; end if;
  if not has_table_privilege('service_role', '${APP_SCHEMA}.devices', 'select') or not has_table_privilege('service_role', '${APP_SCHEMA}.devices', 'delete') then raise exception 'Push cannot read or drop push addresses'; end if;
  if position('broken_chain' in pg_get_functiondef('${GO_SCHEMA}.add_event(uuid,integer,jsonb,text,text,jsonb)'::regprocedure)) = 0 then raise exception 'add_event is not the chain-checking version'; end if;
end $$;
${localSchemas()
  .filter((schema) => schema !== 'shoutan_app' && schema !== 'shoutan_app_go')
  .map((schema) => gameChecks(schema.replace('shoutan_app', 'test_shoutan_app')))
  .join('\n')}
rollback;
`;
execFileSync('docker', ['exec', '-i', 'supabase_db_kiban', 'psql', '-q', '-U', 'postgres'], {
  input: sql,
  stdio: ['pipe', 'ignore', 'inherit'],
});
console.log(`Hosted split: fresh install and cutover of ${migrations.length} migration(s); permissions hold. Rolled back.`);
