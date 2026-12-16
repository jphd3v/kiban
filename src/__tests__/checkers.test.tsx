import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { CheckersScreen, checkers as checkersParts } from '../games/checkers/game';
import { GAMES } from '../games/checkers/rules/__tests__/games/games';
import { playNumbers } from '../games/checkers/rules/__tests__/helpers';
import { newGame, play, squareFromName, type GameState } from '../games/checkers/rules/rules';
import type { GameScreenProps } from '../games/types';
import { useIdentity } from '../screens/useIdentity';
import { setLanguage } from '../ui/i18n';
import * as sound from '../ui/sound';
import { FakeCheckers, ME, PEER } from './fakeCheckers';

type Shell = Omit<GameScreenProps, 'identity'>;

const props = (extra: Partial<Shell> = {}): Shell => ({
  account: null,
  connection: null,
  hasBackend: false,
  push: { permission: null, ask: async () => {}, turnOn: async () => {} },
  launch: null,
  onLaunched: () => {},
  onGames: () => {},
  ...extra,
});

/** The screen as the shell holds it: signed out, with the shell's own identity. */
function Checkers(p: Shell) {
  const identity = useIdentity({ account: null, connection: null });
  return <CheckersScreen {...p} identity={identity} />;
}

const tap = (id: string) => fireEvent.press(screen.getByTestId(id));
const square = (n: number) => fireEvent(screen.getByTestId(`sq-${n}`), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
const label = (n: number) => screen.getByTestId(`sq-${n}`).props.accessibilityLabel as string;
const status = () => screen.getByTestId('checkers-status').props.children as string;
const top = (n: number) => (screen.getByTestId(`sq-${n}`).props.style as { top?: number }[])[1].top!;
const card = (color: string) => screen.getByTestId(`checkers-player-${color}`).props.accessibilityLabel as string;

/** Plays whole paths, such as `23-16-7`, from the start. */
function paths(moves: string): GameState {
  let g = newGame();
  for (const m of moves.split(' ')) {
    const r = play(g, { path: m.split('-').map(squareFromName) });
    if (!r.ok) throw new Error(`${m}: ${r.reason}`);
    g = r.state;
  }
  return g;
}

function keep(game: GameState, opponent: 'bot' | 'human' = 'human', you: 'black' | 'white' = 'black') {
  globalThis.localStorage.setItem('checkers.game', JSON.stringify({ opponent, you, seed: 1, moves: game.moves }));
}
const resume = () => render(<Checkers {...props({ launch: { to: 'resume', game: 'checkers' } })} />);

/** A bot game where Black must jump, with 2 or 14; 14's jump to 23 then forks to 30 or 32. */
const FORK =
  '9-13 21-17 11-16 25-21 5-9 23-19 16-23 26-19 8-11 27-23 11-15 29-25 10-14 19-10 6-15 17-10 7-14 24-19 15-24 28-19 ' +
  '3-8 22-18 1-6 30-26 6-10 25-22 8-11 32-27 4-8 27-24 11-16 24-20 8-11 31-27 10-15 19-10 16-19 23-16-7';

beforeEach(() => {
  globalThis.localStorage.clear();
  setLanguage('en');
});

describe('Checkers', () => {
  it('moves by two taps face to face, Black first and at the bottom', async () => {
    await render(<Checkers {...props()} />);
    await tap('checkers-play-human');
    expect(card('black')).toBe('Black, to play, taken: 0');
    expect(status()).toBe('Tap a piece, then a marked square.');
    expect(top(1)).toBeGreaterThan(top(32));
    expect(label(11)).toBe('11, black piece');
    // A piece that can't move doesn't answer.
    await square(1);
    expect(screen.getByTestId('sq-1').props.accessibilityState).toBeUndefined();
    await square(11);
    expect(screen.getByTestId('sq-11').props.accessibilityState).toEqual({ selected: true });
    expect(label(15)).toBe('15, empty, can move here');
    expect(label(16)).toBe('16, empty, can move here');
    expect(label(14)).toBe('14, empty');
    await square(15);
    expect(label(15)).toBe('15, black piece');
    expect(screen.getByTestId('move-motion', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('move-jump', { includeHiddenElements: true })).toBeNull();
    expect(label(11)).toBe('11, empty');
    expect(card('white')).toBe('White, to play, taken: 0');
    // White's piece answers now; Black's no longer does.
    await square(15);
    expect(screen.getByTestId('sq-15').props.accessibilityState).toBeUndefined();
    await square(22);
    await square(18);
    expect(status()).toBe('You must jump: tap a piece with a ring.');
    expect(label(15)).toBe('15, black piece, must jump');
    await square(15);
    expect(status()).toBe('Tap a dot to jump.');
    await square(22);
    expect(label(22)).toBe('22, black piece');
    expect(label(18)).toBe('18, empty');
    expect(card('black')).toBe('Black, taken: 1');
    expect(screen.getByTestId('move-jump', { includeHiddenElements: true })).toBeTruthy();
  });

  it('builds a jump square by square, and starts over on a tap of the piece', async () => {
    keep(paths(FORK));
    await resume();
    expect(status()).toBe('You must jump: tap a piece with a ring.');
    expect(label(2)).toBe('2, black piece, must jump');
    expect(label(14)).toBe('14, black piece, must jump');
    await square(14);
    expect(status()).toBe('Tap a dot to jump.');
    expect(label(23)).toBe('23, empty, can move here');
    await square(23);
    expect(status()).toBe('Keep jumping: tap the next square.');
    expect(screen.getByTestId('move-motion', { includeHiddenElements: true })).toBeTruthy();
    expect(label(14)).toBe('14, empty');
    expect(label(23)).toBe('23, black piece');
    expect(label(30)).toBe('30, empty, can move here');
    expect(label(32)).toBe('32, empty, can move here');
    // Another piece doesn't answer partway through.
    await square(2);
    expect(label(23)).toBe('23, black piece');
    await square(23);
    expect(label(14)).toBe('14, black piece, must jump');
    await square(14);
    await square(23);
    await square(30);
    expect(label(30)).toBe('30, crowned black piece');
    const [taken] = screen.getByTestId('move-motion', { includeHiddenElements: true }).props.children;
    expect(taken).toHaveLength(2);
    expect(card('white')).toMatch(/^White, to play/);
    expect(card('black')).toBe('Black, taken: 6');
  });

  it('sounds only the remaining jump after a fork, then the crown', async () => {
    keep(paths(FORK));
    jest.useFakeTimers();
    const cue = jest.spyOn(sound, 'play');
    try {
      await resume();
      await square(14);
      await square(23);
      await act(async () => jest.advanceTimersByTime(600));
      expect(cue.mock.calls).toEqual([['slide'], ['take'], ['counter']]);
      cue.mockClear();
      await square(30);
      await act(async () => jest.advanceTimersByTime(1000));
      expect(cue.mock.calls).toEqual([['slide'], ['take'], ['counter'], ['crown']]);
    } finally {
      cue.mockRestore();
      jest.useRealTimers();
    }
  });

  it('finishes a jump by itself once the rest of the way is forced', async () => {
    // Chinook–Tinsley, London 1992, game 5: White's 34th ply is the double jump 23-16-7.
    const game = GAMES.find((g) => g.repetition)!;
    keep(playNumbers(newGame(), game.moves.split(' ').slice(0, 33).join(' ')));
    await resume();
    await square(23);
    expect(label(16)).toBe('16, empty, can move here');
    await square(16);
    expect(label(7)).toBe('7, white piece');
    expect(within(screen.getByTestId('checkers-top-player')).getByTestId('capture-tally')).toBeTruthy();
    expect(screen.getByTestId('move-motion', { includeHiddenElements: true }).props.children[0]).toHaveLength(2);
    expect(label(23)).toBe('23, empty');
    expect(card('black')).toMatch(/^Black, to play/);
  });

  it('says why a game is drawn, and offers a new game', async () => {
    const game = GAMES.find((g) => g.repetition)!;
    keep(playNumbers(newGame(), game.moves.split(' ').slice(0, game.repetition).join(' ')));
    await resume();
    expect(status()).toBe('A draw: the same position came a third time.');
    expect(screen.getByTestId('checkers-new-game')).toBeTruthy();
    expect(checkersParts.summary()).toEqual({ inProgress: false });
  });

  it('plays the bot, which answers after a moment', async () => {
    jest.useFakeTimers();
    try {
      await render(<Checkers {...props()} />);
      await tap('checkers-play-bot');
      await tap('checkers-start');
      await square(11);
      await square(15);
      expect(card('white')).toBe('Bot, to play, taken: 0');
      // The line stays, empty, so the board below it keeps its place.
      expect(status()).toBe('');
      await act(async () => jest.runAllTimers());
      expect(card('black')).toMatch(/^Player, to play, taken: /);
    } finally {
      jest.useRealTimers();
    }
  });

  it('lets the player take White: the bot moves first, and White sits at the bottom', async () => {
    jest.useFakeTimers();
    try {
      await render(<Checkers {...props()} />);
      await tap('checkers-play-bot');
      await tap('checkers-you-white');
      await tap('checkers-start');
      expect(card('black')).toBe('Bot, to play, taken: 0');
      await act(async () => jest.runAllTimers());
      expect(card('white')).toMatch(/^Player, to play, taken: /);
      expect(top(32)).toBeGreaterThan(top(1));
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the game on the phone, opens on it again, and the summary says so', async () => {
    const first = await render(<Checkers {...props()} />);
    await tap('checkers-play-human');
    await square(11);
    await square(15);
    expect(checkersParts.summary()).toEqual({ inProgress: true, opponent: 'human' });
    await first.unmount();
    await render(<Checkers {...props()} />);
    expect(label(15)).toBe('15, black piece');
    expect(card('white')).toBe('White, to play, taken: 0');
  });
});

describe('Checkers online', () => {
  let fake: FakeCheckers;
  const account = { id: ME, email: 'john.doe@example.com' };
  /** The screen signed in to the fake server, with the shell's family loading checkers' games. */
  function Online(p: Shell) {
    const identity = useIdentity({ account, connection: fake, online: [['checkers', checkersParts.online]] });
    return <CheckersScreen {...p} identity={identity} />;
  }
  const online = (extra: Partial<Shell> = {}) => render(<Online {...props({ account, connection: fake, hasBackend: true, ...extra })} />);
  const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));
  /** Opens online game `id` once the family has loaded, as the shell's inbox does. */
  const openLater = async (id: string) => {
    const view = await online();
    await settle();
    await view.rerender(
      <Online {...props({ account, connection: fake, hasBackend: true, launch: { to: 'match', game: 'checkers', id } })} />,
    );
  };
  const path = (...squares: number[]) => ({ path: squares.map((n) => squareFromName(String(n))) });

  beforeEach(() => {
    fake = new FakeCheckers();
  });

  it('opens a joined invitation and follows the other player’s moves, answering each', async () => {
    const id = fake.open(PEER, 'black', ME);
    fake.join(ME, id);
    await openLater(id);
    await settle();
    expect(card('black')).toBe('Jane Doe, to play, taken: 0');
    // White at the bottom: John plays White.
    expect(card('white')).toBe('John Doe, taken: 0');
    expect(top(32)).toBeGreaterThan(top(1));
    await act(async () => fake.move(PEER, id, 1, path(11, 15)));
    await settle();
    expect(label(15)).toBe('15, black piece');
    await square(22);
    await square(18);
    await settle();
    expect(fake.games.get(id)!.events.at(-1)!.event).toEqual({ color: 'white', ...path(22, 18) });
    expect(card('black')).toBe('Jane Doe, to play, taken: 0');
    await act(async () => fake.move(PEER, id, 3, path(15, 22)));
    await settle();
    expect(card('white')).toBe('John Doe, to play, taken: 0');
    expect(card('black')).toBe('Jane Doe, taken: 1');
    expect(status()).toBe('You must jump: tap a piece with a ring.');
    expect(fake.present.at(-1)).toBe(id);
  });

  it('says how an online game ended, from the player’s side', async () => {
    const id = fake.open(PEER, 'black');
    fake.join(ME, id);
    await online({ launch: { to: 'match', game: 'checkers', id } });
    await settle();
    // Chinook–Tinsley, London 1992, game 5, to the position that comes a third time.
    const game = GAMES.find((g) => g.repetition)!;
    const turns = playNumbers(newGame(), game.moves.split(' ').slice(0, game.repetition).join(' ')).moves;
    for (const [i, m] of turns.entries()) {
      await act(async () => fake.move(i % 2 === 0 ? PEER : ME, id, i + 1, { path: 'path' in m ? m.path : [] }));
    }
    await settle();
    expect(status()).toBe('A draw: the same position came a third time.');
  });
});
