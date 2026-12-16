import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { GomokuScreen, gomoku } from '../games/gomoku/game';
import { pointFromName } from '../games/gomoku/rules/rules';
import { FakeGomoku, ME, PEER } from './fakeGomoku';
import type { GameScreenProps } from '../games/types';
import { loadFinished } from '../results/finished';
import { useIdentity } from '../screens/useIdentity';
import { setLanguage } from '../ui/i18n';
import * as sound from '../ui/sound';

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
function Gomoku(p: Shell) {
  const identity = useIdentity({ account: null, connection: null });
  return <GomokuScreen {...p} identity={identity} />;
}

const tap = (id: string) => fireEvent.press(screen.getByTestId(id));
const place = (name: string) =>
  fireEvent(screen.getByTestId(`pt-${name}`), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
const label = (name: string) => screen.getByTestId(`pt-${name}`).props.accessibilityLabel as string;
const status = () => screen.getByTestId('gomoku-status').props.children as string;
/** A player's card as a screen reader reads it: the name, and whether they are to play. */
const card = (color: string) => screen.getByTestId(`gomoku-player-${color}`).props.accessibilityLabel as string;

beforeEach(() => {
  globalThis.localStorage.clear();
  setLanguage('en');
});

describe('Gomoku', () => {
  it('lets the last stone land before the ending, without celebrating a bot win', async () => {
    const moves = ['A1', 'A3', 'B1', 'B3', 'C1', 'C3', 'D1', 'D3'].map((name, i) => ({
      kind: 'play',
      color: i % 2 ? 'white' : 'black',
      point: pointFromName(name),
    }));
    localStorage.setItem('gomoku.game', JSON.stringify({ opponent: 'bot', you: 'white', seed: 1, moves }));
    jest.useFakeTimers();
    const cue = jest.spyOn(sound, 'play');
    try {
      await render(<Gomoku {...props()} />);
      expect(cue).not.toHaveBeenCalled();
      await act(async () => jest.advanceTimersByTime(500));
      expect(status()).toBe('Bot wins');
      expect(cue).not.toHaveBeenCalled();
      await act(async () => jest.advanceTimersByTime(100));
      expect(cue.mock.calls).toEqual([['stone']]);
      await act(async () => jest.advanceTimersByTime(500));
      expect(cue.mock.calls).toEqual([['stone'], ['end']]);
    } finally {
      cue.mockRestore();
      jest.useRealTimers();
    }
  });

  it('plays face to face: Black first, then White', async () => {
    await render(<Gomoku {...props()} />);
    await tap('gomoku-play-human');
    expect(card('black')).toBe('Black, to play');
    await place('H8');
    expect(label('H8')).toBe('H8, black stone, last move');
    expect(card('white')).toBe('White, to play');
    await place('H8');
    expect(card('white')).toBe('White, to play');
  });

  it('ends the game at five in a row and offers a new one', async () => {
    await render(<Gomoku {...props()} />);
    await tap('gomoku-play-human');
    for (const name of ['A1', 'A3', 'B1', 'B3', 'C1', 'C3', 'D1', 'D3', 'E1']) await place(name);
    expect(status()).toBe('Black wins!');
    expect(label('A1')).toContain('winning five');
    expect(label('E1')).toContain('last move');
    expect(screen.getByTestId('gomoku-status-top')).toHaveTextContent('Black wins!');
    expect(screen.getByTestId('gomoku-status')).toHaveProp('accessibilityRole', 'header');
    expect(loadFinished('gomoku')).toEqual([
      expect.objectContaining({ mode: 'face_to_face', moves: expect.any(Array), result: { winner: 'black', reason: 'five' } }),
    ]);
    expect(loadFinished('gomoku')[0].moves).toHaveLength(9);
    await place('P15');
    expect(label('P15')).toBe('P15, empty');
    await tap('gomoku-new-game');
    expect(screen.getByTestId('gomoku-play-human')).toBeTruthy();
  });

  it('plays the bot, which answers after a moment', async () => {
    jest.useFakeTimers();
    try {
      await render(<Gomoku {...props()} />);
      await tap('gomoku-play-bot');
      await tap('gomoku-you-black');
      await tap('gomoku-start');
      expect(card('black')).toBe('Player, to play');
      await place('H8');
      expect(card('white')).toBe('Bot, to play');
      await act(async () => jest.runAllTimers());
      expect(card('black')).toBe('Player, to play');
      expect(screen.getAllByLabelText(/white stone/)).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('lets the bot open when the player takes White', async () => {
    jest.useFakeTimers();
    try {
      await render(<Gomoku {...props()} />);
      await tap('gomoku-play-bot');
      await tap('gomoku-you-white');
      await tap('gomoku-start');
      await act(async () => jest.runAllTimers());
      expect(label('H8')).toBe('H8, black stone, last move');
      expect(card('white')).toBe('Player, to play');
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the game on the phone, opens on it again, and the summary says so', async () => {
    const first = await render(<Gomoku {...props()} />);
    await tap('gomoku-play-human');
    await place('H8');
    expect(gomoku.summary()).toEqual({ inProgress: true, opponent: 'human' });
    await first.unmount();
    await render(<Gomoku {...props()} />);
    expect(label('H8')).toBe('H8, black stone, last move');
    expect(card('white')).toBe('White, to play');
  });
});

describe('Gomoku online', () => {
  let fake: FakeGomoku;
  const account = { id: ME, email: 'john.doe@example.com' };

  /** The screen signed in to the fake server, with the shell's family loading Gomoku's games. */
  function Online(p: Shell) {
    const identity = useIdentity({ account, connection: fake, online: [['gomoku', gomoku.online]] });
    return <GomokuScreen {...p} identity={identity} />;
  }
  const online = (extra: Partial<Shell> = {}) => render(<Online {...props({ account, connection: fake, hasBackend: true, ...extra })} />);
  const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));
  /** Opens online game `id` once the family has loaded, as the shell's inbox does. */
  const openLater = async (id: string) => {
    const view = await online();
    await settle();
    await view.rerender(
      <Online {...props({ account, connection: fake, hasBackend: true, launch: { to: 'match', game: 'gomoku', id } })} />,
    );
  };

  beforeEach(() => {
    fake = new FakeGomoku();
  });

  it('opens a joined invitation, waits for the other move and answers it', async () => {
    const id = fake.open(PEER, 'black', ME);
    fake.join(ME, id);
    await openLater(id);
    await settle();
    expect(card('black')).toBe('Jane Doe, to play');
    await act(async () => fake.move(PEER, id, 1, pointFromName('H8')));
    await settle();
    expect(card('white')).toBe('John Doe, to play');
    const cue = jest.spyOn(sound, 'play');
    try {
      await place('J8');
      await settle();
      await act(() => new Promise<void>((r) => setTimeout(r, 140)));
      expect(cue.mock.calls).toEqual([['stone']]);
    } finally {
      cue.mockRestore();
    }
    expect(fake.games.get(id)!.events.map((e) => e.event)).toEqual([
      { kind: 'play', color: 'black', point: pointFromName('H8') },
      { kind: 'play', color: 'white', point: pointFromName('J8') },
    ]);
    expect(card('black')).toBe('Jane Doe, to play');
    expect(fake.present.at(-1)).toBe(id);
    await tap('gomoku-back');
    expect(label('J8')).toBe('J8, empty');
    await place('K8');
    expect(screen.queryByTestId('gomoku-latest')).toBeNull();
    expect(fake.games.get(id)!.events).toHaveLength(2);
  });
});
