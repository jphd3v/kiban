import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import GAME_IDS from '../../src/games/ids.json' with { type: 'json' };
import {
  APP_SCHEMA,
  CUTOVER_MIGRATION,
  GAME_SCHEMAS,
  GO_SCHEMA,
  LEGACY_SCHEMA,
  HOSTED_GAME_IDS,
  hostedSchemas,
  localSchemas,
  ledgerNamesFor,
  migrationNamesFor,
  schemaSql,
} from '../lib/schema.mjs';

describe('hosted schema routing', () => {
  it('gives every listed game its own schema', () => {
    assert.deepEqual(
      GAME_SCHEMAS,
      GAME_IDS.map((id) => `shoutan_app_${id}`),
    );
    assert.ok(GAME_SCHEMAS.includes(GO_SCHEMA));
  });

  it('keeps pre-cutover upgrades together and routes split migrations by name', () => {
    const legacy = migrationNamesFor(LEGACY_SCHEMA);
    const shared = migrationNamesFor(APP_SCHEMA);
    const go = migrationNamesFor(GO_SCHEMA);

    assert.ok(legacy.includes('20261108120000_go_player_profiles'));
    assert.ok(!shared.some((name) => legacy.includes(name)), 'no history file routes to the shared schema');
    assert.ok(go.includes('20261108120000_go_player_profiles'));
    assert.ok(!go.some((name) => name.includes('_app_')));
  });

  it('uses the owner and reports role for each target schema', () => {
    assert.match(schemaSql(APP_SCHEMA), /alter table %I.%I owner to %I/);
    assert.match(schemaSql(APP_SCHEMA), /shoutan_app_reports/);
    assert.match(schemaSql(GO_SCHEMA), /shoutan_app_go_owner/);
    assert.match(schemaSql(GO_SCHEMA), /shoutan_app_reports/);
    assert.match(schemaSql(LEGACY_SCHEMA), /go_owner/);
    assert.match(schemaSql(LEGACY_SCHEMA), /go_reports/);
  });

  it("installs later migrations from each schema's own folder, after the history", () => {
    const root = mkdtempSync(join(tmpdir(), 'schemas-'));
    try {
      cpSync('supabase/migrations', join(root, 'migrations'), { recursive: true });
      for (const [folder, file] of [
        ['app', '29991231000000_shared.sql'],
        ['go', '29991231000001_go.sql'],
      ]) {
        mkdirSync(join(root, 'schemas', folder), { recursive: true });
        writeFileSync(join(root, 'schemas', folder, file), 'create table public.x (x int);\n');
      }
      assert.deepEqual(migrationNamesFor(APP_SCHEMA, root), ['29991231000000_shared']);
      assert.deepEqual(migrationNamesFor(GO_SCHEMA, root), [...migrationNamesFor(LEGACY_SCHEMA), '29991231000001_go']);
      assert.deepEqual(migrationNamesFor(LEGACY_SCHEMA, root), migrationNamesFor(LEGACY_SCHEMA));
      assert.deepEqual(ledgerNamesFor(APP_SCHEMA, root), ['29991231000000_shared', CUTOVER_MIGRATION]);
      assert.match(schemaSql(APP_SCHEMA, root), /create table shoutan_app\.x/);
      assert.match(schemaSql(GO_SCHEMA, root), /create table shoutan_app_go\.x/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('hosts the shared schema and every released game with migrations; installs every listed one locally', () => {
    assert.deepEqual(hostedSchemas(), [
      APP_SCHEMA,
      GO_SCHEMA,
      'shoutan_app_gomoku',
      'shoutan_app_mill',
      'shoutan_app_chess',
      'shoutan_app_xiangqi',
      'shoutan_app_checkers',
      'shoutan_app_reversi',
    ]);
    assert.deepEqual(localSchemas(), [
      APP_SCHEMA,
      GO_SCHEMA,
      'shoutan_app_gomoku',
      'shoutan_app_mill',
      'shoutan_app_chess',
      'shoutan_app_xiangqi',
      'shoutan_app_checkers',
      'shoutan_app_reversi',
    ]);
    assert.ok(
      HOSTED_GAME_IDS.every((id) => GAME_IDS.includes(id)),
      'every hosted game is listed in ids.json',
    );
    assert.throws(() => migrationNamesFor('shoutan_app_shogi'), /Unknown hosted schema/);
  });

  it('gives a game its own owner role, created when missing, and the shared checks', () => {
    const sql = schemaSql(GO_SCHEMA);
    assert.match(sql, /create role shoutan_app_go_owner nologin inherit/);
    assert.match(sql, /create schema if not exists shoutan_app_go authorization shoutan_app_go_owner/);
    assert.match(sql, /grant execute on function shoutan_app\.is_player\(\).* to shoutan_app_go_owner/);
    assert.doesNotMatch(schemaSql(APP_SCHEMA), /grant usage on schema shoutan_app to shoutan_app_owner/);
  });
});
