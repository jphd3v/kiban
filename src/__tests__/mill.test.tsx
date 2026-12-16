import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { MillScreen, mill as millParts } from '../games/mill/game';
import { StatsPage } from '../account/StatsPage';
import { botTurn } from '../games/mill/rules/bot';
import { newGame, play, pointFromName, type GameState } from '../games/mill/rules/rules';
import type { GameScreenProps } from '../games/types';
import { loadFinished } from '../results/finished';
import { useIdentity } from '../screens/useIdentity';
import { FakeMill, ME, PEER } from './fakeMill';
import { setLanguage } from '../ui/i18n';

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
function Mill(p: Shell) {
  const identity = useIdentity({ account: null, connection: null });
  return <MillScreen {...p} identity={identity} />;
}

/** Stats at this game, as the shell opens it from the board's foot. */
function Stats() {
  const load = () => millParts.stats({ account: null, connection: null, me: null, members: [] });
  return <StatsPage games={[{ id: 'mill', name: 'Mill', load }]} initial="mill" nameOf={() => undefined} onBack={() => {}} />;
}

const tap = (id: string) => fireEvent.press(screen.getByTestId(id));
const point = (name: string) =>
  fireEvent(screen.getByTestId(`pt-${name}`), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
const label = (name: string) => screen.getByTestId(`pt-${name}`).props.accessibilityLabel as string;
const status = () => screen.getByTestId('mill-status').props.children as string;
const card = (color: string) => screen.getByTestId(`mill-player-${color}`).props.accessibilityLabel as string;

/** Eighteen placements that close no mill, White first: the game then moves on to moving. */
const PLACED = ['a7', 'd7', 'g7', 'g4', 'g1', 'd1', 'a1', 'b6', 'd6', 'f6', 'f4', 'f2', 'd2', 'b2', 'b4', 'c5', 'd5', 'e5'];

function keep(game: GameState, opponent: 'bot' | 'human' = 'human') {
  globalThis.localStorage.setItem('mill.game', JSON.stringify({ opponent, you: 'white', seed: 1, moves: game.moves }));
}

const placed = () =>
  PLACED.reduce((g, n) => {
    const r = play(g, { kind: 'place', to: pointFromName(n) });
    if (!r.ok) throw new Error(r.reason);
    return r.state;
  }, newGame());

beforeEach(() => {
  globalThis.localStorage.clear();
  setLanguage('en');
});

describe('Mill', () => {
  it('places face to face: White first, each card counting the pieces still to place', async () => {
    await render(<Mill {...props()} />);
    await tap('mill-play-human');
    expect(card('white')).toBe('White, to play, to place: 9');
    expect(status()).toBe('Put a piece on any empty point.');
    await point('a7');
    expect(label('a7')).toBe('a7, white piece');
    expect(card('black')).toBe('Black, to play, to place: 9');
    expect(card('white')).toBe('White, to place: 8');
    await point('a7');
    expect(card('black')).toBe('Black, to play, to place: 9');
  });

  it('asks for a piece to take after a mill, and takes only one it may', async () => {
    await render(<Mill {...props()} />);
    await tap('mill-play-human');
    for (const n of ['a7', 'b6', 'd7', 'd6', 'g7']) await point(n);
    expect(status()).toBe('A mill! Take one of the other player’s pieces.');
    expect(label('a7')).toBe('a7, white piece, in a mill');
    expect(label('b6')).toBe('b6, black piece, can be taken');
    await point('a1');
    expect(label('a1')).toBe('a1, empty');
    await point('b6');
    expect(screen.getByTestId('move-motion', { includeHiddenElements: true })).toBeTruthy();
    expect(label('b6')).toBe('b6, empty, piece taken here');
    expect(card('black')).toBe('Black, to play, to place: 7');
    await point('f6');
    expect(label('b6')).toBe('b6, empty');
  });

  it('leaves a hollow mark in the colour taken by each side', async () => {
    await render(<Mill {...props()} />);
    await tap('mill-play-human');
    for (const n of ['a7', 'b6', 'd7', 'd6', 'g7', 'd6']) await point(n);
    expect(screen.getByTestId('mill-imprint-black')).toBeTruthy();
    expect(screen.queryByTestId('capture-tally')).toBeNull();
    for (const n of ['b4', 'c5', 'b2', 'c5']) await point(n);
    expect(label('c5')).toBe('c5, empty, piece taken here');
    expect(screen.getByTestId('mill-imprint-white')).toBeTruthy();
    expect(screen.queryByTestId('mill-imprint-black')).toBeNull();
  });

  it('marks the captured point with motion switched off', async () => {
    const reduce = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    try {
      await render(<Mill {...props()} />);
      await tap('mill-play-human');
      for (const n of ['a7', 'b6', 'd7', 'd6', 'g7', 'b6']) await point(n);
      expect(label('b6')).toBe('b6, empty, piece taken here');
      expect(screen.queryByTestId('move-motion', { includeHiddenElements: true })).toBeNull();
    } finally {
      reduce.mockResolvedValue(false);
    }
  });

  it('moves a piece: tap it, then an empty point next to it', async () => {
    keep(placed());
    await render(<Mill {...props()} />);
    expect(status()).toBe('Move a piece along a line to an empty point next to it.');
    await point('b4');
    expect(screen.getByTestId('pt-b4').props.accessibilityState).toEqual({ selected: true });
    expect(label('a4')).toBe('a4, empty, can move here');
    expect(label('c4')).toBe('c4, empty, can move here');
    await point('e4');
    expect(label('e4')).toBe('e4, empty');
    expect(screen.getByTestId('pt-b4').props.accessibilityState).toBeUndefined();
    await point('b4');
    await point('c4');
    expect(label('c4')).toBe('c4, white piece');
    expect(screen.getByTestId('move-motion', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('move-jump', { includeHiddenElements: true })).toBeNull();
    expect(label('b4')).toBe('b4, empty');
    expect(card('black')).toBe('Black, to play, pieces: 9');
  });

  it('plays the bot, which answers after a moment', async () => {
    jest.useFakeTimers();
    try {
      await render(<Mill {...props()} />);
      await tap('mill-play-bot');
      await tap('mill-you-white');
      await tap('mill-start');
      await point('a7');
      expect(card('black')).toBe('Bot, to play, to place: 9');
      // The line stays, empty, so the board below it keeps its place.
      expect(status()).toBe('');
      await act(async () => jest.runAllTimers());
      expect(card('white')).toBe('Player, to play, to place: 8');
      expect(screen.getAllByLabelText(/black piece/)).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the game on the phone, opens on it again, and the summary says so', async () => {
    const first = await render(<Mill {...props()} />);
    await tap('mill-play-human');
    await point('a7');
    expect(millParts.summary()).toEqual({ inProgress: true, opponent: 'human' });
    await first.unmount();
    await render(<Mill {...props({ launch: { to: 'resume', game: 'mill' } })} />);
    expect(label('a7')).toBe('a7, white piece');
    expect(card('black')).toBe('Black, to play, to place: 9');
  });

  it('keeps a finished game with who played it, when and how it ended, on top of the games counted before', async () => {
    globalThis.localStorage.setItem('go.profile', JSON.stringify({ name: 'Aino' }));
    globalThis.localStorage.setItem('mill.record', JSON.stringify({ won: 2, lost: 0, drawn: 1 }));
    await render(<Mill {...props()} />);
    await tap('mill-play-bot');
    await tap('mill-start');
    await tap('mill-options');
    await tap('resign');
    await tap('resign-yes');
    const [kept, ...more] = loadFinished('mill');
    expect(more).toEqual([]);
    expect(kept).toMatchObject({
      game: 'mill',
      mode: 'bot',
      you: 'white',
      seats: { white: { kind: 'you', name: 'Aino' }, black: { kind: 'bot', seed: expect.any(Number) } },
      moves: [{ kind: 'resign', color: 'white' }],
      moveTimes: [0],
      final: '........................ w 9 9',
      result: { winner: 'black', reason: 'resignation' },
      app: { build: expect.any(String), variant: expect.any(String) },
      install: expect.any(String),
      utcOffset: expect.any(Number),
    });
    expect(kept.startedAt! <= kept.endedAt).toBe(true);
    await render(<Stats />);
    expect((await screen.findByTestId('stats-bot')).props.children).toBe('Won 2 · Lost 1 · Drawn 1 · Left 0');
  });

  it('keeps a game face to face without crediting either side', async () => {
    await render(<Mill {...props()} />);
    await tap('mill-play-human');
    await point('a7');
    await tap('mill-options');
    await tap('resign');
    await tap('resign-yes');
    expect(loadFinished('mill')).toEqual([
      expect.objectContaining({ mode: 'face_to_face', you: null, seats: { white: { kind: 'person' }, black: { kind: 'person' } } }),
    ]);
  });

  it.each([
    [0, 'Black wins! White has only two pieces left.'],
    [100, 'White wins! Black cannot move.'],
  ])('says who won and why (self-play from seed %i)', async (seed, text) => {
    let g = newGame();
    for (let i = 0; i < 400 && !g.result; i++) {
      const r = play(g, botTurn(g, seed + i));
      if (!r.ok) throw new Error(r.reason);
      g = r.state;
    }
    keep(g);
    await render(<Mill {...props({ launch: { to: 'resume', game: 'mill' } })} />);
    expect(status()).toBe(text);
  });
});

describe('Mill online', () => {
  let fake: FakeMill;
  const account = { id: ME, email: 'john.doe@example.com' };
  /** The screen signed in to the fake server, with the shell's family loading Mill's games. */
  function Online(p: Shell) {
    const identity = useIdentity({ account, connection: fake, online: [['mill', millParts.online]] });
    return <MillScreen {...p} identity={identity} />;
  }
  const online = (extra: Partial<Shell> = {}) => render(<Online {...props({ account, connection: fake, hasBackend: true, ...extra })} />);
  const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));
  /** Opens online game `id` once the family has loaded, as the shell's inbox does. */
  const openLater = async (id: string) => {
    const view = await online();
    await settle();
    await view.rerender(<Online {...props({ account, connection: fake, hasBackend: true, launch: { to: 'match', game: 'mill', id } })} />);
  };
  const P = pointFromName;

  beforeEach(() => {
    fake = new FakeMill();
  });

  it('opens a joined invitation, waits for the other turn and answers it, a mill with the piece it takes', async () => {
    const id = fake.open(PEER, 'white', ME);
    fake.join(ME, id);
    await openLater(id);
    await settle();
    expect(card('white')).toBe('Jane Doe, to play, to place: 9');
    // John builds b6 and b4, then closes b6-b4-b2 and takes g1, which is in no mill.
    const turns: [string, string][] = [
      [PEER, 'a7'],
      [ME, 'b6'],
      [PEER, 'g7'],
      [ME, 'b4'],
      [PEER, 'g1'],
    ];
    for (const [i, [by, name]] of turns.entries()) {
      if (by === PEER) await act(async () => fake.move(PEER, id, i + 1, { kind: 'place', to: P(name) }));
      else await point(name);
      await settle();
    }
    expect(card('black')).toBe('John Doe, to play, to place: 7');
    await point('b2');
    expect(status()).toBe('A mill! Take one of the other player’s pieces.');
    await point('g1');
    await settle();
    expect(fake.games.get(id)!.events.at(-1)!.event).toEqual({ kind: 'place', color: 'black', to: P('b2'), remove: P('g1') });
    expect(card('white')).toBe('Jane Doe, to play, to place: 6');
    expect(fake.present.at(-1)).toBe(id);
  });
});
