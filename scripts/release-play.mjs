#!/usr/bin/env node
// Builds Kiban from HEAD and sends it to Google Play's internal testing track from your own computer:
//
//   npm run release:play                   build Kiban, check, upload
//   npm run release:play -- --upload-only  upload the bundle already built for HEAD
//
// It needs JAVA_HOME (Java 21), Ruby 3 with `bundle install` done (fastlane comes from Gemfile.lock),
// the app's signing settings (.env.signing.kiban.local) and
// .env.prod.local (npm run infra), and the Google Play key named by GO_PLAY_SERVICE_ACCOUNT_FILE in
// infra.env. Run it yourself, not from an agent.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { parseEnv } from 'node:util';
import { INFRA_ENV } from './lib/config.mjs';

// The Play package, as fastlane/Fastfile fixes it.
const PACKAGE = 'io.github.jphd3v.kiban';
const uploadOnly = process.argv.includes('--upload-only');

const stop = (problem) => {
  console.error(`Stopped: ${problem}`);
  process.exit(1);
};
const prefix = 'kiban-prod-';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const run = (cmd, args, env = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } });
  if (r.status !== 0) stop(`${cmd} ${args.join(' ')} failed`);
};

if (process.env.CLAUDECODE || process.env.CODEX_SANDBOX || process.env.CODEX_SANDBOX_NETWORK_DISABLED || process.env.GO_AGENT) {
  stop('npm run release:play signs with your release key and uploads with your Google Play key: run it yourself, not from an agent');
}
if (git('status', '--porcelain')) stop('commit or stash your changes first: the build is made from HEAD as committed');
if (spawnSync('git', ['fetch', '-q', 'origin', 'main'], { stdio: 'inherit' }).status !== 0) stop('could not fetch origin');
if (spawnSync('git', ['merge-base', '--is-ancestor', 'HEAD', 'origin/main']).status !== 0) {
  stop('HEAD is not on origin/main: push it first. The version code is the commit count, and Play takes each one once');
}
const code = Number(git('rev-list', '--count', 'HEAD'));

if (!process.env.JAVA_HOME && !uploadOnly) stop('set JAVA_HOME to Java 21');
const ruby = spawnSync('ruby', ['-e', 'print RUBY_VERSION'], { encoding: 'utf8' });
if (ruby.status !== 0 || !ruby.stdout.startsWith('3.')) {
  stop(`fastlane needs Ruby 3 first on PATH (found ${ruby.stdout || 'none'}); 3.3 is known to work`);
}
if (spawnSync('bundle', ['check'], { stdio: 'ignore' }).status !== 0) {
  stop('fastlane is not installed for this Ruby: run `bundle config set --local path vendor/bundle` and `bundle install`');
}

if (!existsSync(INFRA_ENV)) stop(`${INFRA_ENV} is missing`);
const keyPath = parseEnv(readFileSync(INFRA_ENV, 'utf8')).GO_PLAY_SERVICE_ACCOUNT_FILE?.replace(/^~(?=\/)/, homedir());
if (!keyPath || !existsSync(keyPath)) stop(`set GO_PLAY_SERVICE_ACCOUNT_FILE in ${INFRA_ENV} to the Google Play key`);

if (!uploadOnly) {
  run(process.execPath, ['scripts/check-hosted-schema.mjs']);
  if (existsSync('dist')) for (const f of readdirSync('dist').filter((n) => n.startsWith(prefix))) rmSync(`dist/${f}`);
  run(process.execPath, ['scripts/build-apk.mjs', 'prod', 'kiban'], {
    APP_VERSION_CODE: String(code),
    ARCHS: 'arm64-v8a,armeabi-v7a',
    BUNDLE: 'true',
  });
}

// The bundle is the prod app, built from HEAD with this version code.
const manifestFile = (existsSync('dist') ? readdirSync('dist') : []).find((f) => f.startsWith(prefix) && f.endsWith(`-${code}.apk.json`));
if (!manifestFile) stop(`no prod build for version code ${code} in dist/: run without --upload-only`);
const manifest = JSON.parse(readFileSync(`dist/${manifestFile}`, 'utf8'));
const aab = `dist/${manifestFile.replace(/\.apk\.json$/, '.aab')}`;
if (manifest.applicationId !== PACKAGE) stop(`the bundle is ${manifest.applicationId}, not ${PACKAGE}`);
if (manifest.versionCode !== code || manifest.commit !== git('rev-parse', 'HEAD')) stop('the bundle in dist/ was not built from HEAD');
if (!existsSync(aab) || createHash('sha256').update(readFileSync(aab)).digest('hex') !== manifest.bundleSha256) {
  stop(`${aab} differs from the one built`);
}

run('bundle', ['exec', 'fastlane', 'android', 'internal', `aab:${aab}`, `version_code:${code}`], {
  PLAY_SERVICE_ACCOUNT_JSON: readFileSync(keyPath, 'utf8'),
  FASTLANE_OPT_OUT_USAGE: 'YES',
  FASTLANE_SKIP_UPDATE_CHECK: 'YES',
  FASTLANE_HIDE_CHANGELOG: 'YES',
});
console.log(`\nKiban ${manifest.version} (${code}) is on the internal testing track. Add release notes in Play Console if you want any.`);
