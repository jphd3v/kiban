import Constants from 'expo-constants';

/** Build settings from app.config.ts, embedded in the APK. */
export interface BuildInfo {
  /** The app, from BUILDS in app.config.ts. */
  build: string;
  /** The app's name and the characters beside it on the welcome, if it has any. */
  appName: string;
  mark: string;
  variant: 'local' | 'dev' | 'prod';
  version: string;
  versionCode: number;
  /** The commit the build was made from, with `-dirty` when it had changes of its own; absent where git could not say. */
  commit?: string;
  /** The games this build holds, by id. */
  games: string[];
  /** Links and launcher shortcuts open a game as `<scheme>://<game>`. */
  scheme: string;
  supabase: { url: string; key: string; schema: string; gameSchemas: Record<string, string> } | null;
}

const extra = (Constants.expoConfig?.extra ?? {}) as Partial<BuildInfo>;

export const build: BuildInfo = {
  build: extra.build ?? 'kiban',
  appName: extra.appName ?? 'Kiban',
  mark: extra.mark ?? '棋盤',
  variant: extra.variant ?? 'local',
  version: Constants.expoConfig?.version ?? '0.0.0',
  versionCode: extra.versionCode ?? 0,
  ...(extra.commit ? { commit: extra.commit } : {}),
  games: extra.games ?? ['go'],
  scheme: extra.scheme ?? 'kiban',
  supabase: extra.supabase ?? null,
};

export const versionLabel = `${build.version} (${build.versionCode})${build.variant === 'prod' ? '' : ` ${build.variant}`}`;
