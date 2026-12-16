import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { pictureSvg } from '../games/xiangqi/pieces';
import type { GameScreenProps } from '../games/types';
import { playIccs } from '../games/xiangqi/rules/__tests__/helpers';
import { newGame, pointFromName, type GameState } from '../games/xiangqi/rules/rules';
import { XiangqiScreen, xiangqi as xiangqiParts } from '../games/xiangqi/game';
import { useIdentity } from '../screens/useIdentity';
import { setLanguage } from '../ui/i18n';
import { FakeXiangqi, ME, PEER } from './fakeXiangqi';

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
function Xiangqi(p: Shell) {
  const identity = useIdentity({ account: null, connection: null });
  return <XiangqiScreen {...p} identity={identity} />;
}

const tap = (id: string) => fireEvent.press(screen.getByTestId(id));
const point = (name: string) =>
  fireEvent(screen.getByTestId(`pt-${name}`), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
const label = (name: string) => screen.getByTestId(`pt-${name}`).props.accessibilityLabel as string;
const status = () => screen.getByTestId('xiangqi-status').props.children as string;
const top = (name: string) => (screen.getByTestId(`pt-${name}`).props.style as { top?: number }[])[1].top!;
const card = (color: string) => screen.getByTestId(`xiangqi-player-${color}`).props.accessibilityLabel as string;

function keep(game: GameState, opponent: 'bot' | 'human' = 'human', you: 'red' | 'black' = 'red') {
  globalThis.localStorage.setItem('xiangqi.game', JSON.stringify({ opponent, you, seed: 1, moves: game.moves }));
}
const resume = () => render(<Xiangqi {...props({ launch: { to: 'resume', game: 'xiangqi' } })} />);

beforeEach(() => {
  globalThis.localStorage.clear();
  setLanguage('en');
});

describe('Xiangqi', () => {
  it('moves by two taps face to face: the piece, then one of its marked points', async () => {
    await render(<Xiangqi {...props()} />);
    await tap('xiangqi-play-human');
    expect(card('red')).toBe('Red, to play, taken: 0');
    expect(status()).toBe('Tap a piece, then a marked point.');
    expect(label('e0')).toBe('e0, red general');
    const corner = within(screen.getByTestId('pt-a0'));
    expect(corner.getByText('a')).toBeTruthy();
    expect(corner.getByText('0')).toBeTruthy();
    expect(within(screen.getByTestId('pt-e9')).getByText('e')).toBeTruthy();
    await point('h2');
    expect(screen.getByTestId('pt-h2').props.accessibilityState).toEqual({ selected: true });
    expect(label('e2')).toBe('e2, empty, can move here');
    expect(label('h9')).toBe('h9, black horse, can move here');
    expect(label('h8')).toBe('h8, empty');
    await point('h8');
    expect(screen.getByTestId('pt-h2').props.accessibilityState).toBeUndefined();
    await point('h2');
    await point('e2');
    expect(label('e2')).toBe('e2, red cannon');
    expect(label('h2')).toBe('h2, empty');
    expect(card('black')).toBe('Black, to play, taken: 0');
    // Black's piece answers now; Red's no longer does.
    await point('e2');
    expect(screen.getByTestId('pt-e2').props.accessibilityState).toBeUndefined();
    await point('b9');
    await point('c7');
    await point('e2');
    await point('e6');
    expect(label('e6')).toBe('e6, red cannon');
    expect(card('red')).toBe('Red, taken: 1');
    expect(within(screen.getByTestId('xiangqi-bottom-player')).getByTestId('capture-tally')).toHaveTextContent('taken: 1');
  });

  it('shows check on the general and in the status line', async () => {
    // Red's soldier walks up the e file and takes Black's, leaving one screen for the central cannon.
    keep(playIccs(newGame(), 'h2-e2 i9-i8 e3-e4 i8-i9 e4-e5 i9-i8 e5-e6'));
    await resume();
    expect(label('e9')).toBe('e9, black general, in check');
    expect(status()).toBe('Check! Save your general.');
    // Stepping up the file stays in check; an advisor can block.
    await point('e9');
    expect(label('e8')).toBe('e8, empty');
    await point('d9');
    expect(label('e8')).toBe('e8, empty, can move here');
  });

  it('says who won by checkmate, and offers a new game', async () => {
    keep(playIccs(newGame(), MATE));
    await resume();
    expect(status()).toBe('Checkmate! Red wins.');
    expect(screen.getByTestId('xiangqi-new-game')).toBeTruthy();
    expect(xiangqiParts.summary()).toEqual({ inProgress: false });
  });

  it('says why a game is drawn', async () => {
    keep(playIccs(newGame(), 'h0-g2 h9-g7 g2-h0 g7-h9 h0-g2 h9-g7 g2-h0 g7-h9'));
    await resume();
    expect(status()).toBe('A draw: the same position came a third time.');
  });

  it('plays the bot, which answers after a moment', async () => {
    jest.useFakeTimers();
    try {
      await render(<Xiangqi {...props()} />);
      await tap('xiangqi-play-bot');
      await tap('xiangqi-you-red');
      await tap('xiangqi-start');
      await point('h2');
      await point('e2');
      expect(card('black')).toBe('Bot, to play, taken: 0');
      // The line stays, empty, so the board below it keeps its place.
      expect(status()).toBe('');
      await act(async () => jest.runAllTimers());
      expect(card('red')).toMatch(/^Player, to play, taken: /);
    } finally {
      jest.useRealTimers();
    }
  });

  it('lets the player take Black: the bot moves first, and Black sits at the bottom', async () => {
    jest.useFakeTimers();
    try {
      await render(<Xiangqi {...props()} />);
      await tap('xiangqi-play-bot');
      await tap('xiangqi-you-black');
      await tap('xiangqi-start');
      expect(card('red')).toBe('Bot, to play, taken: 0');
      await act(async () => jest.runAllTimers());
      expect(card('black')).toMatch(/^Player, to play, taken: /);
      expect(top('e9')).toBeGreaterThan(top('e0'));
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the game on the phone, opens on it again, and the summary says so', async () => {
    const first = await render(<Xiangqi {...props()} />);
    await tap('xiangqi-play-human');
    await point('h2');
    await point('e2');
    expect(xiangqiParts.summary()).toEqual({ inProgress: true, opponent: 'human' });
    await first.unmount();
    await render(<Xiangqi {...props()} />);
    expect(label('e2')).toBe('e2, red cannon');
    expect(card('black')).toBe('Black, to play, taken: 0');
  });

  it('shows pictures by default, and Chinese characters once chosen, kept for next time', async () => {
    const first = await render(<Xiangqi {...props()} />);
    await tap('xiangqi-play-human');
    expect(screen.queryByText('俥')).toBeNull();
    for (const color of ['red', 'black'] as const) {
      const pictures = Array.from({ length: 7 }, (_, i) => pictureSvg(i + 1, color));
      expect(new Set(pictures).size).toBe(7);
      pictures.forEach((picture) => expect(picture).toMatch(/^<svg /));
    }
    await tap('xiangqi-options');
    await tap('xiangqi-settings');
    expect(screen.getByTestId('xiangqi-pieces-pictures').props.accessibilityState).toEqual({ selected: true });
    await tap('xiangqi-pieces-characters');
    expect(screen.getAllByText('俥')).toHaveLength(2);
    expect(screen.getAllByText('車')).toHaveLength(2);
    expect(screen.getAllByText('帥').length).toBeGreaterThan(0);
    // Only the look changes: the point still says what stands there.
    expect(label('a0')).toBe('a0, red chariot');
    await first.unmount();
    await resume();
    expect(screen.getAllByText('將').length).toBeGreaterThan(0);
  });
});

/** A game the bot won against a much weaker bot, ending in checkmate by Red. */
const MATE =
  'h2-g2 b7-b0 a0-b0 h9-g7 g2-g6 i6-i5 g6-c6 h7-h4 b2-c2 i9-i6 c6-i6 g7-i6 c2-c9 d9-e8 c9-a9 b9-c7 i3-i4 i5-i4 i0-i4 ' +
  'e9-d9 h0-g2 i6-h8 i4-h4 e8-d7 b0-b9 d9-d8 h4-h8 d7-e8 b9-f9 c7-d9 f9-e9 d9-b8 h8-e8 d8-d7 e9-c9 e6-e5 c9-c7';

describe('Xiangqi online', () => {
  let fake: FakeXiangqi;
  const account = { id: ME, email: 'john.doe@example.com' };
  /** The screen signed in to the fake server, with the shell's family loading xiangqi's games. */
  function Online(p: Shell) {
    const identity = useIdentity({ account, connection: fake, online: [['xiangqi', xiangqiParts.online]] });
    return <XiangqiScreen {...p} identity={identity} />;
  }
  const online = (extra: Partial<Shell> = {}) => render(<Online {...props({ account, connection: fake, hasBackend: true, ...extra })} />);
  const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));
  /** Opens online game `id` once the family has loaded, as the shell's inbox does. */
  const openLater = async (id: string) => {
    const view = await online();
    await settle();
    await view.rerender(
      <Online {...props({ account, connection: fake, hasBackend: true, launch: { to: 'match', game: 'xiangqi', id } })} />,
    );
  };
  const P = pointFromName;

  beforeEach(() => {
    fake = new FakeXiangqi();
  });

  it('opens a joined invitation and follows the other player’s moves, answering each', async () => {
    const id = fake.open(PEER, 'red', ME);
    fake.join(ME, id);
    await openLater(id);
    await settle();
    expect(card('red')).toBe('Jane Doe, to play, taken: 0');
    // Black at the bottom: John plays Black.
    expect(card('black')).toBe('John Doe, taken: 0');
    expect(top('e9')).toBeGreaterThan(top('e0'));
    const corner = within(screen.getByTestId('pt-i9'));
    expect(corner.getByText('i')).toBeTruthy();
    expect(corner.getByText('9')).toBeTruthy();
    expect(within(screen.getByTestId('pt-e0')).queryByText('e')).toBeNull();
    await act(async () => fake.move(PEER, id, 1, { from: P('h2'), to: P('e2') }));
    await settle();
    expect(label('e2')).toBe('e2, red cannon');
    await point('h9');
    await point('g7');
    await settle();
    expect(fake.games.get(id)!.events.at(-1)!.event).toEqual({ color: 'black', from: P('h9'), to: P('g7') });
    expect(card('red')).toBe('Jane Doe, to play, taken: 0');
    await act(async () => fake.move(PEER, id, 3, { from: P('e2'), to: P('e6') }));
    await settle();
    expect(card('black')).toBe('John Doe, to play, taken: 0');
    expect(card('red')).toBe('Jane Doe, taken: 1');
    expect(fake.present.at(-1)).toBe(id);
  });

  it('says how an online game ended, from the player’s side', async () => {
    const id = fake.open(PEER, 'red');
    fake.join(ME, id);
    await online({ launch: { to: 'match', game: 'xiangqi', id } });
    await settle();
    const moves = MATE.split(' ');
    for (const [i, m] of moves.entries()) {
      await act(async () => fake.move(i % 2 === 0 ? PEER : ME, id, i + 1, { from: P(m.slice(0, 2)), to: P(m.slice(3)) }));
    }
    await settle();
    expect(status()).toBe('Checkmate. Jane Doe wins.');
  });
});
