// SQL that installs or upgrades the shared app schema and each game's schema in their hosted
// project, and in the local stack (scripts/db-local.mjs).
//
// supabase/migrations/ is the history up to the cutover, which `npx supabase db reset` replays
// locally. Every later migration lives in supabase/schemas/app/ (the shared schema) or
// supabase/schemas/<game>/ (that game's). Migrations are written against `public`; here each one
// is rewritten to its schema and applied only if `<schema>.applied_migrations` does not list it
// yet, all in one transaction. Running the same SQL twice changes nothing.
import { existsSync, readdirSync, readFileSync } from 'node:fs';

export const APP_SCHEMA = 'shoutan_app';
/** A game's hosted schema, by game id. */
export const gameSchema = (id) => `${APP_SCHEMA}_${id}`;
/** Read from the working directory, like the migrations, so a test can list a game of its own. */
export const GAME_IDS = JSON.parse(readFileSync('src/games/ids.json', 'utf8'));
export const GAME_SCHEMAS = GAME_IDS.map(gameSchema);
export const GO_SCHEMA = gameSchema('go');
export const LEGACY_SCHEMA = 'go';
export const CUTOVER_MIGRATION = '20261108130000_schema_cutover';
const CUTOVER_FILE = `${CUTOVER_MIGRATION}.sql`;
const HISTORY = 'migrations';

/** A local migration rewritten from `public` to a hosted schema. */
export const toSchema = (sql, schema) => sql.replace(/\bpublic\./g, `${schema}.`).replace(/\bschema public\b/g, `schema ${schema}`);

const sqlFiles = (dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.sql'))
        .sort()
    : [];

/** Each migration of `schema` as its ledger name and file, history first. */
function migrationFiles(schema, root) {
  if (![APP_SCHEMA, ...GAME_SCHEMAS, LEGACY_SCHEMA].includes(schema)) throw new Error(`Unknown hosted schema ${schema}`);
  const history = sqlFiles(`${root}/${HISTORY}`).filter((f) => f !== CUTOVER_FILE);
  // The history routes as it did when the cutover copied its ledger: `_app_` to the shared schema, the rest to Go.
  const routed =
    schema === LEGACY_SCHEMA
      ? history
      : schema === APP_SCHEMA || schema === GO_SCHEMA
        ? history.filter((f) => (schema === APP_SCHEMA) === /_app_/.test(f))
        : [];
  const folder = schema === LEGACY_SCHEMA ? null : schema === APP_SCHEMA ? 'app' : schema.slice(APP_SCHEMA.length + 1);
  const own = folder ? sqlFiles(`${root}/schemas/${folder}`).map((f) => `schemas/${folder}/${f}`) : [];
  const files = [...routed.map((f) => `${HISTORY}/${f}`), ...own];
  const names = files.map((f) => f.replace(/^.*\//, '').replace(/\.sql$/, ''));
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice) throw new Error(`${schema} has two migrations named ${twice}`);
  return files.map((file, i) => ({ name: names[i], file: `${root}/${file}` }));
}

export const migrationNamesFor = (schema, root = 'supabase') => migrationFiles(schema, root).map((m) => m.name);

/** What `<schema>.applied_migrations` lists once the schema is up to date: the cutover too, in the two schemas it made. */
export const ledgerNamesFor = (schema, root = 'supabase') => [
  ...migrationNamesFor(schema, root),
  ...(schema === APP_SCHEMA || schema === GO_SCHEMA ? [CUTOVER_MIGRATION] : []),
];

/** The schemas installed after the cutover: the shared one, and each listed game that has migrations. */
/**
 * The games the hosted project holds: every game of a released app, which `app.config.ts` checks. A
 * game only Kiban Local holds plays against the local stack until an app that holds it is released.
 */
export const HOSTED_GAME_IDS = JSON.parse(readFileSync('supabase/hosted-games.json', 'utf8'));

/** The shared schema and each listed game with migrations: what the local stack installs. */
export const localSchemas = (root = 'supabase') => [APP_SCHEMA, ...GAME_SCHEMAS.filter((s) => migrationNamesFor(s, root).length)];

/** What `npm run infra` installs and exposes: the local schemas, less any game no released app holds. */
export const hostedSchemas = (root = 'supabase') =>
  localSchemas(root).filter((s) => s === APP_SCHEMA || HOSTED_GAME_IDS.some((id) => gameSchema(id) === s));

export function migrationsFor(schema, root = 'supabase') {
  return migrationFiles(schema, root).map(({ name, file }) => ({ name, sql: toSchema(readFileSync(file, 'utf8'), schema) }));
}

export function schemaSql(schema, root = 'supabase') {
  const migrations = migrationsFor(schema, root);
  const ownerRole = schema === LEGACY_SCHEMA ? 'go_owner' : `${schema}_owner`;
  const reportsRole = schema === LEGACY_SCHEMA ? 'go_reports' : `${APP_SCHEMA}_reports`;
  const steps = migrations.map(({ name, sql }, i) => {
    const tag = `$go_migration_${i}$`;
    if (sql.includes(tag)) throw new Error(`${name} contains ${tag}`);
    return [
      'do $go$ begin',
      `  if not exists (select 1 from ${schema}.applied_migrations where name = '${name}') then`,
      `    execute ${tag}`,
      sql,
      `${tag};`,
      `    insert into ${schema}.applied_migrations (name) values ('${name}');`,
      `    raise notice 'Applied ${name}';`,
      '  end if;',
      'end $go$;',
    ].join('\n');
  });
  const split = schema !== LEGACY_SCHEMA;

  return [
    `-- Installs or upgrades ${schema}. Safe to run again; already applied migrations are skipped.`,
    'begin;',
    // A game added after the cutover gets the owner role the cutover gave Go.
    ...(split
      ? [
          'do $role$ begin',
          `  if not exists (select 1 from pg_roles where rolname = '${ownerRole}') then`,
          `    create role ${ownerRole} nologin inherit;`,
          `    grant ${ownerRole} to postgres;`,
          `    grant authenticated to ${ownerRole};`,
          '  end if;',
          'end $role$;',
          `create schema if not exists ${schema} authorization ${ownerRole};`,
          `grant usage, create on schema ${schema} to ${ownerRole};`,
        ]
      : [`create schema if not exists ${schema};`]),
    ...(split && schema !== APP_SCHEMA
      ? [
          `grant usage on schema ${APP_SCHEMA} to ${ownerRole};`,
          `grant execute on function ${APP_SCHEMA}.is_player(), ${APP_SCHEMA}.player_exists(uuid), ${APP_SCHEMA}.notify_player(uuid, uuid, text, uuid, text, jsonb), ${APP_SCHEMA}.limit_open_games(), ${APP_SCHEMA}.limit_game_events() to ${ownerRole};`,
        ]
      : []),
    `set local search_path = ${schema}, public, extensions;`,
    `grant usage on schema ${schema} to authenticated, service_role, ${ownerRole};`,
    `create table if not exists ${schema}.applied_migrations (name text primary key, applied_at timestamptz not null default now());`,
    `alter table ${schema}.applied_migrations enable row level security;`,
    `revoke all on ${schema}.applied_migrations from anon, authenticated;`,
    ...steps,
    `grant all on all tables in schema ${schema} to service_role;`,
    `grant all on all sequences in schema ${schema} to service_role;`,
    `grant execute on all functions in schema ${schema} to service_role;`,
    ...(split
      ? [
          'do $owner$ declare r record; begin',
          `  for r in select tablename from pg_tables where schemaname = '${schema}' loop`,
          `    execute format('alter table %I.%I owner to %I', '${schema}', r.tablename, '${ownerRole}');`,
          '  end loop;',
          `  for r in select p.oid::regprocedure as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = '${schema}' and p.prokind = 'f' loop`,
          `    execute format('alter function %s owner to %I', r.name, '${ownerRole}');`,
          '  end loop;',
          'end $owner$;',
        ]
      : []),
    '-- The reports login checks which migrations a release needs.',
    ...(split ? [`grant usage on schema ${schema} to ${reportsRole};`] : []),
    `grant select on ${schema}.applied_migrations to ${reportsRole};`,
    // ...and whether the push function deployed is the checkout's.
    ...(schema === APP_SCHEMA ? [`grant execute on function ${schema}.deployed_push_source() to ${reportsRole};`] : []),
    'do $go$ begin',
    `  if not exists (select 1 from pg_policies where schemaname = '${schema}' and tablename = 'applied_migrations' and policyname = 'reports_read') then`,
    `    create policy reports_read on ${schema}.applied_migrations for select to ${reportsRole} using (true);`,
    '  end if;',
    'end $go$;',
    'commit;',
  ].join('\n');
}

const withoutTransaction = (sql) => sql.replace(/^begin;$/m, '').replace(/^commit;$/m, '');

export function cutoverSql(schema = LEGACY_SCHEMA, root = 'supabase') {
  if (!/^go(_[a-z_]+)?$/.test(schema)) throw new Error(`Unknown legacy schema ${schema}`);
  const sql = toSchema(readFileSync(`${root}/${HISTORY}/${CUTOVER_FILE}`, 'utf8'), schema);
  // The cutover finds the legacy schema as current_schema(); a hosted query starts on `public`.
  return ['begin;', `set local search_path = ${schema}, public, extensions;`, sql, 'commit;'].join('\n');
}

/**
 * The one-time split as one transaction: the legacy schema's missing migrations, then the cutover.
 * If any of it fails, the released app's schema is left exactly as it was.
 */
export function splitSql(schema = LEGACY_SCHEMA, root = 'supabase') {
  return ['begin;', withoutTransaction(schemaSql(schema, root)), withoutTransaction(cutoverSql(schema, root)), 'commit;'].join('\n');
}
