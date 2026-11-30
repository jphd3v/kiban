import { GAME_IDS } from './schema.mjs';

/** What app.config.ts reads from the environment, apart from APP_BUILD, APP_VARIANT and APP_VERSION_CODE, which the build scripts set. */
export const APP_SETTINGS = [
  'SUPABASE_URL',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SCHEMA',
  ...GAME_IDS.map((id) => `SUPABASE_${id.toUpperCase()}_SCHEMA`),
  'GO_GOOGLE_SERVICES_FILE',
];

/**
 * Every app setting as the settings file gives it, or empty. Expo fills each variable the
 * environment leaves unset from `.env`, `.env.local`, `.env.production` and `.env.production.local`
 * (in `expo config`, and in the Gradle step that embeds the app config), but a variable set in the
 * environment wins, even when empty. Setting all of them keeps the shell and development files out.
 */
export const appSettingsEnv = (settings) => Object.fromEntries(APP_SETTINGS.map((k) => [k, settings[k] ?? '']));
