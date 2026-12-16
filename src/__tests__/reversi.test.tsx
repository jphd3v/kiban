import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ReversiScreen, reversiGame, reversi as reversiParts } from '../games/reversi/game';
import { GAMES } from '../games/reversi/rules/__tests__/games/games';
import { fromTranscript, newGame, play, squareFromName, type GameState } from '../games/reversi/rules/rules';
import type { GameScreenProps } from '../games/types';
import { ApiError } from '../net/api';
import { reporter } from '../report/install';
import { useIdentity } from '../screens/useIdentity';
import { setLanguage } from '../ui/i18n';
import * as sound from '../ui/sound';
import { FakeReversi, ME, PEER } from './fakeReversi';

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
function Reversi(p: Shell) {
  const identity = useIdentity({ account: null, connection: null });
  return <ReversiScreen {...p} identity={identity} />;
}

const tap = (id: string) => fireEvent.press(screen.getByTestId(id));
const square = (name: string) =>
  fireEvent(screen.getByTestId(`sq-${name}`), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
const label = (name: string) => screen.getByTestId(`sq-${name}`).props.accessibilityLabel as string;
const status = () => screen.getByTestId('reversi-status').props.children as string;
const card = (color: string) => screen.getByTestId(`reversi-player-${color}`).props.accessibilityLabel as string;

const game = (start: string) => GAMES.find((g) => g.name.startsWith(start))!;
/** The first `n` moves of a real game, and the square of the move after them. */
function upTo(start: string, n: number): { state: GameState; next: string } {
  const transcript = game(start).transcript.toLowerCase();
  return { state: fromTranscript(transcript.slice(0, 2 * n)), next: transcript.slice(2 * n, 2 * n + 2) };
}

function keep(state: GameState, opponent: 'bot' | 'human' = 'human', you: 'black' | 'white' = 'black') {
  globalThis.localStorage.setItem('reversi.game', JSON.stringify({ opponent, you, seed: 1, moves: state.moves }));
}
const resume = () => render(<Reversi {...props({ launch: { to: 'resume', game: 'reversi' } })} />);

beforeEach(() => {
  globalThis.localStorage.clear();
  setLanguage('en');
});

describe('Reversi', () => {
  it.each([
    [3, 'flip'],
    [5, 'flipPair'],
    [24, 'flips'],
  ] as const)('sounds one click per wave, even when several discs flip together after move %i', (n, name) => {
    const { state: before } = upTo('Kraczyk', n);
    const { state: after } = upTo('Kraczyk', n + 1);
    expect(reversiGame.sounds(before, after, false)).toEqual([
      { name: 'disc', delay: 78 },
      { name, delay: 210 },
    ]);
    expect(reversiGame.sounds(before, after, true)).toEqual([
      { name: 'disc', delay: 0 },
      { name, delay: 85 },
    ]);
  });

  it('plays a disc with one tap on a dotted square, face to face, and turns the discs it closes in', async () => {
    await render(<Reversi {...props()} />);
    await tap('reversi-play-human');
    expect(card('black')).toBe('Black, to play, discs: 2');
    expect(card('white')).toBe('White, discs: 2');
    expect(status()).toBe('Tap a square with a dot.');
    expect(label('d3')).toBe('d3, empty, can play here');
    expect(label('d4')).toBe('d4, white disc');
    expect(label('a1')).toBe('a1, empty');
    // A square without a dot doesn't answer.
    await square('a1');
    expect(label('a1')).toBe('a1, empty');
    await square('f5');
    expect(label('f5')).toBe('f5, black disc, last move');
    expect(label('e5')).toBe('e5, black disc');
    expect(card('black')).toBe('Black, discs: 4');
    expect(card('white')).toBe('White, to play, discs: 1');
    expect(label('f6')).toBe('f6, empty, can play here');
    expect(label('d3')).toBe('d3, empty');
  });

  it('says plainly when a player has to pass, and the other plays again', async () => {
    // Kraczyk–Lee Chun Wai: Black has no move after White's 38th.
    const { state, next } = upTo('Kraczyk', 37);
    keep(state);
    await resume();
    expect(card('white')).toMatch(/^White, to play/);
    await square(next);
    expect(status()).toBe('Black has no move, so White plays again.');
    expect(card('white')).toMatch(/^White, to play/);
    expect(card('black')).not.toMatch(/to play/);
  });

  it('ends when neither can move, giving the empty square to the winner, and offers a new game', async () => {
    const { state, next } = upTo('Wettergren', 58);
    keep(state);
    await resume();
    await square(next);
    expect(status()).toBe('Black wins 33–31! The empty square counts for the winner.');
    expect(screen.getByTestId('reversi-new-game')).toBeTruthy();
    expect(reversiParts.summary()).toEqual({ inProgress: false });
  });

  it('sounds the disc and flips before a draw, with no victory music', async () => {
    const { state, next } = upTo('Takanashi', 59);
    keep(state);
    jest.useFakeTimers();
    const cue = jest.spyOn(sound, 'play');
    try {
      await resume();
      await square(next);
      await act(async () => jest.advanceTimersByTime(800));
      expect(cue.mock.calls).toEqual([['disc'], [expect.stringMatching(/^flip(s|Pair)?$/)], ['end']]);
    } finally {
      cue.mockRestore();
      jest.useRealTimers();
    }
  });

  it('says when a full board is a draw', async () => {
    keep(fromTranscript(game('Takanashi').transcript));
    await resume();
    expect(status()).toBe('A draw, 32–32.');
  });

  it('plays the bot, which answers after a moment', async () => {
    jest.useFakeTimers();
    try {
      await render(<Reversi {...props()} />);
      await tap('reversi-play-bot');
      await tap('reversi-start');
      await square('f5');
      expect(card('white')).toBe('Bot, to play, discs: 1');
      // The line stays, empty, so the board below it keeps its place.
      expect(status()).toBe('');
      await act(async () => jest.runAllTimers());
      expect(card('black')).toMatch(/^Player, to play, discs: /);
    } finally {
      jest.useRealTimers();
    }
  });

  it('lets the player take White: the bot moves first', async () => {
    jest.useFakeTimers();
    try {
      await render(<Reversi {...props()} />);
      await tap('reversi-play-bot');
      await tap('reversi-you-white');
      await tap('reversi-start');
      expect(card('black')).toBe('Bot, to play, discs: 2');
      await act(async () => jest.runAllTimers());
      expect(card('white')).toMatch(/^Player, to play, discs: 1$/);
    } finally {
      jest.useRealTimers();
    }
  });

  it('tells the player when the bot has to pass, and lets them play again', async () => {
    const { state, next } = upTo('Kraczyk', 37);
    keep(state, 'bot', 'white');
    await resume();
    await square(next);
    expect(status()).toBe('The bot has no move, so you play again.');
    expect(card('white')).toMatch(/^Player, to play/);
  });

  it('keeps the game on the phone, opens on it again, and the summary says so', async () => {
    const first = await render(<Reversi {...props()} />);
    await tap('reversi-play-human');
    await square('f5');
    expect(reversiParts.summary()).toEqual({ inProgress: true, opponent: 'human' });
    await first.unmount();
    await render(<Reversi {...props()} />);
    expect(label('f5')).toBe('f5, black disc, last move');
    expect(card('white')).toBe('White, to play, discs: 1');
  });
});

describe('Reversi online', () => {
  let fake: FakeReversi;
  const account = { id: ME, email: 'john.doe@example.com' };
  /** The screen signed in to the fake server, with the shell's family loading Reversi's games. */
  function Online(p: Shell) {
    const identity = useIdentity({ account, connection: fake, online: [['reversi', reversiParts.online]] });
    return <ReversiScreen {...p} identity={identity} />;
  }
  const online = (extra: Partial<Shell> = {}) => render(<Online {...props({ account, connection: fake, hasBackend: true, ...extra })} />);
  const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));
  /** Opens online game `id` once the family has loaded, as the shell's inbox does. */
  const openLater = async (id: string) => {
    const view = await online();
    await settle();
    await view.rerender(
      <Online {...props({ account, connection: fake, hasBackend: true, launch: { to: 'match', game: 'reversi', id } })} />,
    );
  };

  /** Plays the first `n` moves of a real game on the fake server, each by whoever the rules say is to move. */
  async function playOn(id: string, start: string, n: number) {
    const squares = game(start).transcript.toLowerCase().match(/../g)!.slice(0, n).map(squareFromName);
    let local = newGame();
    for (const [i, square] of squares.entries()) {
      const row = fake.games.get(id)!.row;
      await act(async () => fake.move(row[local.toPlay]!, id, i + 1, square));
      const r = play(local, square);
      if (!r.ok) throw new Error(r.reason);
      local = r.state;
    }
    await settle();
  }

  beforeEach(() => {
    fake = new FakeReversi();
  });

  it('opens a joined invitation and follows the other player’s moves, answering each', async () => {
    const id = fake.open(PEER, 'black', ME);
    fake.join(ME, id);
    await openLater(id);
    await settle();
    expect(card('black')).toBe('Jane Doe, to play, discs: 2');
    expect(card('white')).toBe('John Doe, discs: 2');
    // Not John's turn: no dots.
    expect(label('f5')).toBe('f5, empty');
    await act(async () => fake.move(PEER, id, 1, squareFromName('f5')));
    await settle();
    expect(label('f5')).toBe('f5, black disc, last move');
    expect(status()).toBe('Tap a square with a dot.');
    await square('f6');
    await settle();
    expect(fake.games.get(id)!.events.at(-1)!.event).toEqual({ color: 'white', square: squareFromName('f6') });
    expect(card('black')).toBe('Jane Doe, to play, discs: 3');
    expect(card('white')).toBe('John Doe, discs: 3');
    expect(fake.present.at(-1)).toBe(id);
    // The last disc played keeps its mark after a resignation.
    await act(async () => fake.resignAs(PEER, id, 3));
    await settle();
    expect(status()).toBe('Jane Doe resigned');
    expect(label('f6')).toBe('f6, white disc, last move');
  });

  it('looks back through the moves without sending anything, keeps the view when a move comes in, and a tap returns', async () => {
    const id = fake.open(ME, 'black', PEER);
    fake.join(PEER, id);
    await online({ launch: { to: 'match', game: 'reversi', id } });
    await settle();
    await square('f5');
    await settle();
    await act(async () => fake.move(PEER, id, 2, squareFromName('f6')));
    await settle();
    expect(status()).toBe('Tap a square with a dot.');
    await tap('reversi-back');
    expect(status()).toBe('Looking back: move 1 of 2');
    expect(label('f6')).toBe('f6, empty');
    expect(screen.getByTestId('reversi-looking-back')).toBeTruthy();
    await tap('reversi-back');
    expect(screen.getByTestId('reversi-back').props.accessibilityState).toMatchObject({ disabled: true });
    await tap('reversi-forward');
    expect(status()).toBe('Looking back: move 1 of 2');
    // A tap on the board while looking back returns to the latest move and plays nothing.
    await square('e6');
    expect(fake.games.get(id)!.events).toHaveLength(2);
    expect(status()).toBe('Tap a square with a dot.');
    await square('e6');
    await settle();
    expect(fake.games.get(id)!.events).toHaveLength(3);
    await tap('reversi-back');
    // The other player moves meanwhile: the view stays where it was, and says so.
    await act(async () => fake.move(PEER, id, 4, squareFromName('f4')));
    await settle();
    expect(status()).toBe('A new move came in. Tap Latest to see it.');
    expect(label('f4')).toBe('f4, empty');
    await tap('reversi-latest');
    expect(screen.queryByTestId('reversi-looking-back')).toBeNull();
    expect(label('f4')).toBe('f4, white disc, last move');
  });

  it('plays the other player’s move again when the game opens after they moved', async () => {
    const id = fake.open(ME, 'white', PEER);
    fake.join(PEER, id);
    await act(async () => fake.move(PEER, id, 1, squareFromName('f5')));
    jest.useFakeTimers();
    try {
      await online({ launch: { to: 'match', game: 'reversi', id } });
      await act(async () => jest.advanceTimersByTime(10));
      expect(label('f5')).toBe('f5, empty');
      await act(async () => jest.advanceTimersByTime(1000));
      expect(label('f5')).toBe('f5, black disc, last move');
    } finally {
      jest.useRealTimers();
    }
  });

  it('says plainly when the other player has to pass, and lets the player move again', async () => {
    // Kraczyk–Lee Chun Wai: Black has no move after White's 38th. Jane plays Black.
    const id = fake.open(PEER, 'black');
    fake.join(ME, id);
    await online({ launch: { to: 'match', game: 'reversi', id } });
    await settle();
    await playOn(id, 'Kraczyk', 37);
    const { next } = upTo('Kraczyk', 37);
    await square(next);
    await settle();
    expect(status()).toBe('Jane Doe has no move, so you play again.');
    expect(card('white')).toMatch(/^John Doe, to play/);
  });

  it('reports a move the server refuses, with the board, but not one lost to a dropped connection', async () => {
    const id = fake.open(PEER, 'white');
    fake.join(ME, id);
    await online({ launch: { to: 'match', game: 'reversi', id } });
    await settle();
    const play = jest.spyOn(fake, 'play');
    play.mockRejectedValueOnce(new ApiError('network', 'Network request failed'));
    await square('f5');
    await settle();
    play.mockRejectedValueOnce(new ApiError('not_your_turn', 'not_your_turn refused for the report test'));
    await square('f5');
    await settle();
    const sent = reporter.queued().filter((r) => /Network request failed|refused for the report test/.test(r.message));
    expect(sent.map((r) => r.message)).toEqual(['ApiError: not_your_turn refused for the report test']);
    expect(sent[0].details).toMatchObject({
      where: 'send move',
      game: 'reversi',
      screen: { mode: 'online', online_game: id, you: 'black' },
    });
    play.mockRestore();
  });

  it('says how an online game ended, from the player’s side, with the empty square for the winner', async () => {
    // Wettergren–Sohr, 33–31 with a square left empty. John plays Black.
    const id = fake.open(PEER, 'white');
    fake.join(ME, id);
    await online({ launch: { to: 'match', game: 'reversi', id } });
    await settle();
    await playOn(id, 'Wettergren', 59);
    expect(status()).toBe('You win 33–31! The empty square counts for the winner.');
    expect(screen.getByTestId('reversi-new-game')).toBeTruthy();
  });

  it('says when the other player won', async () => {
    // The same game with John as White.
    const id = fake.open(PEER, 'black');
    fake.join(ME, id);
    await online({ launch: { to: 'match', game: 'reversi', id } });
    await settle();
    await playOn(id, 'Wettergren', 59);
    expect(status()).toBe('Jane Doe wins 33–31. The empty square counts for the winner.');
  });
});
