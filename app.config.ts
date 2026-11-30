import { execSync } from 'node:child_process';
import type { ConfigContext, ExpoConfig } from 'expo/config';
import KNOWN_GAMES from './src/games/ids.json';
import HOSTED_GAMES from './supabase/hosted-games.json';

/**
 * APP_BUILD picks the app, from BUILDS (default: kiban):
 * - kiban: Kiban (棋盤, the game board), the app with every game in src/games/ids.json.
 * An app may hold any of the games; each opens on the Games screen. Every build uses the same backend.
 * The package is the app's permanent identity: Android ties it to the signing key.
 * The scheme opens a game from a link or a launcher shortcut, as <scheme>://<game>/<id>.
 * Only a build with push gets google-services.json: Gradle refuses one that doesn't list the build's package.
 *
 * APP_VARIANT picks which backend a build talks to and lets the variants install side by side:
 * - local: "<name> Local", the emulator against the local Supabase stack (default)
 * - dev:   "<name> Dev", for trying a version before it is promoted to prod
 * - prod:  "<name>", the stable app the family uses
 * Dev and prod share the same online schemas, so they play each other.
 * SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are read at build time. Without them the
 * build plays offline only; feedback and error reports wait on the phone.
 * Each game's online data is in the schema shoutan_app_<game>, or SUPABASE_<GAME>_SCHEMA.
 * GO_GOOGLE_SERVICES_FILE names the Firebase project's google-services.json, kept outside the
 * repository; without it the build gets no push notifications.
 */
const BUILDS = {
  kiban: {
    games: KNOWN_GAMES,
    name: 'Kiban',
    id: 'io.github.jphd3v.kiban',
    icon: '-kiban',
    mark: '棋盤',
    scheme: 'kiban',
    push: true,
    released: true,
  },
} as const;
type BuildId = keyof typeof BUILDS;

const VARIANTS = {
  local: { name: ' Local', id: '.local', icon: '-local' },
  dev: { name: ' Dev', id: '.dev', icon: '-dev' },
  prod: { name: '', id: '', icon: '' },
} as const;
type Variant = keyof typeof VARIANTS;

const buildId = (process.env.APP_BUILD ?? 'kiban') as BuildId;
if (!Object.hasOwn(BUILDS, buildId)) throw new Error(`APP_BUILD must be one of ${Object.keys(BUILDS).join(', ')}`);
const app = BUILDS[buildId];
const variant = (process.env.APP_VARIANT ?? 'local') as Variant;
if (!Object.hasOwn(VARIANTS, variant)) throw new Error(`APP_VARIANT must be one of ${Object.keys(VARIANTS).join(', ')}`);

if (!app.released && variant !== 'local') throw new Error(`${app.name} builds only as local until it is released`);
const games: string[] = [...app.games];
const unhosted = games.filter((g) => !(HOSTED_GAMES as string[]).includes(g));
if (variant !== 'local' && unhosted.length)
  throw new Error(
    `${app.name} holds ${unhosted.join(', ')}, which the hosted project lacks: add it to supabase/hosted-games.json and run npm run infra`,
  );
const name = app.name + VARIANTS[variant].name;
const id = app.id + VARIANTS[variant].id;
const icon = app.icon + VARIANTS[variant].icon;

/** Local builds default to commit count; hosted builds require an explicit increasing code. */
const versionCode = Number(process.env.APP_VERSION_CODE ?? execSync('git rev-list --count HEAD').toString().trim());

/**
 * The commit the build is made from, 12 hex digits, with `-dirty` after them when tracked files differ from it, so a
 * game's record names the code that played it. Absent where git can't say.
 */
const commit = (() => {
  try {
    const head = execSync('git rev-parse --short=12 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    const dirty =
      execSync('git status --porcelain --untracked-files=no', { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim() !== '';
    return /^[0-9a-f]{12}$/.test(head) ? head + (dirty ? '-dirty' : '') : undefined;
  } catch {
    return undefined;
  }
})();

// An empty setting counts as unset: release builds set every one, empty when the settings file lacks it.
const supabaseUrl = process.env.SUPABASE_URL || (variant === 'local' ? 'http://10.0.2.2:54321' : undefined);
const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const googleServicesFile = (app.push && process.env.GO_GOOGLE_SERVICES_FILE) || undefined;
const schema = process.env.SUPABASE_SCHEMA || 'shoutan_app';
const gameSchemas = Object.fromEntries(games.map((g) => [g, process.env[`SUPABASE_${g.toUpperCase()}_SCHEMA`] || `shoutan_app_${g}`]));
if (![schema, ...Object.values(gameSchemas)].every((name) => /^[a-z][a-z0-9_]*$/.test(name)))
  throw new Error('Invalid Supabase schema name');
if (!Number.isSafeInteger(versionCode) || versionCode < 1 || versionCode > 2100000000) throw new Error('Invalid Android version code');

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name,
  slug: buildId,
  // <scheme>://go/<id> opens that online game (src/screens/outside.ts).
  scheme: app.scheme,
  version: '1.0.0',
  orientation: 'portrait',
  // Drawn by scripts/make-icons.mjs; the Dev and Local icons carry a badge.
  icon: `./assets/icon${icon}.png`,
  userInterfaceStyle: 'light',
  ios: { supportsTablet: true, bundleIdentifier: id },
  android: {
    adaptiveIcon: {
      backgroundColor: '#E8BC7C',
      foregroundImage: `./assets/android-icon-foreground${icon}.png`,
      backgroundImage: `./assets/android-icon-background${app.icon}.png`,
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    // A reinstall starts fresh: Android would otherwise restore the old choices, and the welcome with them.
    allowBackup: false,
    // Expo's template asks for these by default; the app draws no overlays and keeps its files private.
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      // expo-notifications asks for it to bring back scheduled notifications after a restart; the app schedules none.
      'android.permission.RECEIVE_BOOT_COMPLETED',
    ],
    ...(googleServicesFile ? { googleServicesFile } : {}),
    package: id,
    versionCode,
  },
  web: { favicon: './assets/favicon.png' },
  plugins: [
    'expo-font',
    'expo-sqlite',
    // Only the local build talks plain HTTP, to the Supabase stack on the development machine.
    ['expo-build-properties', { android: { usesCleartextTraffic: variant === 'local' } }],
    './plugins/with-release-signing.js',
    ['expo-notifications', { icon: './assets/android-icon-monochrome.png', color: '#EFA838' }],
  ],
  extra: {
    build: buildId,
    appName: app.name,
    mark: app.mark,
    variant,
    scheme: app.scheme,
    versionCode,
    commit,
    games,
    supabase: supabaseUrl && supabaseKey ? { url: supabaseUrl, key: supabaseKey, schema, gameSchemas } : null,
  },
});
