/**
 * The games of two seats as the shared screen's tests drive them: each game's screen, its
 * description, its parts and fake server, and its bot to choose the moves, with what a test of the
 * game on this phone needs.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ComponentType } from 'react';
import { AccessibilityInfo } from 'react-native';
import { StatsPage } from '../account/StatsPage';
import { CheckersScreen, checkers, checkersGame } from '../games/checkers/game';
import { botTurn as checkersBot } from '../games/checkers/rules/bot';
import { ChessScreen, chess, chessGame } from '../games/chess/game';
import { botTurn as chessBot } from '../games/chess/rules/bot';
import { GomokuScreen, gomoku, gomokuGame } from '../games/gomoku/game';
import { MillScreen, mill, millGame } from '../games/mill/game';
import { ReversiScreen, reversi, reversiGame } from '../games/reversi/game';
import { botMove as reversiBot } from '../games/reversi/rules/bot';
import type { seatedParts } from '../games/seated/parts';
import type { SeatedGame, SeatedState } from '../games/seated/types';
import type { GameId, GameScreenProps, GameSummary, StatsSource } from '../games/types';
import { XiangqiScreen, xiangqi, xiangqiGame } from '../games/xiangqi/game';
import { botTurn as xiangqiBot } from '../games/xiangqi/rules/bot';
import type { GameOnline } from '../net/onlineGames';
import type { SeatedApi, SeatedRow } from '../net/seated';
import type { StatsLoad } from '../results/stats';
import { useIdentity } from '../screens/useIdentity';
import { setLanguage } from '../ui/i18n';
import { FakeCheckers } from './fakeCheckers';
import { FakeChess } from './fakeChess';
import { FakeGomoku } from './fakeGomoku';
import { FakeMill } from './fakeMill';
import { FakeReversi } from './fakeReversi';
import { FakeSeated } from './fakeSeated';
import { FakeXiangqi } from './fakeXiangqi';

export type Shell = Omit<GameScreenProps, 'identity'>;
type AnyGame = SeatedGame<string, unknown, SeatedState<string>, SeatedRow<string>>;
export type AnyFake = FakeSeated<string, SeatedState<string>, unknown>;

export interface Fixture {
  id: string;
  Screen: ComponentType<GameScreenProps>;
  game: AnyGame;
  parts: { summary: () => GameSummary; stats: (source: StatsSource) => Promise<StatsLoad>; online: GameOnline };
  /** The game's bot, held to a small search so the tests stay quick. */
  bot: (state: never, seed: number) => unknown;
  fake: () => AnyFake;
}

const fixture = <C extends string, T, G extends SeatedState<C>, Row extends SeatedRow<C>>(
  f: Omit<Fixture, 'game' | 'bot' | 'parts'> & {
    game: SeatedGame<C, T, G, Row>;
    parts: ReturnType<typeof seatedParts<C, Row, SeatedApi<C, Row>, G>>;
    bot?: (state: G, seed: number) => T;
  },
): Fixture => ({
  ...f,
  game: f.game as never,
  parts: f.parts as never,
  bot: (f.bot ?? ((state: G, seed: number) => f.game.bot(state, seed, f.game.levels?.start ?? 1))) as never,
});

export const GAMES: Fixture[] = [
  fixture({ id: 'gomoku', Screen: GomokuScreen, game: gomokuGame, parts: gomoku, fake: () => new FakeGomoku() as never }),
  fixture({ id: 'mill', Screen: MillScreen, game: millGame, parts: mill, fake: () => new FakeMill() as never }),
  fixture({
    id: 'chess',
    Screen: ChessScreen,
    game: chessGame,
    parts: chess,
    bot: (s, n) => chessBot(s, n, 300),
    fake: () => new FakeChess() as never,
  }),
  fixture({
    id: 'xiangqi',
    Screen: XiangqiScreen,
    game: xiangqiGame,
    parts: xiangqi,
    bot: (s, n) => xiangqiBot(s, n, 300),
    fake: () => new FakeXiangqi() as never,
  }),
  fixture({
    id: 'checkers',
    Screen: CheckersScreen,
    game: checkersGame,
    parts: checkers,
    bot: (s, n) => checkersBot(s, n, 300),
    fake: () => new FakeCheckers() as never,
  }),
  fixture({
    id: 'reversi',
    Screen: ReversiScreen,
    game: reversiGame,
    parts: reversi,
    bot: (s, n) => reversiBot(s, n, 300),
    fake: () => new FakeReversi() as never,
  }),
];

export const props = (extra: Partial<Shell> = {}): Shell => ({
  account: null,
  connection: null,
  hasBackend: false,
  push: { permission: null, ask: async () => {}, turnOn: async () => {} },
  launch: null,
  onLaunched: () => {},
  onGames: () => {},
  ...extra,
});

export const tap = (id: string) => fireEvent.press(screen.getByTestId(id));
export const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

/** Each test starts on a fresh phone, in English, with pieces that land without moving. */
export function freshPhone() {
  beforeEach(() => {
    globalThis.localStorage.clear();
    setLanguage('en');
    // How pieces move is each game's own, tested with its board; here they only land.
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  });
  afterEach(() => jest.restoreAllMocks());
}

/** What a test of `f`'s game on this phone needs: its screen signed out, its lines, and games to keep. */
export function onPhone({ id, Screen, game, parts, bot }: Fixture) {
  const [first, second] = game.colors;
  const { rules } = game;

  /** The screen as the shell holds it: signed out, with the shell's own identity. */
  function Local(p: Shell) {
    const identity = useIdentity({ account: null, connection: null });
    return <Screen {...p} identity={identity} />;
  }
  const status = () => screen.getByTestId(`${id}-status`).props.children as string;
  const card = (color: string) => screen.getByTestId(`${id}-player-${color}`).props.accessibilityLabel as string;
  const saved = () => JSON.parse(globalThis.localStorage.getItem(`${id}.game`)!);

  /** `n` moves of the bot against itself. */
  function played(n: number) {
    let state = rules.newGame();
    for (let i = 0; i < n; i++) {
      const r = rules.play(state, bot(state as never, i));
      if (!r.ok) throw new Error('The bot made a refused move');
      state = r.state;
    }
    return state;
  }
  /** A game kept on the phone, against `opponent`, the player at the colour to move. */
  function keep(state: SeatedState<string>, opponent: 'bot' | 'human') {
    globalThis.localStorage.setItem(`${id}.game`, JSON.stringify({ opponent, you: state.toPlay, seed: 1, moves: state.moves }));
  }
  const resume = (extra: Partial<Shell> = {}) => render(<Local {...props({ launch: { to: 'resume', game: id as GameId }, ...extra })} />);
  /** Stats at this game, as the shell opens it from the board's foot. */
  function Stats() {
    const load = () => parts.stats({ account: null, connection: null, me: null, members: [] });
    return <StatsPage games={[{ id, name: id, load }]} initial={id} nameOf={() => undefined} onBack={() => {}} />;
  }
  return { first, second, rules, Local, status, card, saved, played, keep, resume, Stats };
}
