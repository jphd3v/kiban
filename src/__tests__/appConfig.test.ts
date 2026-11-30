import type { ConfigContext, ExpoConfig } from 'expo/config';

type MakeConfig = (context: ConfigContext) => ExpoConfig;

/** app.config.ts read with `env` set, `ids` as the game list and `hosted` as the hosted games, as a build would. */
function configWith(ids: string[], env: Record<string, string>, hosted = ['go']) {
  const saved = { ...process.env };
  Object.assign(process.env, { APP_VERSION_CODE: '1', SUPABASE_PUBLISHABLE_KEY: 'key', ...env });
  try {
    let make: MakeConfig | undefined;
    jest.isolateModules(() => {
      jest.doMock('../games/ids.json', () => ids);
      jest.doMock('../../supabase/hosted-games.json', () => hosted);
      make = jest.requireActual<{ default: MakeConfig }>('../../app.config').default;
    });
    return make!({ config: {} } as ConfigContext);
  } finally {
    process.env = saved;
  }
}

describe('app.config.ts', () => {
  it('builds Kiban by default, with every game, each with its own schema, and its own name, package, icon and scheme', () => {
    const config = configWith(['go', 'fake'], {
      SUPABASE_FAKE_SCHEMA: 'test_fake',
      GO_GOOGLE_SERVICES_FILE: '/tmp/g.json',
    });
    expect(config).toMatchObject({
      name: 'Kiban Local',
      scheme: 'kiban',
      icon: './assets/icon-kiban-local.png',
      android: {
        package: 'io.github.jphd3v.kiban.local',
        googleServicesFile: '/tmp/g.json',
        adaptiveIcon: {
          foregroundImage: './assets/android-icon-foreground-kiban-local.png',
          backgroundImage: './assets/android-icon-background-kiban.png',
        },
      },
      extra: {
        build: 'kiban',
        appName: 'Kiban',
        mark: '棋盤',
        scheme: 'kiban',
        games: ['go', 'fake'],
        supabase: { gameSchemas: { go: 'shoutan_app_go', fake: 'test_fake' } },
      },
    });
  });

  it('builds Kiban for the hosted project, with push, once every game it holds is hosted, and refuses an unknown build', () => {
    const env = { APP_BUILD: 'kiban', SUPABASE_URL: 'https://x.example', GO_GOOGLE_SERVICES_FILE: '/tmp/g.json' };
    expect(configWith(['go', 'gomoku'], { ...env, APP_VARIANT: 'prod' }, ['go', 'gomoku'])).toMatchObject({
      name: 'Kiban',
      icon: './assets/icon-kiban.png',
      android: { package: 'io.github.jphd3v.kiban', googleServicesFile: '/tmp/g.json' },
    });
    expect(configWith(['go', 'gomoku'], { ...env, APP_VARIANT: 'dev' }, ['go', 'gomoku']).android?.package).toBe(
      'io.github.jphd3v.kiban.dev',
    );
    expect(() => configWith(['go', 'gomoku'], { ...env, APP_VARIANT: 'prod' }, ['go'])).toThrow(
      'Kiban holds gomoku, which the hosted project lacks',
    );
    expect(() => configWith(['go'], { APP_BUILD: 'chess' })).toThrow('APP_BUILD must be one of kiban');
  });

  it('builds for the hosted project only an app whose games it holds', () => {
    expect(() => configWith(['go'], { APP_VARIANT: 'prod' }, [])).toThrow('Kiban holds go, which the hosted project lacks');
    expect(() => configWith(['go'], { APP_VARIANT: 'dev' }, [])).toThrow('Kiban holds go, which the hosted project lacks');
    expect(configWith(['go'], { APP_VARIANT: 'local' }, []).extra?.games).toEqual(['go']);
    expect(configWith(['go', 'fake'], {}, ['go']).extra?.games).toEqual(['go', 'fake']);
  });
});
