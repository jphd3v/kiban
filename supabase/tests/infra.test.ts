/**
 * `npm run infra` end to end: a stand-in Supabase Management API whose SQL runs on the
 * local database, a stand-in GitHub API, a fake `gh` and `keytool`, and a bare repository
 * as the GitHub remote.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import pg from 'pg';

const INFRA = resolve('scripts/infra.mjs');
const REF = 'abcdefghijklmnopqrst';
const REPORTS_PASSWORD = 'local-reports-login';
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

interface Supa {
  projects: { ref: string; name: string; organization_slug: string; status: string }[];
  auth: Record<string, unknown> & { external_anonymous_users_enabled: boolean };
  authWriteForbidden?: boolean;
  /** A scoped token without the Edge Functions permissions. */
  functionsForbidden?: boolean;
  dbSchema: string;
  /** Edge Functions by slug: the deploy's metadata and its files' names. */
  functions: Record<string, { metadata: Record<string, unknown>; files: string[] }>;
  /** Edge Function secrets: name to the SHA-256 of the value, as the API lists them. */
  secrets: Record<string, string>;
  calls: string[];
  /** The released app's project: its `go` schema, not split yet. The local database is split, so a split there is refused. */
  unsplit?: boolean;
  /** The SQL sent, in order. */
  queries: string[];
}
let supa: Supa;
const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
const servers: Server[] = [];
let supaUrl = '';
const dbPort = new URL(process.env.SUPABASE_DB_URL ?? 'postgresql://x@127.0.0.1:54322/postgres').port;

const parse = (raw: string) => {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return { raw };
  }
};

function listen(handler: (method: string, path: string, body: Record<string, unknown> | null) => Promise<[number, unknown]>) {
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      handler(req.method!, req.url!, parse(raw))
        .then(([status, json]) => {
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(json));
        })
        .catch((e: Error) => {
          res.writeHead(500);
          res.end(e.message);
        });
    });
  });
  servers.push(server);
  return new Promise<string>((r) =>
    server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${(server.address() as { port: number }).port}`)),
  );
}

before(async () => {
  await db.connect();
  supaUrl = await listen(async (method, path, body) => {
    supa.calls.push(`${method} ${path.replace(/\?.*/, '')}`);
    if (method === 'GET' && path === '/v1/projects') return [200, supa.projects];
    if (method === 'POST' && path === '/v1/projects') {
      const p = { ref: REF, name: String(body!.name), organization_slug: String(body!.organization_slug), status: 'COMING_UP' };
      supa.projects.push(p);
      return [201, p];
    }
    if (method === 'GET' && path === `/v1/projects/${REF}`) {
      const project = supa.projects.find((p) => p.ref === REF);
      if (!project) return [404, { message: 'Project not found' }];
      project.status = 'ACTIVE_HEALTHY';
      return [200, project];
    }
    if (path === `/v1/projects/${REF}/config/auth`) {
      if (method === 'PATCH' && supa.authWriteForbidden) return [403, { message: 'Missing required permission(s): project_admin_write' }];
      if (method === 'PATCH') Object.assign(supa.auth, body);
      return [200, supa.auth];
    }
    if (path === `/v1/projects/${REF}/postgrest`) {
      if (method === 'PATCH') supa.dbSchema = String(body!.db_schema);
      return [200, { db_schema: supa.dbSchema }];
    }
    if (method === 'POST' && path === `/v1/projects/${REF}/database/query`) {
      supa.queries.push(String(body!.query));
      if (supa.unsplit && String(body!.query).includes('as legacy')) return [201, [{ shared: false, game: false, legacy: true }]];
      // Each hosted query has a session of its own, so a failed one leaves no open transaction behind.
      const result = await db.query(String(body!.query)).catch(async (e) => {
        await db.query('rollback');
        return Promise.reject(e);
      });
      const last = Array.isArray(result) ? result[result.length - 1] : result;
      return [201, last.rows ?? []];
    }
    if (supa.functionsForbidden && (path.includes('/functions') || path.endsWith('/secrets')))
      return [
        403,
        { message: 'Missing required permission(s): edge_functions_read', error: { missing_permissions: ['edge_functions_read'] } },
      ];
    if (method === 'GET' && path.startsWith(`/v1/projects/${REF}/functions/`)) {
      const f = supa.functions[path.split('/').pop()!];
      return f ? [200, { slug: path.split('/').pop(), status: 'ACTIVE' }] : [404, { message: 'Function not found' }];
    }
    if (method === 'DELETE' && path.startsWith(`/v1/projects/${REF}/functions/`)) {
      const slug = path.split('/').pop()!;
      if (!supa.functions[slug]) return [404, { message: 'Function not found' }];
      delete supa.functions[slug];
      return [200, null];
    }
    if (method === 'POST' && path.startsWith(`/v1/projects/${REF}/functions/deploy?slug=`)) {
      // A multipart form: the metadata part, then one part per file.
      const raw = String(body!.raw);
      const metadata = JSON.parse(raw.match(/\{"name"[^\r\n]*\}/)![0]);
      const files = [...raw.matchAll(/name="file"; filename="([^"]+)"/g)].map((m) => m[1]);
      supa.functions[new URL(path, 'http://x').searchParams.get('slug')!] = { metadata, files };
      return [201, { status: 'ACTIVE' }];
    }
    if (path === `/v1/projects/${REF}/secrets`) {
      if (method === 'POST') {
        for (const s of body as unknown as { name: string; value: string }[]) {
          supa.secrets[s.name] = createHash('sha256').update(s.value).digest('hex');
        }
        return [201, null];
      }
      if (method === 'DELETE') {
        for (const name of body as unknown as string[]) delete supa.secrets[name];
        return [200, null];
      }
      return [200, Object.entries(supa.secrets).map(([name, value]) => ({ name, value }))];
    }
    if (path.startsWith(`/v1/projects/${REF}/api-keys`))
      return [200, [{ name: 'default', type: 'publishable', api_key: 'sb_publishable_test' }]];
    if (path === `/v1/projects/${REF}/config/database/pooler`) {
      return [
        200,
        [{ database_type: 'PRIMARY', db_host: '127.0.0.1', db_port: Number(dbPort), db_user: 'postgres', pool_mode: 'session' }],
      ];
    }
    return [404, { path }];
  });
});

const workspaces: string[] = [];

after(async () => {
  for (const root of workspaces) rmSync(root, { recursive: true, force: true });
  for (const s of servers) s.close();
  await db.end();
});

beforeEach(() => {
  supa = {
    projects: [],
    auth: { external_anonymous_users_enabled: true, smtp_host: 'smtp.example.com' },
    dbSchema: 'public,graphql_public',
    functions: {},
    secrets: {},
    calls: [],
    queries: [],
  };
});

/** A repository like this one, a bare "GitHub" remote, fake gh/keytool and an infra.env. */
function workspace(overrides: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'infra-'));
  workspaces.push(root);
  const repo = join(root, 'repo');
  const remote = join(root, 'remote.git');
  const home = join(root, 'home');
  const bin = join(root, 'bin');
  for (const d of [repo, home, bin]) mkdirSync(d, { recursive: true });
  cpSync('supabase/migrations', join(repo, 'supabase/migrations'), { recursive: true });
  if (existsSync('supabase/schemas')) cpSync('supabase/schemas', join(repo, 'supabase/schemas'), { recursive: true });
  cpSync('src/games/ids.json', join(repo, 'src/games/ids.json'));
  cpSync('supabase/hosted-games.json', join(repo, 'supabase/hosted-games.json'));
  cpSync('supabase/functions', join(repo, 'supabase/functions'), { recursive: true });
  writeFileSync(join(repo, 'app.config.ts'), 'export default {};\n');
  git(root, 'init', '-q', '--bare', '-b', 'main', remote);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.email', 'a@b.c');
  git(repo, 'config', 'user.name', 'A');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'Start');

  const state = join(root, 'gh-state.json');
  writeFileSync(state, JSON.stringify({ repo: null, remote, labels: [], secrets: {}, calls: [] }));
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env node
const fs = require('fs');
const s = JSON.parse(fs.readFileSync(process.env.GH_FAKE_STATE, 'utf8'));
const a = process.argv.slice(2);
s.calls.push(a.slice(0, 2).join(' '));
const save = () => fs.writeFileSync(process.env.GH_FAKE_STATE, JSON.stringify(s));
let out = '', code = 0;
if (a[0] === 'auth') {}
else if (a[0] === 'repo' && a[1] === 'view') { if (s.repo) out = JSON.stringify(s.repo); else { code = 1; process.stderr.write('Could not resolve'); } }
else if (a[0] === 'repo' && a[1] === 'create') s.repo = { visibility: a.includes('--private') ? 'PRIVATE' : 'PUBLIC', sshUrl: s.remote, url: 'https://github.com/' + a[2] };
else if (a[0] === 'label' && a[1] === 'list') out = JSON.stringify(s.labels.map((name) => ({ name })));
else if (a[0] === 'label' && a[1] === 'create') s.labels.push(a[2]);
else if (a[0] === 'secret' && a[1] === 'set') s.secrets[a[2]] = fs.readFileSync(0, 'utf8');
else { code = 2; process.stderr.write('unexpected gh ' + a.join(' ')); }
save(); process.stdout.write(out); process.exit(code);
`,
  );
  writeFileSync(join(bin, 'keytool'), '#!/bin/sh\ncase "$*" in *wrong-password*) exit 1;; esac\nexit 0\n');
  chmodSync(join(bin, 'gh'), 0o755);
  chmodSync(join(bin, 'keytool'), 0o755);
  writeFileSync(join(home, 'release.keystore'), 'not really a keystore');

  const values: Record<string, string> = {
    SUPABASE_ACCESS_TOKEN: 'sbp_test',
    SUPABASE_ORG_SLUG: 'family-org',
    SUPABASE_PROJECT_NAME: 'go',
    SUPABASE_REGION: 'eu-north-1',
    SUPABASE_DB_PASSWORD: 'database-password',
    GO_FAMILY_CODE: 'local-family',
    GO_REPORTS_DB_PASSWORD: REPORTS_PASSWORD,
    GITHUB_REPO: 'me/go-family',
    KIBAN_KEYSTORE_FILE: join(home, 'release.keystore'),
    KIBAN_KEYSTORE_PASSWORD: 'keystore-password',
    KIBAN_KEY_ALIAS: 'kiban',
    ...overrides,
  };
  const infraEnv = join(home, 'infra.env');
  writeFileSync(
    infraEnv,
    Object.entries(values)
      .map(([k, v]) => `${k}=${v}\n`)
      .join(''),
  );
  const ghState = () => JSON.parse(readFileSync(state, 'utf8'));
  return { root, repo, remote, home, bin, state, infraEnv, ghState };
}

function infra(w: ReturnType<typeof workspace>, args: string[] = [], env: Record<string, string> = {}) {
  return new Promise<{ code: number; out: string }>((done) => {
    const child = spawn(process.execPath, [INFRA, ...args], {
      cwd: w.repo,
      env: {
        NODE_ENV: 'test',
        PATH: `${w.bin}:${process.env.PATH}`,
        HOME: w.home,
        GO_INFRA_ENV: w.infraEnv,
        GO_INFRA_POLL_MS: '10',
        GO_SUPABASE_API: supaUrl,
        GH_FAKE_STATE: w.state,
        ...env,
      },
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => done({ code: code ?? 1, out }));
  });
}

describe('npm run infra', () => {
  it('plans a fresh deployment without changing anything', async () => {
    const w = workspace();
    const r = await infra(w, ['--plan']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /would create project go in family-org/);
    assert.match(r.out, /would create the private repository me\/go-family/);
    assert.deepEqual(
      supa.calls.filter((c) => !c.startsWith('GET')),
      [],
    );
    assert.equal(w.ghState().repo, null);
    assert.ok(!existsSync(join(w.repo, '.env.dev.local')));
  });

  it('creates everything, and a second run changes nothing', async () => {
    const w = workspace();
    const first = await infra(w);
    assert.equal(first.code, 0, first.out);

    assert.equal(supa.projects[0].status, 'ACTIVE_HEALTHY');
    assert.equal(supa.auth.external_anonymous_users_enabled, false);
    assert.match(String(supa.auth.mailer_templates_magic_link_content), /\{\{ \.Token \}\}/);
    assert.match(String(supa.auth.mailer_templates_confirmation_content), /\{\{ \.Token \}\}/);
    assert.deepEqual(supa.dbSchema.split(','), [
      'public',
      'graphql_public',
      'shoutan_app',
      'shoutan_app_go',
      'shoutan_app_gomoku',
      'shoutan_app_mill',
      'shoutan_app_chess',
      'shoutan_app_xiangqi',
      'shoutan_app_checkers',
      'shoutan_app_reversi',
    ]);
    const { rows } = await db.query(`select value from shoutan_app.settings where key = 'family_code'`);
    assert.equal(rows[0].value, 'local-family');

    assert.equal(
      readFileSync(join(w.repo, '.env.dev.local'), 'utf8'),
      `SUPABASE_URL=https://${REF}.supabase.co\nSUPABASE_PUBLISHABLE_KEY=sb_publishable_test\nSUPABASE_SCHEMA=shoutan_app\nSUPABASE_GO_SCHEMA=shoutan_app_go\nSUPABASE_GOMOKU_SCHEMA=shoutan_app_gomoku\nSUPABASE_MILL_SCHEMA=shoutan_app_mill\nSUPABASE_CHESS_SCHEMA=shoutan_app_chess\nSUPABASE_XIANGQI_SCHEMA=shoutan_app_xiangqi\nSUPABASE_CHECKERS_SCHEMA=shoutan_app_checkers\nSUPABASE_REVERSI_SCHEMA=shoutan_app_reversi\n`,
    );
    const reportsEnv = join(w.home, '.config/kiban/reports.env');
    assert.match(
      readFileSync(reportsEnv, 'utf8'),
      new RegExp(`GO_REPORTS_DATABASE_URL=postgresql://shoutan_app_reports:${REPORTS_PASSWORD}@127\\.0\\.0\\.1:${dbPort}/postgres`),
    );
    assert.equal(statSync(reportsEnv).mode & 0o777, 0o600);

    const gh = w.ghState();
    assert.equal(gh.repo.visibility, 'PRIVATE');
    assert.equal(gh.labels.length, 12);
    for (const l of ['from-app', 'size:S', 'size:M', 'size:L', 'priority:high', 'priority:medium', 'priority:low']) {
      assert.ok(gh.labels.includes(l), l);
    }
    // Only the report sync runs in Actions: no signing key or app settings go to GitHub.
    assert.deepEqual(Object.keys(gh.secrets), ['GO_REPORTS_DATABASE_URL']);
    assert.equal(git(w.root, '--git-dir', w.remote, 'rev-parse', 'main'), git(w.repo, 'rev-parse', 'main'));
    const local = JSON.parse(readFileSync(join(w.repo, '.claude/settings.local.json'), 'utf8'));
    assert.ok(local.permissions.deny.includes(`Read(/${w.infraEnv})`));
    assert.deepEqual(local.sandbox.filesystem.denyRead, [w.infraEnv, join(w.home, 'release.keystore')]);

    const before = supa.calls.filter((c) => !c.startsWith('GET')).length;
    const second = await infra(w);
    assert.equal(second.code, 0, second.out);
    assert.match(second.out, /Everything was already in place/);
    const writes = supa.calls.filter((c) => !c.startsWith('GET')).slice(before);
    assert.ok(
      writes.every((c) => c.endsWith('/database/query')),
      `only read queries on the second run: ${writes.join(', ')}`,
    );
  });

  it('recreates a deleted project from the same file', async () => {
    const w = workspace();
    assert.equal((await infra(w)).code, 0);
    supa.projects = [];
    supa.auth = { external_anonymous_users_enabled: true, smtp_host: 'smtp.example.com' };
    supa.dbSchema = 'public,graphql_public';
    const r = await infra(w);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /\+ create project go/);
    assert.equal(supa.auth.external_anonymous_users_enabled, false);
  });

  it("applies a new migration to the shared schema or Go's, by its folder", async () => {
    const w = workspace();
    assert.equal((await infra(w)).code, 0);
    for (const [folder, file] of [
      ['app', '29991231000001_infra_test.sql'],
      ['go', '29991231000000_infra_test.sql'],
    ]) {
      mkdirSync(join(w.repo, 'supabase/schemas', folder), { recursive: true });
      writeFileSync(join(w.repo, 'supabase/schemas', folder, file), 'create table public.infra_test (x int);\n');
    }
    try {
      const r = await infra(w);
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /\+ install 1 migration\(s\) into shoutan_app\n/);
      assert.match(r.out, /\+ install 1 migration\(s\) into shoutan_app_go\n/);
      for (const schema of ['shoutan_app', 'shoutan_app_go']) {
        assert.equal((await db.query(`select to_regclass('${schema}.infra_test') is not null as made`)).rows[0].made, true, schema);
      }
    } finally {
      await db.query(`drop table if exists shoutan_app.infra_test; drop table if exists shoutan_app_go.infra_test;
        delete from shoutan_app.applied_migrations where name = '29991231000001_infra_test';
        delete from shoutan_app_go.applied_migrations where name = '29991231000000_infra_test'`);
    }
  });

  it('installs a game with online play next to Go, and no schema for a game without it or one no released app holds', async () => {
    const w = workspace();
    assert.equal((await infra(w)).code, 0);
    const goBefore = (
      await db.query(`select (select count(*) from shoutan_app_go.applied_migrations)::int as ledger,
                             (select count(*) from shoutan_app_go.games)::int as games`)
    ).rows[0];
    writeFileSync(join(w.repo, 'src/games/ids.json'), '["go", "fake", "offline", "unreleased"]\n');
    writeFileSync(join(w.repo, 'supabase/hosted-games.json'), '["go", "fake"]\n');
    mkdirSync(join(w.repo, 'supabase/schemas/fake'), { recursive: true });
    writeFileSync(
      join(w.repo, 'supabase/schemas/fake/29991231000002_fake.sql'),
      'create table public.boards (id int primary key);\ncreate function public.board_count() returns bigint language sql as $$ select count(*) from public.boards $$;\n',
    );
    mkdirSync(join(w.repo, 'supabase/schemas/unreleased'), { recursive: true });
    writeFileSync(
      join(w.repo, 'supabase/schemas/unreleased/29991231000003_unreleased.sql'),
      'create table public.boards (id int primary key);\n',
    );
    try {
      const r = await infra(w);
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /\+ install 1 migration\(s\) into shoutan_app_fake\n/);
      assert.match(r.out, /\+ expose shoutan_app_fake to the app\n/);
      assert.doesNotMatch(r.out, /offline|unreleased/);
      assert.deepEqual(supa.dbSchema.split(','), [
        'public',
        'graphql_public',
        'shoutan_app',
        'shoutan_app_go',
        'shoutan_app_gomoku',
        'shoutan_app_mill',
        'shoutan_app_chess',
        'shoutan_app_xiangqi',
        'shoutan_app_checkers',
        'shoutan_app_reversi',
        'shoutan_app_fake',
      ]);
      const { rows } = await db.query(`select
          pg_get_userbyid((select relowner from pg_class where oid = 'shoutan_app_fake.boards'::regclass)) as table_owner,
          pg_get_userbyid((select proowner from pg_proc where oid = 'shoutan_app_fake.board_count()'::regprocedure)) as function_owner,
          pg_get_userbyid((select nspowner from pg_namespace where nspname = 'shoutan_app_fake')) as schema_owner,
          (select rolcanlogin from pg_roles where rolname = 'shoutan_app_fake_owner') as owner_logs_in,
          pg_has_role('shoutan_app_fake_owner', 'authenticated', 'member') as owner_reads_identity,
          has_function_privilege('shoutan_app_fake_owner', 'shoutan_app.is_player()', 'execute') as owner_checks_players,
          has_table_privilege('shoutan_app_reports', 'shoutan_app_fake.applied_migrations', 'select') as reports_read_ledger,
          has_table_privilege('shoutan_app_reports', 'shoutan_app_fake.boards', 'select') as reports_read_boards,
          has_table_privilege('authenticated', 'shoutan_app_fake.applied_migrations', 'select') as phones_read_ledger,
          (select array_agg(name) from shoutan_app_fake.applied_migrations) as ledger,
          to_regnamespace('shoutan_app_offline') is not null as offline_schema,
          to_regnamespace('shoutan_app_unreleased') is not null as unreleased_schema,
          (select count(*) from shoutan_app_go.applied_migrations)::int as go_ledger,
          (select count(*) from shoutan_app_go.games)::int as go_games`);
      assert.deepEqual(rows[0], {
        table_owner: 'shoutan_app_fake_owner',
        function_owner: 'shoutan_app_fake_owner',
        schema_owner: 'shoutan_app_fake_owner',
        owner_logs_in: false,
        owner_reads_identity: true,
        owner_checks_players: true,
        reports_read_ledger: true,
        reports_read_boards: false,
        phones_read_ledger: false,
        ledger: ['29991231000002_fake'],
        offline_schema: false,
        unreleased_schema: false,
        go_ledger: goBefore.ledger,
        go_games: goBefore.games,
      });
      assert.match(
        readFileSync(join(w.repo, '.env.dev.local'), 'utf8'),
        /\nSUPABASE_GO_SCHEMA=shoutan_app_go\nSUPABASE_FAKE_SCHEMA=shoutan_app_fake\n/,
      );
      assert.match(r.out, /✓ reports login connects/);

      const again = await infra(w);
      assert.equal(again.code, 0, again.out);
      assert.match(again.out, /Everything was already in place/);
    } finally {
      await db.query(`drop schema if exists shoutan_app_fake cascade;
        do $$ begin
          if exists (select 1 from pg_roles where rolname = 'shoutan_app_fake_owner') then
            drop owned by shoutan_app_fake_owner;
            drop role shoutan_app_fake_owner;
          end if;
        end $$`);
    }
  });

  describe('shared project', () => {
    const sharedMode = {
      SUPABASE_PROJECT_REF: REF,
      SUPABASE_ORG_SLUG: '',
      SUPABASE_PROJECT_NAME: '',
      SUPABASE_REGION: '',
      SUPABASE_DB_PASSWORD: '',
    };
    beforeEach(() => {
      supa.projects = [
        { ref: REF, name: 'apps', organization_slug: 'family-org', status: 'ACTIVE_HEALTHY' },
        { ref: 'otherappotherappothe', name: 'other-app', organization_slug: 'family-org', status: 'ACTIVE_HEALTHY' },
      ];
      supa.dbSchema = 'public,graphql_public,other_app';
    });

    it('installs Go into the existing project and leaves the rest alone', async () => {
      const w = workspace(sharedMode);
      const r = await infra(w);
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /✓ shared project apps/);
      assert.ok(!supa.calls.includes('POST /v1/projects'), 'never creates a project');
      assert.deepEqual(supa.dbSchema.split(','), [
        'public',
        'graphql_public',
        'other_app',
        'shoutan_app',
        'shoutan_app_go',
        'shoutan_app_gomoku',
        'shoutan_app_mill',
        'shoutan_app_chess',
        'shoutan_app_xiangqi',
        'shoutan_app_checkers',
        'shoutan_app_reversi',
      ]);
      assert.equal(supa.projects.length, 2);
    });

    it("stops exposing the split legacy schema, which would break the project's whole Data API", async () => {
      supa.dbSchema = 'public,graphql_public,other_app,go,go_other_app';
      const w = workspace(sharedMode);
      const r = await infra(w);
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /stop exposing go \(/);
      // Other apps' entries are not Go's to change, even when they don't exist here.
      assert.deepEqual(supa.dbSchema.split(','), [
        'public',
        'graphql_public',
        'other_app',
        'go_other_app',
        'shoutan_app',
        'shoutan_app_go',
        'shoutan_app_gomoku',
        'shoutan_app_mill',
        'shoutan_app_chess',
        'shoutan_app_xiangqi',
        'shoutan_app_checkers',
        'shoutan_app_reversi',
      ]);
    });

    describe("the released app's project", () => {
      beforeEach(() => {
        supa.unsplit = true;
        supa.dbSchema = 'public,graphql_public,other_app,go';
      });
      const splits = () => supa.queries.filter((q) => q.includes('$cutover$'));

      it('plans the split and says how to make it', async () => {
        const r = await infra(workspace(sharedMode), ['--plan']);
        assert.equal(r.code, 0, r.out);
        assert.match(r.out, /would split go into shoutan_app and shoutan_app_go, once go holds the released app's data: take a backup/);
        assert.deepEqual(splits(), []);
      });

      it('splits only when asked to, after a backup', async () => {
        const r = await infra(workspace(sharedMode));
        assert.notEqual(r.code, 0);
        assert.match(r.out, /take a backup and rehearse the restore .* then run npm run infra -- --split/);
        assert.deepEqual(splits(), []);
        assert.equal(supa.dbSchema, 'public,graphql_public,other_app,go', 'the released app keeps its Data API');
      });

      it('splits in one transaction with the legacy upgrade, after the Data API stops serving go', async () => {
        const r = await infra(workspace(sharedMode), ['--split']);
        // Here the targets exist already, so the cutover refuses, and the legacy upgrade before it goes too.
        assert.notEqual(r.code, 0);
        assert.match(r.out, /Target schemas already exist/);
        assert.equal((await db.query(`select to_regnamespace('go') is null as untouched`)).rows[0].untouched, true);
        const [sql] = splits();
        assert.equal(sql.match(/^begin;$/gm)?.length, 1);
        assert.ok(sql.indexOf('20261108120000_go_player_profiles') < sql.indexOf('$cutover$'), 'the legacy upgrade comes first');
        const cutover = sql.indexOf('$cutover$');
        assert.match(
          sql.slice(sql.lastIndexOf('set local search_path', cutover), cutover),
          /^set local search_path = go, public, extensions;/,
        );
        assert.equal(supa.dbSchema, 'public,graphql_public,other_app');
        assert.ok(
          supa.calls.indexOf(`PATCH /v1/projects/${REF}/postgrest`) < supa.calls.lastIndexOf(`POST /v1/projects/${REF}/database/query`),
        );
      });
    });

    it("adds the sign-in code to the project's emails and keeps another app's links", async () => {
      const other = '<p>Welcome to the other app</p><a href="{{ .ConfirmationURL }}">Open the other app</a>';
      supa.auth.mailer_templates_magic_link_content = other;
      const w = workspace(sharedMode);
      const r = await infra(w);
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /turn off anonymous sign-ins/);
      const magic = String(supa.auth.mailer_templates_magic_link_content);
      assert.ok(magic.startsWith(other), magic);
      assert.match(magic, /\{\{ \.Token \}\}/);
      assert.equal(supa.auth.external_anonymous_users_enabled, false);
    });

    it('asks for a mail server when the project has none', async () => {
      delete supa.auth.smtp_host;
      const w = workspace(sharedMode);
      const r = await infra(w);
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, new RegExp(`set up custom SMTP at https://supabase.com/dashboard/project/${REF}/auth/smtp`));
    });

    it('lists the sign-in changes to make by hand when the token may not change auth settings', async () => {
      supa.authWriteForbidden = true;
      const w = workspace(sharedMode);
      const r = await infra(w);
      assert.equal(r.code, 0, r.out);
      assert.match(
        r.out,
        new RegExp(
          `Sign-in needs changes by hand at https://supabase.com/dashboard/project/${REF}/auth/providers: turn off anonymous sign-ins`,
        ),
      );
      assert.equal(supa.auth.external_anonymous_users_enabled, true);
      assert.deepEqual(
        supa.dbSchema.split(','),
        [
          'public',
          'graphql_public',
          'other_app',
          'shoutan_app',
          'shoutan_app_go',
          'shoutan_app_gomoku',
          'shoutan_app_mill',
          'shoutan_app_chess',
          'shoutan_app_xiangqi',
          'shoutan_app_checkers',
          'shoutan_app_reversi',
        ],
        'the rest is still set up',
      );
    });

    it('never recreates a missing shared project', async () => {
      supa.projects = supa.projects.filter((p) => p.ref !== REF);
      const w = workspace(sharedMode);
      const r = await infra(w);
      assert.notEqual(r.code, 0);
      assert.match(r.out, /never creates or replaces a shared project/);
      assert.ok(!supa.calls.includes('POST /v1/projects'));
    });
  });

  it('keeps working once the repository is public', async () => {
    const w = workspace();
    const state = w.ghState();
    state.repo = { visibility: 'PUBLIC', sshUrl: w.remote, url: 'x' };
    writeFileSync(w.state, JSON.stringify(state));
    const r = await infra(w);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /me\/go-family exists \(public\)/);
    assert.equal(w.ghState().repo.visibility, 'PUBLIC');
  });

  it('refuses before touching anything when the file is incomplete or the key does not open', async () => {
    const incomplete = workspace({ GO_FAMILY_CODE: '', GITHUB_REPO: '' });
    const r1 = await infra(incomplete);
    assert.match(r1.out, /lacks GO_FAMILY_CODE, GITHUB_REPO/);
    const wrongKey = workspace({ KIBAN_KEYSTORE_PASSWORD: 'wrong-password' });
    const r2 = await infra(wrongKey);
    assert.match(r2.out, /does not open with KIBAN_KEYSTORE_PASSWORD and alias kiban/);
    const guessable = workspace({ GO_FAMILY_CODE: 'short-code' });
    const r3 = await infra(guessable);
    assert.match(r3.out, /GO_FAMILY_CODE needs 12\+ characters/);
    assert.deepEqual(supa.calls, []);
  });

  it("writes Kiban's signing key for its builds, which agents cannot read and GitHub never gets", async () => {
    const w = workspace();
    const r = await infra(w);
    assert.equal(r.code, 0, r.out);
    assert.equal(
      readFileSync(join(w.repo, '.env.signing.kiban.local'), 'utf8'),
      `GO_KEYSTORE_FILE=${join(w.home, 'release.keystore')}\nGO_KEYSTORE_PASSWORD=keystore-password\nGO_KEY_ALIAS=kiban\nGO_KEY_PASSWORD=keystore-password\n`,
    );
    assert.ok(!existsSync(join(w.repo, '.env.signing.local')));
    assert.deepEqual(Object.keys(w.ghState().secrets), ['GO_REPORTS_DATABASE_URL']);
    const local = JSON.parse(readFileSync(join(w.repo, '.claude/settings.local.json'), 'utf8'));
    assert.ok(local.sandbox.filesystem.denyRead.includes(join(w.home, 'release.keystore')));
  });

  it('checks the Google Play service account key, which agents cannot read and GitHub never gets', async () => {
    const key = (w: ReturnType<typeof workspace>, json: object) => {
      writeFileSync(join(w.home, 'play.json'), JSON.stringify(json));
      return join(w.home, 'play.json');
    };
    const notAKey = workspace({ GO_PLAY_SERVICE_ACCOUNT_FILE: '' });
    writeFileSync(notAKey.infraEnv, `GO_PLAY_SERVICE_ACCOUNT_FILE=${key(notAKey, { type: 'authorized_user' })}\n`, { flag: 'a' });
    assert.match((await infra(notAKey)).out, /is not a service account's JSON key/);
    assert.deepEqual(supa.calls, []);

    const w = workspace();
    const json = { type: 'service_account', client_email: 'uploader@example.com', private_key: 'not really' };
    writeFileSync(w.infraEnv, `GO_PLAY_SERVICE_ACCOUNT_FILE=${key(w, json)}\n`, { flag: 'a' });
    const r = await infra(w);
    assert.equal(r.code, 0, r.out);
    assert.ok(!('PLAY_SERVICE_ACCOUNT_JSON' in w.ghState().secrets));
    const local = JSON.parse(readFileSync(join(w.repo, '.claude/settings.local.json'), 'utf8'));
    assert.ok(local.sandbox.filesystem.denyRead.includes(join(w.home, 'play.json')));
  });

  describe('push notifications', () => {
    const fcm = {
      type: 'service_account',
      project_id: 'shoutan-push',
      client_email: 'push@example.com',
      private_key: 'x',
      token_uri: 'https://t',
    };
    const app = (package_name: string) => ({ client_info: { android_client_info: { package_name } } });
    const services = (...packages: string[]) => ({ project_info: { project_id: 'shoutan-push' }, client: packages.map(app) });
    function withPush(
      json = services(
        'io.github.jphd3v.shoutan',
        'io.github.jphd3v.shoutan.dev',
        'io.github.jphd3v.shoutan.local',
        'io.github.jphd3v.kiban',
        'io.github.jphd3v.kiban.dev',
      ),
    ) {
      const w = workspace();
      writeFileSync(join(w.home, 'fcm.json'), JSON.stringify(fcm));
      writeFileSync(join(w.home, 'google-services.json'), JSON.stringify(json));
      writeFileSync(
        w.infraEnv,
        `GO_FCM_KEY_FILE=${join(w.home, 'fcm.json')}\nGO_GOOGLE_SERVICES_FILE=${join(w.home, 'google-services.json')}\n`,
        { flag: 'a' },
      );
      return w;
    }
    let hadNet = false;
    before(async () => {
      hadNet = (await db.query(`select 1 from pg_extension where extname = 'pg_net'`)).rowCount === 1;
    });
    // The local database would otherwise call the made-up project after every move in the other tests.
    afterEach(async () => {
      await db.query(`delete from shoutan_app.settings where key like 'push\\_%'`);
      if (!hadNet) await db.query('drop extension if exists pg_net');
    });

    it('deploys shoutan-push with its secrets and switches the triggers on; a second run changes nothing', async () => {
      const w = withPush();
      const first = await infra(w);
      assert.equal(first.code, 0, first.out);
      assert.deepEqual(supa.functions, {
        'shoutan-push': {
          metadata: { name: 'shoutan-push', entrypoint_path: 'index.ts', verify_jwt: false },
          files: ['index.ts', 'push.ts'],
        },
      });
      const sha = (value: string) => createHash('sha256').update(value).digest('hex');
      const settings = Object.fromEntries(
        (await db.query(`select key, value from shoutan_app.settings where key like 'push\\_%'`)).rows.map((r) => [r.key, r.value]),
      );
      assert.deepEqual(supa.secrets, {
        SHOUTAN_FCM_KEY: sha(JSON.stringify(fcm)),
        SHOUTAN_PUSH_SECRET: sha(settings.push_secret),
        SHOUTAN_SCHEMA: sha('shoutan_app'),
      });
      assert.equal(settings.push_url, `https://${REF}.supabase.co/functions/v1/shoutan-push`);
      assert.equal((await db.query(`select 1 from pg_extension where extname = 'pg_net'`)).rowCount, 1);

      assert.match(readFileSync(join(w.repo, '.env.prod.local'), 'utf8'), /GO_GOOGLE_SERVICES_FILE=.*google-services\.json\n/);
      const local = JSON.parse(readFileSync(join(w.repo, '.claude/settings.local.json'), 'utf8'));
      assert.ok(local.sandbox.filesystem.denyRead.includes(join(w.home, 'fcm.json')));

      const before = supa.calls.filter((c) => !c.startsWith('GET')).length;
      const second = await infra(w);
      assert.equal(second.code, 0, second.out);
      assert.match(second.out, /Everything was already in place/);
      const writes = supa.calls.filter((c) => !c.startsWith('GET')).slice(before);
      assert.ok(
        writes.every((c) => c.endsWith('/database/query')),
        `only read queries on the second run: ${writes.join(', ')}`,
      );
    });

    it('removes go-push and its secrets once the database calls shoutan-push, and leaves other secrets alone', async () => {
      supa.functions['go-push'] = { metadata: { name: 'go-push' }, files: ['index.ts', 'push.ts'] };
      Object.assign(supa.secrets, { GO_FCM_KEY: 'a', GO_PUSH_SECRET: 'b', GO_SHARED_SCHEMA: 'c', GO_GAME_SCHEMA: 'd', OTHER_APP_KEY: 'e' });
      const r = await infra(withPush());
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /\+ remove the Edge Function go-push, which shoutan-push replaced\n/);
      assert.match(r.out, /\+ remove the secrets GO_FCM_KEY, GO_PUSH_SECRET, GO_SHARED_SCHEMA, GO_GAME_SCHEMA, which only go-push used\n/);
      assert.deepEqual(Object.keys(supa.functions), ['shoutan-push']);
      assert.deepEqual(Object.keys(supa.secrets).sort(), ['OTHER_APP_KEY', 'SHOUTAN_FCM_KEY', 'SHOUTAN_PUSH_SECRET', 'SHOUTAN_SCHEMA']);
      // The database was switched to the new function before the old one went.
      assert.ok(
        supa.calls.lastIndexOf('POST /v1/projects/abcdefghijklmnopqrst/database/query') <
          supa.calls.indexOf('DELETE /v1/projects/abcdefghijklmnopqrst/functions/go-push'),
      );
    });

    it('says which permissions a scoped token lacks, and leaves the trigger off', async () => {
      supa.functionsForbidden = true;
      const r = await infra(withPush());
      assert.notEqual(r.code, 0);
      assert.match(r.out, /may not manage Edge Functions and their secrets \(it lacks edge_functions_read\)/);
      assert.doesNotMatch(r.out, /at async/, 'no stack trace');
      const { rowCount } = await db.query(`select 1 from shoutan_app.settings where key = 'push_url'`);
      assert.equal(rowCount, 0);
    });

    it('refuses a google-services.json without every app, before touching anything', async () => {
      const r = await infra(withPush(services('io.github.jphd3v.shoutan', 'io.github.jphd3v.shoutan.dev', 'io.github.jphd3v.kiban')));
      assert.match(r.out, /has no Android app io\.github\.jphd3v\.kiban\.dev/);
      assert.deepEqual(supa.calls, []);
    });
  });

  it('will not run inside an agent session', async () => {
    const w = workspace();
    const r = await infra(w, [], { CLAUDECODE: '1' });
    assert.match(r.out, /run it yourself, not from an agent/);
    assert.deepEqual(supa.calls, []);
  });
});
