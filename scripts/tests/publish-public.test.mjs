import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';

const script = resolve('scripts/publish-public.mjs');
const AUTHOR = 'Owner <1+owner@users.noreply.github.com>';
const temps = [];
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A private repository with one commit of `files`. */
function repo(files) {
  const dir = mkdtempSync(join(tmpdir(), 'publish-'));
  temps.push(dir);
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'owner@example.com');
  git('config', 'user.name', 'Owner');
  git('config', 'kiban.publicAuthor', AUTHOR);
  git('config', 'kiban.privateTerms', 'Jane Q Owner, acme-corp');
  for (const [path, text] of Object.entries({ 'package.json': '{"version":"1.0.0"}', ...files })) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  git('add', '-A');
  git('commit', '-q', '-m', 'private work');
  return { dir, git };
}
const owner = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !['CLAUDECODE', 'CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED', 'GO_AGENT'].includes(k)),
);
const publish = (dir, ...args) => spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', env: owner });

describe('publishing the source', () => {
  it('commits the source without the private automation, as the public author, one commit per publish', () => {
    const { dir, git } = repo({
      'src/a.ts': 'export const a = 1;\n',
      '.github/workflows/x.yml': 'on: push\n',
      '.claude/settings.json': '{}',
      'fastlane/Fastfile': 'lane :internal do\nend\n',
      Gemfile: "gem 'fastlane'\n",
      'Gemfile.lock': 'GEM\n',
      '.husky/pre-push': 'exit 0\n',
    });
    assert.equal(publish(dir).status, 0);
    assert.deepEqual(git('ls-tree', '-r', '--name-only', 'public').split('\n'), ['package.json', 'src/a.ts']);
    assert.equal(git('log', '-1', '--format=%an <%ae>|%cn <%ce>', 'public'), `${AUTHOR}|${AUTHOR}`);
    writeFileSync(join(dir, 'src/a.ts'), 'export const a = 2;\n');
    git('commit', '-qam', 'more private work');
    git('commit', '-q', '--allow-empty', '-m', 'and more');
    assert.equal(publish(dir).status, 0);
    assert.equal(git('rev-list', '--count', 'public'), '2');
    assert.match(publish(dir).stdout, /Nothing new/);
  });

  it('refuses secrets, environment files and private addresses, and changes nothing', () => {
    for (const files of [
      { 'src/k.ts': `const key = "${'sb_secret'}_abcdefghijklmnop";\n` },
      { '.env.prod.local': 'SUPABASE_URL=x\n' },
      { 'docs/a.md': 'Written by Jane Q. Owner at ACME-Corp\n' },
      // Built from two parts, so this file never holds a private-looking address the real check would refuse.
      { 'docs/b.md': `Mail me at jane.doe@${'acme-corp'}.com\n` },
    ]) {
      const { dir, git } = repo(files);
      const r = publish(dir);
      assert.equal(r.status, 1, Object.keys(files)[0]);
      assert.match(r.stderr, /Not published/);
      assert.equal(git('branch', '--list', 'public'), '');
    }
  });

  it('publishes the address Google Play’s pre-launch crawler types, which is public', () => {
    const { dir } = repo({ 'src/a.ts': "const crawler = 'CrawlerRobo@gmail.com';\n" });
    assert.equal(publish(dir, '--dry-run').status, 0);
  });

  it('an agent may run the dry run but not publish', () => {
    const { dir, git } = repo({ 'src/a.ts': 'export {};\n' });
    const asAgent = (...args) =>
      spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', env: { ...owner, CLAUDECODE: '1' } });
    assert.equal(asAgent('--dry-run').status, 0);
    const r = asAgent();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /owner’s step/);
    assert.equal(git('branch', '--list', 'public'), '');
  });

  it('with --each-commit, adds one public commit per private commit since the last publish', () => {
    const { dir, git } = repo({ 'src/a.ts': 'export const a = 1;\n' });
    assert.equal(publish(dir).status, 0);
    writeFileSync(join(dir, 'src/a.ts'), 'export const a = 2;\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'Change a\n\nWhy it changed.', '--date', '2026-12-01T10:00:00+02:00');
    mkdirSync(join(dir, '.github'));
    writeFileSync(join(dir, '.github/x.yml'), 'on: push\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'Private automation only');
    writeFileSync(join(dir, 'src/b.ts'), 'export const b = 1;\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'Add b');
    const sources = git('rev-list', '--reverse', 'HEAD~3..HEAD').split('\n');

    const dry = publish(dir, '--dry-run', '--each-commit');
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /Change a/);
    assert.equal(git('rev-list', '--count', 'public'), '1');

    assert.equal(publish(dir, '--each-commit').status, 0);
    assert.equal(git('log', '--format=%s', 'public~2..public'), 'Add b\nChange a');
    assert.equal(git('log', '-1', '--format=%B', 'public~1'), `Change a\n\nWhy it changed.\n\nSource of ${sources[0].slice(0, 12)}.`);
    assert.equal(git('log', '-1', '--format=%aI', 'public~1'), '2026-12-01T10:00:00+02:00');
    assert.equal(git('log', '--format=%an <%ae>|%cn <%ce>', 'public~2..public').split('\n')[0], `${AUTHOR}|${AUTHOR}`);
    assert.deepEqual(git('ls-tree', '-r', '--name-only', 'public').split('\n'), ['package.json', 'src/a.ts', 'src/b.ts']);
    assert.match(publish(dir, '--each-commit').stdout, /Nothing new/);
  });

  it('with --each-commit, refuses a secret in a commit since the last publish, even one removed later, and a private message', () => {
    for (const [file, text, message] of [
      ['src/k.ts', `const key = "${'sb_secret'}_abcdefghijklmnop";\n`, 'Add key'],
      ['src/c.ts', 'export {};\n', 'Thanks to Jane Q Owner'],
    ]) {
      const { dir, git } = repo({ 'src/a.ts': 'export {};\n' });
      assert.equal(publish(dir).status, 0);
      writeFileSync(join(dir, file), text);
      git('add', '-A');
      git('commit', '-q', '-m', message);
      git('rm', '-q', file);
      git('commit', '-q', '-m', 'Remove it');
      const r = publish(dir, '--each-commit');
      assert.equal(r.status, 1, message);
      assert.match(r.stderr, /Not published/);
      assert.equal(git('rev-list', '--count', 'public'), '1');
    }
  });

  it('a dry run changes nothing', () => {
    const { dir, git } = repo({ 'src/a.ts': 'export {};\n' });
    assert.equal(publish(dir, '--dry-run').status, 0);
    assert.equal(git('branch', '--list', 'public'), '');
  });
});
