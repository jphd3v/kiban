#!/usr/bin/env node
// Refuses to continue when a hosted schema lacks a migration from this checkout, or when the push Edge
// Function deployed is not this checkout's: release builds never deploy it, `npm run infra` does.
import pg from 'pg';
import { reportsDatabaseUrl } from './lib/config.mjs';
import { pushSource } from './lib/push.mjs';
import { APP_SCHEMA, hostedSchemas, ledgerNamesFor } from './lib/schema.mjs';

const db = new pg.Client({ connectionString: reportsDatabaseUrl() });
await db.connect();
try {
  for (const schema of hostedSchemas()) {
    let applied;
    try {
      applied = new Set((await db.query(`select name from ${schema}.applied_migrations`)).rows.map((r) => r.name));
    } catch (e) {
      if (e.code !== '42P01') throw e;
      console.error(`${schema} is not installed. Run \`npm run infra\` to install it.`);
      process.exit(1);
    }
    const wanted = ledgerNamesFor(schema);
    const missing = wanted.filter((m) => !applied.has(m));
    if (missing.length) {
      console.error(`${schema} is missing ${missing.join(', ')}.`);
      console.error('Run `npm run infra` to install the missing migrations.');
      process.exit(1);
    }
    console.log(`${schema} has all ${wanted.length} migrations.`);
  }
  const deployed = (await db.query(`select ${APP_SCHEMA}.deployed_push_source() as source`)).rows[0].source;
  if (!deployed) console.log('The project has no push notifications set up.');
  else if (deployed !== pushSource()) {
    console.error('shoutan-push on the project is not the one in this checkout. Run `npm run infra` to deploy it.');
    process.exit(1);
  } else console.log('shoutan-push is deployed from this checkout.');
} finally {
  await db.end();
}
