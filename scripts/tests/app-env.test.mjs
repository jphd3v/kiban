import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { APP_SETTINGS, appSettingsEnv } from '../lib/app-env.mjs';

describe('the app settings of a hosted build', () => {
  it('cover every variable app.config.ts reads', () => {
    const source = readFileSync('app.config.ts', 'utf8');
    const read = [...source.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((m) => m[1]);
    const setByScripts = ['APP_BUILD', 'APP_VARIANT', 'APP_VERSION_CODE'];
    assert.deepEqual(
      read.filter((k) => !setByScripts.includes(k) && !APP_SETTINGS.includes(k)),
      [],
    );
    assert.match(source, /process\.env\[`SUPABASE_\$\{g\.toUpperCase\(\)\}_SCHEMA`\]/);
    for (const id of JSON.parse(readFileSync('src/games/ids.json', 'utf8')))
      assert.ok(APP_SETTINGS.includes(`SUPABASE_${id.toUpperCase()}_SCHEMA`));
  });

  it('take each value from the settings file and leave the rest empty', () => {
    const env = appSettingsEnv({ SUPABASE_URL: 'https://example.supabase.co', OTHER: 'x' });
    assert.equal(env.SUPABASE_URL, 'https://example.supabase.co');
    assert.equal(env.SUPABASE_SCHEMA, '');
    assert.equal(env.GO_GOOGLE_SERVICES_FILE, '');
    assert.equal(env.OTHER, undefined);
    assert.deepEqual(Object.keys(env), APP_SETTINGS);
  });
});
