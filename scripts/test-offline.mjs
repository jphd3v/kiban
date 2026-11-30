#!/usr/bin/env node
// Runs the emulator flows in airplane mode, once, and restores networking afterwards.
// Default: Go's smoke flow and each other game's bot flow in `e2e/gamebox/`. `--full`: Go's offline release
// flows `e2e/01`–`05` in place of the smoke flow. Needs Kiban Local installed (`npm run build:local`).
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { recordPass } from './lib/device-results.mjs';
import { maestroBin, maestroEnv } from './lib/maestro.mjs';
import { withLog } from './lib/quiet.mjs';

const full = process.argv.includes('--full');
const adb = join(process.env.ANDROID_HOME ?? `${process.env.HOME}/Library/Android/sdk`, 'platform-tools/adb');
const shell = (...args) => execFileSync(adb, ['shell', ...args], { stdio: 'inherit' });
const go = full
  ? readdirSync('e2e')
      .filter((f) => /^0[1-5]-.*\.yaml$/.test(f))
      .sort()
      .map((f) => `e2e/${f}`)
  : ['e2e/smoke.yaml'];
const flows = [
  ...go,
  'e2e/gamebox/01-gomoku-bot.yaml',
  'e2e/gamebox/02-mill-bot.yaml',
  'e2e/gamebox/03-chess-bot.yaml',
  'e2e/gamebox/04-xiangqi-bot.yaml',
  'e2e/gamebox/05-checkers-bot.yaml',
  'e2e/gamebox/06-reversi-bot.yaml',
];

try {
  shell('cmd', 'connectivity', 'airplane-mode', 'enable');
  shell('svc', 'wifi', 'disable');
  shell('svc', 'data', 'disable');
  const out = `e2e-output/${full ? 'full' : 'offline'}`;
  withLog(`${out}.log`, (stdio) =>
    execFileSync(
      maestroBin,
      [
        'test',
        '-e',
        'APP_ID=io.github.jphd3v.kiban.local',
        '--format',
        'JUNIT',
        '--output',
        `${out}.xml`,
        '--test-output-dir',
        out,
        ...flows,
      ],
      { stdio, env: maestroEnv },
    ),
  );
  recordPass('offline');
} finally {
  shell('cmd', 'connectivity', 'airplane-mode', 'disable');
  shell('svc', 'wifi', 'enable');
  shell('svc', 'data', 'enable');
}
