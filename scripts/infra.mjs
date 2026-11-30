#!/usr/bin/env node
// Creates or repairs the whole hosted deployment from one file outside the repository:
// ~/.config/kiban/infra.env (template: infra/infra.env.example). Run it from the repository root:
//
//   npm run infra -- --plan     show what would change, change nothing
//   npm run infra               create what is missing, repair what drifted
//   npm run infra -- --split    also split the released app's `go` schema, after a backup
//
// Safe to run any number of times. After deleting the Supabase project or the GitHub
// repository, run it again to recreate them (data is not recreated: a new project starts
// empty). Run it yourself, not from an agent: it uses your Supabase token and your gh login.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { PUSH_FUNCTION, pushFiles, pushSource } from './lib/push.mjs';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { parseEnv } from 'node:util';
import pg from 'pg';
import { authChanges, hasOwnMail } from './lib/auth-config.mjs';
import { INFRA_ENV, REPORTS_ENV } from './lib/config.mjs';
import {
  APP_SCHEMA,
  GAME_IDS,
  GO_SCHEMA,
  LEGACY_SCHEMA,
  gameSchema,
  hostedSchemas,
  ledgerNamesFor,
  migrationNamesFor,
  schemaSql,
  splitSql,
} from './lib/schema.mjs';
import { supabaseManagement } from './lib/supabase-management.mjs';

// The shared schema and every hosted game with online play; a game without migrations gets no schema.
const HOSTED = hostedSchemas();
const POLL_MS = Number(process.env.GO_INFRA_POLL_MS ?? 10_000);
const plan = process.argv.includes('--plan');
const splitting = process.argv.includes('--split');
const LABELS = {
  'from-app': ['C5DEF5', 'Sent from the app'],
  bug: ['D73A4A', 'Something is wrong'],
  crash: ['B60205', 'Error or crash reported automatically'],
  idea: ['A2EEEF', 'A suggestion'],
  family: ['FBCA04', 'From the family app (Go)'],
  dev: ['EDEDED', 'From Kiban Dev'],
  'size:S': ['C2E0C6', 'Small: an hour or two'],
  'size:M': ['FEF2C0', 'Medium: about a day'],
  'size:L': ['F9D0C4', 'Large: several days, or needs splitting'],
  'priority:high': ['B60205', 'The owner wants this next'],
  'priority:medium': ['FBCA04', 'Normal priority (an issue without a priority counts as this)'],
  'priority:low': ['C5DEF5', 'Nice to have, after the rest'],
};
// The apps a google-services.json must cover; each app's Local build may be added too, for the emulator, and
// apps no longer released may stay.
const PUSH_PACKAGES = ['io.github.jphd3v.kiban', 'io.github.jphd3v.kiban.dev'];
// Go's own push function and its secrets, which shoutan-push replaced; removed once nothing calls them.
const RETIRED_FUNCTIONS = ['go-push'];
const RETIRED_SECRETS = ['GO_FCM_KEY', 'GO_PUSH_SECRET', 'GO_SHARED_SCHEMA', 'GO_GAME_SCHEMA'];
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const REQUIRED = [
  'SUPABASE_ACCESS_TOKEN',
  'GO_FAMILY_CODE',
  'GO_REPORTS_DB_PASSWORD',
  'GITHUB_REPO',
  'KIBAN_KEYSTORE_FILE',
  'KIBAN_KEYSTORE_PASSWORD',
  'KIBAN_KEY_ALIAS',
];

let changes = 0;
const ok = (what) => console.log(`  ✓ ${what}`);
const change = (what) => {
  changes++;
  console.log(`  ${plan ? 'would' : '+'} ${what}`);
};
const stop = (problems) => {
  console.error(`\nStopped:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
};
const sqlText = (s) => `'${String(s).replaceAll("'", "''")}'`;

// ── Inputs ────────────────────────────────────────────────────────────────────
if (process.env.CLAUDECODE || process.env.CODEX_SANDBOX || process.env.CODEX_SANDBOX_NETWORK_DISABLED || process.env.GO_AGENT) {
  stop(['npm run infra uses your own Supabase token and GitHub login: run it yourself, not from an agent']);
}
if (!existsSync('app.config.ts') || !existsSync('supabase/migrations')) stop(['run this from the repository root']);
if (!existsSync(INFRA_ENV)) stop([`${INFRA_ENV} is missing: copy infra/infra.env.example there and fill it in`]);
const env = parseEnv(readFileSync(INFRA_ENV, 'utf8'));
// Shared mode: Go lives as schemas in an existing project that other apps also use.
// Otherwise Go gets a project of its own, created by name when missing.
const shared = Boolean(env.SUPABASE_PROJECT_REF);
const required = [
  ...REQUIRED,
  ...(shared ? [] : ['SUPABASE_ORG_SLUG', 'SUPABASE_PROJECT_NAME', 'SUPABASE_REGION', 'SUPABASE_DB_PASSWORD']),
];
const missing = required.filter((k) => !env[k]);
if (missing.length) stop([`${INFRA_ENV} lacks ${missing.join(', ')}`]);
const problems = [];
if (!/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPO)) problems.push('GITHUB_REPO must look like owner/name');
if (!/^[A-Za-z0-9_-]{16,}$/.test(env.GO_REPORTS_DB_PASSWORD)) problems.push('GO_REPORTS_DB_PASSWORD needs 16+ letters, digits, - or _');
// The database can't count wrong guesses (a refused code rolls back with its call), so the code's length is the defence.
if (env.GO_FAMILY_CODE.length < 12) problems.push('GO_FAMILY_CODE needs 12+ characters: anyone with the app can try codes');
const expandHome = (path) => path.replace(/^~(?=\/)/, homedir());
const checkKeystore = (keystore, password, alias, prefix, name) => {
  if (!existsSync(keystore)) {
    problems.push(
      `the signing key ${keystore} is missing. Restore it from your backup; only for a first setup create one with:\n` +
        `    keytool -genkeypair -v -storetype PKCS12 -keystore ${keystore} -alias ${alias} -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=${name}"`,
    );
  } else if (spawnSync('keytool', ['-list', '-keystore', keystore, '-storepass', password, '-alias', alias]).status !== 0) {
    problems.push(`the signing key ${keystore} does not open with ${prefix}_KEYSTORE_PASSWORD and alias ${alias}`);
  }
};
const keystore = expandHome(env.KIBAN_KEYSTORE_FILE);
checkKeystore(keystore, env.KIBAN_KEYSTORE_PASSWORD, env.KIBAN_KEY_ALIAS, 'KIBAN', 'Kiban');
// Optional: the Google Play service account's JSON key, which `npm run release:play` uploads with.
const playKey = env.GO_PLAY_SERVICE_ACCOUNT_FILE ? expandHome(env.GO_PLAY_SERVICE_ACCOUNT_FILE) : undefined;
if (playKey) {
  let key;
  try {
    key = JSON.parse(readFileSync(playKey, 'utf8'));
  } catch {
    problems.push(`the Google Play key ${playKey} is missing or not JSON`);
  }
  if (key && !(key.type === 'service_account' && key.client_email && key.private_key))
    problems.push(`the Google Play key ${playKey} is not a service account's JSON key`);
}
// Optional: push notifications. The Firebase service account's JSON key, which shoutan-push sends with,
// and the Firebase project's google-services.json, which the app is built with.
const fcmKeyFile = env.GO_FCM_KEY_FILE ? expandHome(env.GO_FCM_KEY_FILE) : undefined;
const googleServicesFile = env.GO_GOOGLE_SERVICES_FILE ? expandHome(env.GO_GOOGLE_SERVICES_FILE) : undefined;
let fcmKey;
if (fcmKeyFile) {
  try {
    fcmKey = readFileSync(fcmKeyFile, 'utf8');
    const key = JSON.parse(fcmKey);
    if (!(key.type === 'service_account' && key.project_id && key.client_email && key.private_key && key.token_uri))
      problems.push(`the Firebase key ${fcmKeyFile} is not a service account's JSON key`);
  } catch {
    problems.push(`the Firebase key ${fcmKeyFile} is missing or not JSON`);
  }
}
if (googleServicesFile) {
  let services;
  try {
    services = JSON.parse(readFileSync(googleServicesFile, 'utf8'));
  } catch {
    problems.push(`${googleServicesFile} is missing or not JSON`);
  }
  const packages = (services?.client ?? []).map((c) => c.client_info?.android_client_info?.package_name);
  const absent = PUSH_PACKAGES.filter((p) => !packages.includes(p));
  if (services && absent.length)
    problems.push(`${googleServicesFile} has no Android app ${absent.join(' or ')}: add it in the Firebase console`);
  const keyProject = fcmKey && problems.length === 0 ? JSON.parse(fcmKey).project_id : undefined;
  if (services && keyProject && services.project_info?.project_id !== keyProject)
    problems.push(`${googleServicesFile} and the Firebase key belong to different Firebase projects`);
}
if (problems.length) stop(problems);

const repo = env.GITHUB_REPO;
console.log(plan ? 'Plan: nothing will be changed.\n' : '');

// ── Supabase ──────────────────────────────────────────────────────────────────
console.log('Supabase');
const sb = supabaseManagement({ token: env.SUPABASE_ACCESS_TOKEN });
// A shared project is fetched by ref: a token limited to that project cannot list projects.
async function sharedProject() {
  try {
    const p = await sb.project(env.SUPABASE_PROJECT_REF);
    return p.status === 'REMOVED' ? undefined : p;
  } catch (e) {
    if (/: 404 /.test(e.message)) return undefined;
    throw e;
  }
}
let project;
if (shared) project = await sharedProject();
else {
  const named = (await sb.projects()).filter(
    (p) => p.status !== 'REMOVED' && p.name === env.SUPABASE_PROJECT_NAME && p.organization_slug === env.SUPABASE_ORG_SLUG,
  );
  if (named.length > 1) stop([`more than one project named ${env.SUPABASE_PROJECT_NAME} in ${env.SUPABASE_ORG_SLUG}`]);
  project = named[0];
}
if (project) ok(`${shared ? 'shared ' : ''}project ${project.name} (${project.ref})`);
else if (shared) {
  stop([
    `the shared project ${env.SUPABASE_PROJECT_REF} does not exist. npm run infra never creates or replaces a shared project, ` +
      'because other apps live in it. Create or restore it, or set SUPABASE_PROJECT_REF to the right one.',
  ]);
} else {
  change(`create project ${env.SUPABASE_PROJECT_NAME} in ${env.SUPABASE_ORG_SLUG} (${env.SUPABASE_REGION})`);
  if (!plan) {
    project = await sb.createProject({
      name: env.SUPABASE_PROJECT_NAME,
      organizationSlug: env.SUPABASE_ORG_SLUG,
      dbPass: env.SUPABASE_DB_PASSWORD,
      region: env.SUPABASE_REGION,
    });
  }
}

let supabaseUrl;
let publishableKey;
let authByHand;
let noMail;
let reportsUrl;
if (project) {
  const ref = project.ref;
  supabaseUrl = `https://${ref}.supabase.co`;
  if (['INACTIVE', 'PAUSING'].includes(project.status)) {
    stop([`the project is paused: restore it at https://supabase.com/dashboard/project/${ref}, then run this again`]);
  }
  if (!plan && project.status !== 'ACTIVE_HEALTHY') {
    process.stdout.write('  … waiting for the project to start');
    for (let i = 0; (await sb.project(ref)).status !== 'ACTIVE_HEALTHY'; i++) {
      if (i > 90) stop(['the project did not become healthy within 15 minutes; check the dashboard and run this again']);
      process.stdout.write('.');
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    console.log('');
  }

  // Project-wide: email codes for everyone, and no anonymous users (Go's database refuses them too).
  const auth = await sb.authConfig(ref);
  const { patch, changes: authWork } = authChanges(auth);
  if (!authWork.length) ok('email sign-in with a code; anonymous sign-ins off');
  for (const c of authWork) change(c);
  if (authWork.length && !plan) {
    try {
      await sb.updateAuthConfig(ref, patch);
    } catch (e) {
      // A scoped token needs project admin rights to change auth settings; doing it by hand is simpler.
      if (!/: 403 /.test(e.message)) throw e;
      authByHand = { url: `https://supabase.com/dashboard/project/${ref}/auth/providers`, changes: authWork };
      console.log('  ! this token may not change auth settings; make these changes by hand');
    }
  }
  if (!hasOwnMail(auth)) {
    noMail = `https://supabase.com/dashboard/project/${ref}/auth/smtp`;
    console.log('  ! no mail server of its own: sign-in codes reach only the project team');
  }

  const [splitState] = await sb.query(
    ref,
    `select to_regclass('${APP_SCHEMA}.applied_migrations') is not null as shared,
            to_regclass('${GO_SCHEMA}.applied_migrations') is not null as game,
            to_regnamespace('${LEGACY_SCHEMA}') is not null as legacy`,
  );
  let split = splitState.shared && splitState.game;
  let schemaReady = true;

  // The Data API's schemas. An exposed schema that does not exist stops it for every app in the
  // project (PGRST002), so the legacy schema goes before the split drops it, and the hosted ones
  // come once they exist. Only the exact legacy schema is ours to remove.
  const exposeSchemas = async (hosted) => {
    const exposed = (await sb.postgrestConfig(ref)).db_schema.split(',').map((s) => s.trim());
    const stale = exposed.filter((s) => s === LEGACY_SCHEMA);
    if (stale.length) change(`stop exposing ${stale.join(', ')} (they are no longer used by the app)`);
    const unexposed = hosted ? HOSTED.filter((s) => !exposed.includes(s)) : [];
    const wanted = [...exposed.filter((s) => !stale.includes(s)), ...unexposed];
    if (hosted && !unexposed.length) ok(`${HOSTED.join(', ')} exposed to the app`);
    else if (unexposed.length) change(`expose ${unexposed.join(', ')} to the app`);
    if (!plan && wanted.join(',') !== exposed.join(',')) await sb.updatePostgrestConfig(ref, { db_schema: wanted.join(',') });
  };

  if (!split) {
    // The split ends the released app's access to its data, and only a backup undoes it.
    if (splitState.legacy && !splitting) {
      const why = `${LEGACY_SCHEMA} holds the released app's data: take a backup and rehearse the restore (docs/releasing.md, "The cutover"), then run npm run infra -- --split`;
      if (!plan) stop([why]);
      change(`split ${LEGACY_SCHEMA} into ${APP_SCHEMA} and ${GO_SCHEMA}, once ${why}`);
      schemaReady = false;
    } else {
      if (!plan) await exposeSchemas(false);
      change(`split ${LEGACY_SCHEMA} into ${APP_SCHEMA} and ${GO_SCHEMA}`);
      if (plan) schemaReady = false;
      else {
        await sb.query(ref, splitSql(LEGACY_SCHEMA));
        split = true;
      }
    }
  }

  if (!split) change(`install the later migrations into ${HOSTED.join(', ')}`);
  else {
    for (const targetSchema of HOSTED) {
      const [exists] = await sb.query(ref, `select to_regclass('${targetSchema}.applied_migrations') is not null as installed`);
      const applied = new Set(
        exists.installed ? (await sb.query(ref, `select name from ${targetSchema}.applied_migrations`)).map((r) => r.name) : [],
      );
      const expected = migrationNamesFor(targetSchema);
      const pending = expected.filter((name) => !applied.has(name));
      if (!pending.length) ok(`${targetSchema} has all ${expected.length} migrations`);
      else {
        change(`install ${pending.length} migration(s) into ${targetSchema}`);
        if (plan) schemaReady = false;
        else await sb.query(ref, schemaSql(targetSchema));
      }
    }
  }

  await exposeSchemas(split);

  if (!schemaReady) change('set the family code after installing the schema');
  else {
    const [row] = await sb.query(
      ref,
      `select (select value from ${APP_SCHEMA}.settings where key = 'family_code') = ${sqlText(env.GO_FAMILY_CODE)} as same`,
    );
    if (row?.same) ok('family code');
    else {
      change('set the family code');
      if (!plan) {
        await sb.query(
          ref,
          `insert into ${APP_SCHEMA}.settings (key, value) values ('family_code', ${sqlText(env.GO_FAMILY_CODE)})
           on conflict (key) do update set value = excluded.value`,
        );
      }
    }
  }

  const keys = await sb.apiKeys(ref);
  publishableKey = keys.find((k) => k.type === 'publishable')?.api_key;
  if (!publishableKey) stop([`no publishable key: create one at https://supabase.com/dashboard/project/${ref}/settings/api-keys`]);

  const poolers = await sb.pooler(ref);
  const pooler = (Array.isArray(poolers) ? poolers : [poolers]).find((p) => p.database_type === 'PRIMARY');
  if (!pooler) stop(['no connection pooler reported for the project']);
  // Session mode lives on port 5432 of the pooler host; the reports login needs real transactions.
  const port = pooler.pool_mode === 'session' ? pooler.db_port : 5432;
  const reportsRole = `${APP_SCHEMA}_reports`;
  const user = pooler.db_user.includes('.') ? `${reportsRole}.${pooler.db_user.split('.').slice(1).join('.')}` : reportsRole;
  reportsUrl = `postgresql://${user}:${env.GO_REPORTS_DB_PASSWORD}@${pooler.db_host}:${port}/postgres`;

  const works = await reportsLoginWorks(reportsUrl);
  if (works) ok('reports login connects and reads the migration ledger');
  else {
    change(`set the ${reportsRole} login password`);
    if (!plan) {
      await sb.query(ref, `alter role ${reportsRole} password ${sqlText(env.GO_REPORTS_DB_PASSWORD)}`);
      if (!(await reportsLoginWorks(reportsUrl))) stop([`the reports login still cannot connect through ${pooler.db_host}:${port}`]);
    }
  }

  if (fcmKey) {
    if (schemaReady) await setUpPush(ref, APP_SCHEMA).catch(pushTokenTooNarrow);
    else change('set up push notifications after installing the schema');
  } else if (schemaReady) {
    const [push] = await sb.query(ref, `select value from ${APP_SCHEMA}.settings where key = 'push_url'`);
    const retired = RETIRED_FUNCTIONS.find((slug) => push?.value?.endsWith(`/functions/v1/${slug}`));
    if (retired)
      stop([
        `the database still calls ${retired}, which can't send for the split schemas: set GO_FCM_KEY_FILE so ${PUSH_FUNCTION} replaces it`,
      ]);
  }
}

/** A scoped token may not manage Edge Functions; the trigger stays off until it can, since push_url is written last. */
function pushTokenTooNarrow(e) {
  if (!/: 403 /.test(e.message)) throw e;
  const missing = e.message
    .match(/"missing_permissions":\[([^\]]*)\]/)?.[1]
    .replaceAll('"', '')
    .replaceAll(',', ', ');
  stop([
    `the Supabase token may not manage Edge Functions and their secrets${missing ? ` (it lacks ${missing})` : ''}. ` +
      'Give it Edge Functions and Secrets, read and write, and run this again. Until then no move sends a notification.',
  ]);
}

/**
 * Push notifications: pg_net, which the database's `notify_player` calls shoutan-push with; the function
 * itself, redeployed when its source changes; its environment values; the function's address and secret in
 * the shared settings, which switch the games' triggers on; and then the removal of what it replaced.
 */
async function setUpPush(ref, sharedSchema) {
  const [net] = await sb.query(ref, `select exists (select 1 from pg_extension where extname = 'pg_net') as installed`);
  if (net.installed) ok('pg_net');
  else {
    change(`turn on pg_net, which ${PUSH_FUNCTION} is called with (an extension for the whole project)`);
    if (!plan) await sb.query(ref, 'create extension if not exists pg_net');
  }

  const rows = await sb.query(ref, `select key, value from ${sharedSchema}.settings where key like 'push\\_%'`);
  const settings = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const secret = settings.push_secret ?? randomBytes(32).toString('hex');

  // Before the deploy, so the new source never runs without its environment values.
  const have = new Map((await sb.secrets(ref)).map((s) => [s.name, s.value]));
  const want = { SHOUTAN_FCM_KEY: fcmKey, SHOUTAN_PUSH_SECRET: secret, SHOUTAN_SCHEMA: sharedSchema };
  const stale = Object.keys(want).filter((name) => have.get(name) !== sha256(want[name]));
  if (!stale.length) ok(`${PUSH_FUNCTION}'s secrets`);
  else {
    change(`set ${stale.join(', ')} for ${PUSH_FUNCTION}`);
    if (!plan)
      await sb.setSecrets(
        ref,
        stale.map((name) => ({ name, value: want[name] })),
      );
  }

  const files = pushFiles();
  const source = pushSource();
  const deployed = await sb.edgeFunction(ref, PUSH_FUNCTION);
  if (deployed && settings.push_source === source) ok(`${PUSH_FUNCTION} is deployed`);
  else {
    change(`${deployed ? 'update' : 'deploy'} the Edge Function ${PUSH_FUNCTION}`);
    // The database calls it with its own secret, not a user's token.
    if (!plan) await sb.deployFunction(ref, PUSH_FUNCTION, files, { entrypoint_path: 'index.ts', verify_jwt: false });
  }

  const wanted = { push_url: `${supabaseUrl}/functions/v1/${PUSH_FUNCTION}`, push_secret: secret, push_source: source };
  const differ = Object.keys(wanted).filter((k) => settings[k] !== wanted[k]);
  if (!differ.length) ok(`the database calls ${PUSH_FUNCTION} after each move`);
  else {
    change(`have the database call ${PUSH_FUNCTION} after each move`);
    if (!plan) {
      const values = differ.map((k) => `(${sqlText(k)}, ${sqlText(wanted[k])})`).join(', ');
      await sb.query(
        ref,
        `insert into ${sharedSchema}.settings (key, value) values ${values} on conflict (key) do update set value = excluded.value`,
      );
    }
  }

  for (const slug of RETIRED_FUNCTIONS) {
    if (!(await sb.edgeFunction(ref, slug))) continue;
    change(`remove the Edge Function ${slug}, which ${PUSH_FUNCTION} replaced`);
    if (!plan) await sb.deleteFunction(ref, slug);
  }
  const retired = RETIRED_SECRETS.filter((name) => have.has(name));
  if (retired.length) {
    change(`remove the secrets ${retired.join(', ')}, which only ${RETIRED_FUNCTIONS.join(', ')} used`);
    if (!plan) await sb.deleteSecrets(ref, retired);
  }
}

async function reportsLoginWorks(url) {
  const db = new pg.Client({ connectionString: url });
  try {
    await db.connect();
    for (const schema of HOSTED) {
      const applied = new Set((await db.query(`select name from ${schema}.applied_migrations`)).rows.map((r) => r.name));
      if (!ledgerNamesFor(schema).every((name) => applied.has(name))) return false;
    }
    return true;
  } catch {
    return false;
  } finally {
    await db.end().catch(() => {});
  }
}

// ── Local settings ────────────────────────────────────────────────────────────
console.log('\nLocal settings');
const envFile = (values) =>
  Object.entries(values)
    .map(([k, v]) => `${k}=${v}\n`)
    .join('');
const hosted = {
  SUPABASE_URL: supabaseUrl,
  SUPABASE_PUBLISHABLE_KEY: publishableKey,
  SUPABASE_SCHEMA: APP_SCHEMA,
  ...Object.fromEntries(
    GAME_IDS.filter((id) => HOSTED.includes(gameSchema(id))).map((id) => [`SUPABASE_${id.toUpperCase()}_SCHEMA`, gameSchema(id)]),
  ),
  ...(googleServicesFile && { GO_GOOGLE_SERVICES_FILE: googleServicesFile }),
};
const files = [
  ['.env.dev.local', hosted],
  ['.env.prod.local', hosted],
  [
    '.env.signing.kiban.local',
    {
      GO_KEYSTORE_FILE: keystore,
      GO_KEYSTORE_PASSWORD: env.KIBAN_KEYSTORE_PASSWORD,
      GO_KEY_ALIAS: env.KIBAN_KEY_ALIAS,
      GO_KEY_PASSWORD: env.KIBAN_KEY_PASSWORD || env.KIBAN_KEYSTORE_PASSWORD,
    },
  ],
  [REPORTS_ENV, { GO_REPORTS_DATABASE_URL: reportsUrl, GO_SCHEMAS: APP_SCHEMA }],
];
for (const [path, values] of files) {
  if (Object.values(values).some((v) => v === undefined)) {
    change(`write ${path} once the project exists`);
    continue;
  }
  const content = envFile(values);
  if (existsSync(path) && readFileSync(path, 'utf8') === content) ok(path);
  else {
    change(`write ${path}`);
    if (!plan) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content, { mode: 0o600 });
      chmodSync(path, 0o600);
    }
  }
}

// ── GitHub ────────────────────────────────────────────────────────────────────
console.log('\nGitHub');
const gh = (args, input) => spawnSync('gh', args, { encoding: 'utf8', input });
if (gh(['auth', 'status']).status !== 0) stop(['gh is not signed in: run `gh auth login`']);
const view = gh(['repo', 'view', repo, '--json', 'visibility,sshUrl,url']);
let info = view.status === 0 ? JSON.parse(view.stdout) : null;
if (info) ok(`${repo} exists (${info.visibility.toLowerCase()})`);
else {
  change(`create the private repository ${repo}`);
  if (!plan) {
    const created = gh(['repo', 'create', repo, '--private']);
    if (created.status !== 0) stop([`could not create ${repo}: ${created.stderr.trim()}`]);
    info = JSON.parse(gh(['repo', 'view', repo, '--json', 'visibility,sshUrl,url']).stdout);
  }
}

if (info) {
  const git = (...a) => spawnSync('git', a, { encoding: 'utf8' });
  const origin = git('remote', 'get-url', 'origin');
  const remoteUrl = env.GITHUB_REMOTE_URL || info.sshUrl;
  if (origin.status === 0) ok(`origin is ${origin.stdout.trim()}`);
  else {
    change(`add origin ${remoteUrl}`);
    if (!plan) git('remote', 'add', 'origin', remoteUrl);
  }
  const heads = git('ls-remote', '--heads', plan && origin.status !== 0 ? remoteUrl : 'origin', 'main');
  if (heads.status === 0 && heads.stdout.trim()) ok('main is on GitHub');
  else {
    change('push main');
    if (!plan) {
      const pushed = git('push', 'origin', 'main');
      if (pushed.status !== 0) stop([`could not push main: ${pushed.stderr.trim()}`]);
    }
  }

  const current = gh(['label', 'list', '--repo', repo, '--json', 'name', '--limit', '200']);
  const have = new Set(current.status === 0 ? JSON.parse(current.stdout).map((l) => l.name) : []);
  const absent = Object.keys(LABELS).filter((l) => !have.has(l));
  if (!absent.length) ok('issue labels');
  for (const name of absent) {
    change(`create label ${name}`);
    if (!plan) gh(['label', 'create', name, '--repo', repo, '--color', LABELS[name][0], '--description', LABELS[name][1], '--force']);
  }

  // Only the report sync runs in Actions; releases are built and signed on the owner's computer.
  const secrets = { GO_REPORTS_DATABASE_URL: reportsUrl };
  // GitHub never shows secret values back, so they are rewritten on every run (not counted as a change).
  if (Object.values(secrets).some((v) => v === undefined)) change('set the Actions secrets once the project exists');
  else if (plan) console.log(`  ↻ would rewrite ${Object.keys(secrets).length} Actions secrets`);
  else {
    for (const [name, value] of Object.entries(secrets)) {
      const r = gh(['secret', 'set', name, '--repo', repo], value);
      if (r.status !== 0) stop([`could not set secret ${name}: ${r.stderr.trim()}`]);
    }
    console.log(`  ↻ rewrote ${Object.keys(secrets).length} Actions secrets`);
  }
}

// ── Claude Code ───────────────────────────────────────────────────────────────
console.log('\nClaude Code');
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
// No agent may read the owner's secrets (the Read rule covers Claude's file tools, denyRead the
// sandboxed commands).
const localPath = `${root}/.claude/settings.local.json`;
const local = existsSync(localPath) ? JSON.parse(readFileSync(localPath, 'utf8')) : {};
const secretsOnDisk = [INFRA_ENV, keystore, ...[playKey, fcmKeyFile].filter(Boolean)];
const wantedLocal = {
  ...local,
  permissions: {
    ...local.permissions,
    deny: [...new Set([...(local.permissions?.deny ?? []), ...secretsOnDisk.map((p) => `Read(/${p})`)])],
  },
  sandbox: {
    ...local.sandbox,
    filesystem: {
      ...local.sandbox?.filesystem,
      denyRead: [...new Set([...(local.sandbox?.filesystem?.denyRead ?? []), ...secretsOnDisk])],
    },
  },
};
if (JSON.stringify(local) === JSON.stringify(wantedLocal)) ok('agents here cannot read the owner secrets');
else {
  change('hide the owner secrets from agents here (.claude/settings.local.json)');
  if (!plan) {
    mkdirSync(dirname(localPath), { recursive: true });
    writeFileSync(localPath, JSON.stringify(wantedLocal, null, 2) + '\n', { mode: 0o600 });
  }
}

console.log(
  `\n${plan ? `${changes} change(s) planned.` : changes ? 'Done.' : 'Everything was already in place.'}` +
    (authByHand ? `\nSign-in needs changes by hand at ${authByHand.url}: ${authByHand.changes.join('; ')}.` : '') +
    (noMail
      ? `\nFamily sign-in needs a mail server: set up custom SMTP at ${noMail} (another app in the project may already have one), then run npm run status.`
      : '') +
    (plan ? '' : '\nNext: npm run build:dev builds a Kiban Dev APK, and npm run release:play sends Kiban to Google Play.'),
);
