import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';

const script = resolve('scripts/release-play.mjs');
const temps = [];
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
const owner = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !['CLAUDECODE', 'CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED', 'GO_AGENT'].includes(k)),
);
const release = (cwd, env = owner) => spawnSync(process.execPath, [script], { cwd, encoding: 'utf8', env });

/** A checkout with a GitHub-like origin, its main pushed. */
function checkout() {
  const root = mkdtempSync(join(tmpdir(), 'release-play-'));
  temps.push(root);
  const dir = join(root, 'repo');
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q', '--bare', '-b', 'main', 'origin.git');
  git('init', '-q', '-b', 'main', dir);
  const here = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  here('config', 'user.email', 'owner@example.com');
  here('config', 'user.name', 'Owner');
  here('remote', 'add', 'origin', join(root, 'origin.git'));
  writeFileSync(join(dir, 'a.txt'), 'a\n');
  here('add', '-A');
  here('commit', '-q', '-m', 'first');
  here('push', '-q', 'origin', 'main');
  return { dir, git: here };
}

describe('npm run release:play', () => {
  it('will not run inside an agent session', () => {
    const r = release(checkout().dir, { ...owner, CLAUDECODE: '1' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /run it yourself, not from an agent/);
  });

  it('builds only what is committed and pushed, since Play takes each version code once', () => {
    const { dir, git } = checkout();
    writeFileSync(join(dir, 'a.txt'), 'changed\n');
    assert.match(release(dir).stderr, /commit or stash your changes first/);
    git('commit', '-qam', 'not pushed');
    assert.match(release(dir).stderr, /HEAD is not on origin\/main: push it first/);
  });
});
