import js from '@eslint/js';
import prettierConfig from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import GAME_IDS from './src/games/ids.json' with { type: 'json' };

const restricted = (patterns) => ['error', { patterns }];
const network = { group: ['@supabase/*', '**/net', '**/net/*'], message: 'Only src/net and the online screens talk to the network.' };
const screens = {
  group: ['**/screens', '**/screens/*'],
  message: 'Presentation in src/ui takes plain data; what the screen does lives in src/screens.',
};

// The import graph of the games (docs/architecture.md, "Several games"). Shared code imports no game; a game
// imports shared code only through src/ui, src/config, src/net, src/report, src/results and its rules, and never another game or the shell.
const noGames = { group: ['**/games', '**/games/**'], message: 'Shared code imports no game; only App.tsx and the registry do.' };
const noGoRules = { group: ['**/go', '**/go/*'], message: 'Shared presentation imports no game rules; move the file into its game.' };
const sharedFacilities = [
  {
    group: ['**/screens', '**/screens/*'],
    message: 'A game imports src/ui, src/config, src/net, src/report, src/results and its rules.',
  },
  { group: ['@supabase/*'], message: 'Only src/net and a game’s online folder talk to the network.' },
];
const shell = { group: ['**/registry', '**/App'], message: 'A game never imports the shell.' };
// By folder name, so a relative import (`../go/GoBoard`) is caught too, and Go's rules in src/go with it.
const otherGames = (id) =>
  GAME_IDS.filter((g) => g !== id).map((g) => ({
    group: [`**/${g}`, `**/${g}/**`],
    message: 'A game never imports another game or its rules.',
  }));
/** Each game's pure rules: Go's predate the games folder; every other game keeps them in `rules/`. */
const rulesOf = (id) => (id === 'go' ? 'src/go' : `src/games/${id}/rules`);

export default tseslint.config(
  { ignores: ['android/**', 'ios/**', '.expo/**', 'coverage/**', 'tools/anti-slop/**', 'e2e-output/**', 'vendor/**'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      parserOptions: { project: './tsconfig.json', tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.browser },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    name: 'pure-rules',
    files: GAME_IDS.map((id) => `${rulesOf(id)}/**/*.ts`),
    rules: {
      'no-restricted-imports': restricted([
        {
          group: ['react', 'react-native', 'react-native-*', 'expo', 'expo-*', '@expo/*'],
          message: 'Game rules stay free of React and Expo.',
        },
        { group: ['../*'], message: 'Game rules import only other rules modules.' },
        network,
      ]),
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use the seeded generator so a position always gets the same move.' },
        { object: 'Date', property: 'now', message: 'Rules must not depend on the clock.' },
        { object: 'performance', property: 'now', message: 'Rules must not depend on the clock.' },
      ],
      'no-restricted-syntax': ['error', { selector: "NewExpression[callee.name='Date']", message: 'Rules must not depend on the clock.' }],
    },
  },
  {
    name: 'pure-learning',
    files: ['src/learn/**/*.ts'],
    rules: {
      'no-restricted-imports': restricted([
        {
          group: ['react', 'react-native', 'react-native-*', 'expo', 'expo-*', '@expo/*'],
          message: 'The learning core stays free of React and Expo.',
        },
        noGames,
        network,
      ]),
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Draw from the seeded generator so a position always gets the same move.' },
        { object: 'Date', property: 'now', message: 'The learning core must not depend on the clock.' },
        { object: 'performance', property: 'now', message: 'The learning core must not depend on the clock.' },
      ],
    },
  },
  {
    name: 'pure-rules-tests',
    files: GAME_IDS.map((id) => `${rulesOf(id)}/__tests__/**/*.ts`),
    rules: {
      'no-restricted-imports': restricted([
        {
          group: ['react', 'react-native', 'react-native-*', 'expo', 'expo-*', '@expo/*'],
          message: 'Game rules stay free of React and Expo.',
        },
        { group: ['../../*'], message: 'Game rules import only other rules modules.' },
        network,
      ]),
    },
  },
  {
    name: 'offline-ui',
    files: ['src/ui/**/*.{ts,tsx}', 'src/report/**/*.ts'],
    rules: { 'no-restricted-imports': restricted([network, screens, noGames]) },
  },
  {
    name: 'ui-without-game-rules',
    files: ['src/ui/**/*.{ts,tsx}'],
    ignores: ['**/__tests__/**'],
    rules: { 'no-restricted-imports': restricted([network, screens, noGames, noGoRules]) },
  },
  {
    name: 'shared-without-games',
    files: ['src/screens/**/*.{ts,tsx}', 'src/net/**/*.ts', 'src/account/**/*.{ts,tsx}', 'src/results/**/*.ts', 'src/config.ts'],
    ignores: ['**/__tests__/**'],
    rules: { 'no-restricted-imports': restricted([noGames, noGoRules]) },
  },
  ...GAME_IDS.flatMap((id) => [
    {
      name: `game-${id}`,
      files: [`src/games/${id}/**/*.{ts,tsx}`],
      ignores: [`src/games/${id}/online/**`, `${rulesOf(id)}/**`, '**/__tests__/**'],
      rules: { 'no-restricted-imports': restricted([...otherGames(id), shell, ...sharedFacilities]) },
    },
    {
      name: `game-${id}-online`,
      files: [`src/games/${id}/online/**/*.{ts,tsx}`],
      ignores: ['**/__tests__/**'],
      rules: { 'no-restricted-imports': restricted([...otherGames(id), shell, sharedFacilities[0]]) },
    },
  ]),
  {
    files: ['**/__tests__/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.jest, ...globals.node } },
  },
  {
    files: ['supabase/tests/**/*.ts'],
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-floating-promises': [
        'error',
        { allowForKnownSafeCalls: [{ from: 'package', package: 'node:test', name: ['it', 'test', 'describe'] }] },
      ],
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [js.configs.recommended],
    languageOptions: { globals: { ...globals.node } },
  },
  prettierConfig,
);
