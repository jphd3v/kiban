import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { chessGame, ChessScreen, chess as chessParts } from '../games/chess/game';
import { playSan } from '../games/chess/rules/__tests__/helpers';
import { newGame, squareFromName, type GameState } from '../games/chess/rules/rules';
import type { GameScreenProps } from '../games/types';
import { useIdentity } from '../screens/useIdentity';
import { setLanguage } from '../ui/i18n';
import * as sound from '../ui/sound';
import { REPLAY_MS } from '../ui/useLookBack';
import { FakeChess, ME, PEER } from './fakeChess';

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
function Chess(p: Shell) {
  const identity = useIdentity({ account: null, connection: null });
  return <ChessScreen {...p} identity={identity} />;
}

const tap = (id: string) => fireEvent.press(screen.getByTestId(id));
const square = (name: string) =>
  fireEvent(screen.getByTestId(`sq-${name}`), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
const label = (name: string) => screen.getByTestId(`sq-${name}`).props.accessibilityLabel as string;
const status = () => screen.getByTestId('chess-status').props.children as string;
const card = (color: string) => screen.getByTestId(`chess-player-${color}`).props.accessibilityLabel as string;

function keep(game: GameState, opponent: 'bot' | 'human' = 'human', you: 'white' | 'black' = 'white') {
  globalThis.localStorage.setItem('chess.game', JSON.stringify({ opponent, you, seed: 1, moves: game.moves }));
}
const resume = () => render(<Chess {...props({ launch: { to: 'resume', game: 'chess' } })} />);

beforeEach(() => {
  globalThis.localStorage.clear();
  setLanguage('en');
});

describe('Chess', () => {
  it('lands the castle once and takes an en passant pawn as the attacker arrives', () => {
    const castle = playSan(newGame(), 'e4 e5 Nf3 Nc6 Bc4 Bc5');
    expect(chessGame.sounds(castle, playSan(castle, 'O-O'), false)).toEqual([
      { name: 'slide', delay: 0 },
      { name: 'piece', delay: 505 },
    ]);
    const before = playSan(newGame(), 'e4 h6 e5 d5');
    const capture = chessGame.sounds(before, playSan(before, 'exd6'), false);
    expect(capture.map((c) => c.name)).toEqual(['slide', 'take', 'piece']);
    expect(capture[1].delay).toBe(capture[2].delay);
  });

  it('waits for the last capture before sounding checkmate', async () => {
    keep(playSan(newGame(), 'e4 e5 Bc4 Nc6 Qh5 Nf6'));
    jest.useFakeTimers();
    const cue = jest.spyOn(sound, 'play');
    try {
      await resume();
      await square('h5');
      await square('f7');
      await act(async () => jest.advanceTimersByTime(900));
      expect(cue.mock.calls).toEqual([['slide'], ['take'], ['piece']]);
      await act(async () => jest.advanceTimersByTime(150));
      expect(cue.mock.calls.at(-1)).toEqual(['win']);
    } finally {
      cue.mockRestore();
      jest.useRealTimers();
    }
  });

  it('sounds a capture and check in order, and cancels a pending landing on Undo', async () => {
    keep(playSan(newGame(), 'e4 d5 exd5'));
    jest.useFakeTimers();
    const cue = jest.spyOn(sound, 'play');
    try {
      await resume();
      await square('d8');
      await square('d5');
      await act(async () => jest.advanceTimersByTime(800));
      expect(cue.mock.calls).toEqual([['slide'], ['take'], ['piece']]);
      cue.mockClear();
      await square('f1');
      await square('b5');
      await act(async () => jest.advanceTimersByTime(900));
      expect(cue.mock.calls).toEqual([['slide'], ['piece'], ['check']]);
      cue.mockClear();
      await square('c7');
      await square('c6');
      await tap('chess-undo');
      await act(async () => jest.advanceTimersByTime(900));
      expect(cue.mock.calls).toEqual([['slide'], ['undo']]);
    } finally {
      cue.mockRestore();
      jest.useRealTimers();
    }
  });

  it('opens on its board, the pieces where they start behind the ways to play', async () => {
    await render(<Chess {...props()} />);
    const pawn = screen.getByTestId('sq-e2', { includeHiddenElements: true });
    expect(pawn.props.accessibilityLabel).toBe('e2, white pawn');
    expect(screen.queryByTestId('sq-e2')).toBeNull();
    expect(screen.getByTestId('chess-play-bot').props.accessibilityLabel).toBe('Play the bot, You play White');
    expect(screen.getByTestId('chess-play-human')).toBeTruthy();
    expect(screen.queryByTestId('chess-resume')).toBeNull();
    // Headed by the game's name; nothing is being played, so no cards and no ☰.
    expect(screen.getByText('Chess')).toBeTruthy();
    expect(screen.getByText('Trap the other player’s king so it can’t escape: that’s checkmate, and you win.')).toBeTruthy();
    expect(screen.queryByTestId('chess-top-player')).toBeNull();
    expect(screen.queryByTestId('chess-options')).toBeNull();
    // Nothing moves under the choices.
    await fireEvent(pawn, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(pawn.props.accessibilityState).toBeUndefined();
  });

  it('moves by two taps face to face: the piece, then one of its marked squares', async () => {
    await render(<Chess {...props()} />);
    await tap('chess-play-human');
    expect(card('white')).toBe('White, to play, taken: 0');
    expect(status()).toBe('Tap a piece, then a marked square.');
    expect(label('e1')).toBe('e1, white king');
    await square('e2');
    expect(screen.getByTestId('sq-e2').props.accessibilityState).toEqual({ selected: true });
    expect(label('e3')).toBe('e3, empty, can move here');
    expect(label('e4')).toBe('e4, empty, can move here');
    expect(label('e5')).toBe('e5, empty');
    await square('e5');
    expect(screen.getByTestId('sq-e2').props.accessibilityState).toBeUndefined();
    await square('e2');
    await square('e4');
    expect(label('e4')).toBe('e4, white pawn');
    expect(label('e2')).toBe('e2, empty');
    expect(card('black')).toBe('Black, to play, taken: 0');
    // Black's piece answers now; White's no longer does.
    await square('e4');
    expect(screen.getByTestId('sq-e4').props.accessibilityState).toBeUndefined();
    await square('d7');
    await square('d5');
    await square('e4');
    await square('d5');
    expect(label('d5')).toBe('d5, white pawn');
    expect(card('white')).toBe('White, taken: 1');
  });

  it('opens ☰ over the board during a game, where nothing moves until Keep playing', async () => {
    keep(playSan(newGame(), 'e4'), 'bot');
    await render(<Chess {...props()} />);
    await tap('chess-options');
    expect(screen.getByTestId('options-menu')).toBeTruthy();
    expect(screen.queryByTestId('options-sheet')).toBeNull();
    // Rules and Settings stand once, at the foot of the screen; Feedback lives on the Games screen.
    expect(screen.queryByTestId('help')).toBeNull();
    expect(screen.getByTestId('chess-rules')).toBeTruthy();
    expect(screen.queryByTestId('chess-feedback')).toBeNull();
    expect(screen.queryByTestId('chess-top-player')).toBeNull();
    const pawn = screen.getByTestId('sq-d7', { includeHiddenElements: true });
    await fireEvent(pawn, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(pawn.props.accessibilityState).toBeUndefined();
    await tap('options-resume');
    expect(screen.queryByTestId('options-menu')).toBeNull();
    expect(card('black')).toMatch(/^Bot, to play/);
  });

  it('shows check on the king and in the status line', async () => {
    keep(playSan(newGame(), 'e4 f5 Qh5+'));
    await resume();
    expect(label('e8')).toBe('e8, black king, in check');
    expect(status()).toBe('Check! Save your king.');
    await square('e8');
    expect(label('d7')).toBe('d7, black pawn');
    await square('g7');
    expect(label('g6')).toBe('g6, empty, can move here');
    await square('g6');
    expect(label('e8')).toBe('e8, black king');
  });

  it('asks what a pawn on the far row becomes, and takes the move back if the choice is closed', async () => {
    keep(playSan(newGame(), 'a4 b5 axb5 a6 bxa6 Bb7 axb7 Nc6'));
    await resume();
    await square('b7');
    expect(label('a8')).toBe('a8, black rook, can move here');
    await square('b8');
    expect(screen.getByTestId('chess-promotion')).toBeTruthy();
    await tap('sheet-backdrop');
    expect(label('b7')).toBe('b7, white pawn');
    expect(card('white')).toMatch(/^White, to play/);
    await square('b7');
    await square('a8');
    await tap('chess-promote-n');
    expect(label('a8')).toBe('a8, white knight');
    expect(label('b7')).toBe('b7, empty');
    expect(card('black')).toMatch(/^Black, to play/);
  });

  it('keeps the winner visible at both ends on a compact screen with large text', async () => {
    const phone = Dimensions.get('window');
    const small = { width: 360, height: 640, scale: 2, fontScale: 2 };
    try {
      await act(async () => Dimensions.set({ window: small, screen: small }));
      keep(playSan(newGame(), 'f3 e5 g4 Qh4#'));
      await resume();
      expect(status()).toBe('Black wins');
      expect(screen.getByTestId('chess-status-top')).toHaveTextContent('Black wins');
      await tap('chess-result-details');
      expect(screen.getByText('Checkmate! Black wins.')).toBeTruthy();
      await tap('sheet-close');
      expect(screen.queryByText('Checkmate! Black wins.')).toBeNull();
      await tap('chess-result-details-top');
      expect(screen.getByText('Checkmate! Black wins.')).toBeTruthy();
    } finally {
      await act(async () => Dimensions.set({ window: phone, screen: phone }));
    }
  });

  it('says who won by checkmate, and offers a new game', async () => {
    keep(playSan(newGame(), 'f3 e5 g4 Qh4#'));
    await resume();
    expect(status()).toBe('Checkmate! Black wins.');
    expect(label('e1')).toBe('e1, white king, in check');
    expect(screen.getByTestId('chess-new-game')).toBeTruthy();
    expect(chessParts.summary()).toEqual({ inProgress: false });
  });

  it('says why a game is drawn', async () => {
    keep(playSan(newGame(), 'Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8'));
    await resume();
    expect(status()).toBe('A draw: the same position came a third time.');
  });

  it('glides the moving piece to its square, and carries the piece it takes off the board', async () => {
    jest.useFakeTimers();
    try {
      await render(<Chess {...props()} />);
      await tap('chess-play-human');
      const gliding = () => screen.queryByTestId('move-motion', { includeHiddenElements: true });
      expect(gliding()).toBeNull();
      for (const [from, to] of [
        ['e2', 'e4'],
        ['d7', 'd5'],
        ['e4', 'd5'],
      ]) {
        await square(from);
        await square(to);
      }
      // On the board, a white pawn waits hidden on d5 while the black pawn is carried away.
      expect(label('d5')).toBe('d5, white pawn');
      const [taken, mover] = screen.getByTestId('move-motion', { includeHiddenElements: true }).props.children;
      const landing = within(screen.getByTestId('sq-d5')).getByTestId('chess-landing', { includeHiddenElements: true });
      expect(landing).toHaveStyle({ opacity: 0 });
      expect(taken).toHaveLength(1);
      expect(mover).toBeTruthy();
      await act(async () => jest.runAllTimers());
      expect(gliding()).toBeNull();
      expect(screen.queryByTestId('chess-landing')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('plays the bot, which answers after a moment', async () => {
    jest.useFakeTimers();
    try {
      await render(<Chess {...props()} />);
      await tap('chess-play-bot');
      await tap('chess-you-white');
      await tap('chess-start');
      await square('e2');
      await square('e4');
      expect(card('black')).toBe('Bot, to play, taken: 0');
      // The line stays, empty, so the board below it keeps its place.
      expect(status()).toBe('');
      await act(async () => jest.runAllTimers());
      expect(card('white')).toBe('Player, to play, taken: 0');
    } finally {
      jest.useRealTimers();
    }
  });

  it('lets the player take Black: the bot moves first', async () => {
    jest.useFakeTimers();
    try {
      await render(<Chess {...props()} />);
      await tap('chess-play-bot');
      await tap('chess-you-black');
      await tap('chess-start');
      expect(card('white')).toBe('Bot, to play, taken: 0');
      await act(async () => jest.runAllTimers());
      expect(card('black')).toBe('Player, to play, taken: 0');
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the game on the phone, opens on it again, and the summary says so', async () => {
    const first = await render(<Chess {...props()} />);
    await tap('chess-play-human');
    await square('e2');
    await square('e4');
    expect(chessParts.summary()).toEqual({ inProgress: true, opponent: 'human' });
    await first.unmount();
    await render(<Chess {...props()} />);
    expect(label('e4')).toBe('e4, white pawn');
    expect(card('black')).toBe('Black, to play, taken: 0');
  });
});

describe('Chess online', () => {
  let fake: FakeChess;
  const account = { id: ME, email: 'john.doe@example.com' };
  /** The screen signed in to the fake server, with the shell's family loading chess's games. */
  function Online(p: Shell) {
    const identity = useIdentity({ account, connection: fake, online: [['chess', chessParts.online]] });
    return <ChessScreen {...p} identity={identity} />;
  }
  const online = (extra: Partial<Shell> = {}) => render(<Online {...props({ account, connection: fake, hasBackend: true, ...extra })} />);
  const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));
  /** Opens online game `id` once the family has loaded, as the shell's inbox does. */
  const openLater = async (id: string) => {
    const view = await online();
    await settle();
    await view.rerender(<Online {...props({ account, connection: fake, hasBackend: true, launch: { to: 'match', game: 'chess', id } })} />);
  };
  const S = squareFromName;

  beforeEach(() => {
    fake = new FakeChess();
  });

  it('sounds one landing for an unseen opening move and keeps a manual replay quiet', async () => {
    const id = fake.open(PEER, 'white', ME);
    fake.join(ME, id);
    fake.move(PEER, id, 1, { from: S('e2'), to: S('e4') });
    const cue = jest.spyOn(sound, 'play');
    try {
      await openLater(id);
      await settle();
      expect(label('e2')).toBe('e2, white pawn');
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, REPLAY_MS + 100)));
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, 780)));
      expect(label('e4')).toBe('e4, white pawn');
      expect(cue.mock.calls).toEqual([['piece']]);
      await tap('chess-last-move');
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, REPLAY_MS + 100)));
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, 780)));
      expect(cue.mock.calls).toEqual([['piece']]);
    } finally {
      cue.mockRestore();
    }
  });

  it('shows a move missed behind the menu and lets the player watch it again without sending a turn', async () => {
    const id = fake.open(PEER, 'white', ME);
    fake.join(ME, id);
    await openLater(id);
    await settle();
    await tap('chess-options');
    await act(async () => fake.move(PEER, id, 1, { from: S('e2'), to: S('e4') }));
    await settle();
    jest.useFakeTimers();
    try {
      await tap('options-resume');
      expect(label('e2')).toBe('e2, white pawn');
      await act(async () => jest.advanceTimersByTime(REPLAY_MS));
      expect(label('e4')).toBe('e4, white pawn');
      expect(screen.getByTestId('move-motion', { includeHiddenElements: true })).toBeTruthy();
      const top = within(screen.getByTestId('chess-top-player'));
      await fireEvent.press(top.getByLabelText('Replay last move, e2 → e4'));
      expect(label('e2')).toBe('e2, white pawn');
      await act(async () => jest.advanceTimersByTime(REPLAY_MS));
      expect(label('e4')).toBe('e4, white pawn');
      expect(fake.games.get(id)!.events).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('finishes carrying the piece to the player when the opponent resigns immediately', async () => {
    const id = fake.open(ME, 'white', PEER);
    fake.join(PEER, id);
    await openLater(id);
    await settle();
    await square('e2');
    await square('e4');
    await settle();
    await act(async () => fake.move(PEER, id, 2, { from: S('d7'), to: S('d5') }));
    await settle();
    await square('e4');
    await square('d5');
    await settle();
    expect(within(screen.getByTestId('chess-bottom-player')).getByTestId('capture-tally')).toHaveTextContent('taken: 1');
    await act(async () => fake.resignAs(PEER, id, 4));
    await settle();
    expect(screen.getByTestId('move-motion', { includeHiddenElements: true })).toBeTruthy();
  });

  it('shows a quick reply from the right position when it arrives during a replay', async () => {
    const id = fake.open(ME, 'white', PEER);
    fake.join(PEER, id);
    await openLater(id);
    await settle();
    await square('e2');
    await square('e4');
    await settle();
    jest.useFakeTimers();
    try {
      await tap('chess-last-move');
      expect(label('e2')).toBe('e2, white pawn');
      expect(label('e4')).toBe('e4, empty');
      await act(async () => fake.move(PEER, id, 2, { from: S('e7'), to: S('e5') }));
      expect(label('e4')).toBe('e4, white pawn');
      expect(label('e7')).toBe('e7, black pawn');
      await act(async () => jest.advanceTimersByTime(REPLAY_MS));
      expect(label('e5')).toBe('e5, black pawn');
    } finally {
      jest.useRealTimers();
    }
  });

  it('opens a joined invitation and follows the other player’s moves, a promotion among them, answering each', async () => {
    const id = fake.open(PEER, 'white', ME);
    fake.people[1].last_seen_at = new Date().toISOString();
    fake.join(ME, id);
    await openLater(id);
    await settle();
    expect(card('white')).toBe('Jane Doe, to play, taken: 0');
    expect(screen.getByTestId('chess-presence').props.accessibilityLabel).toBe('Online now');
    expect(within(screen.getByTestId('chess-top-player')).getByTestId('chess-player-white')).toBeTruthy();
    expect(within(screen.getByTestId('chess-bottom-player')).getByTestId('chess-player-black')).toBeTruthy();
    // Black at the bottom: John plays Black.
    expect(card('black')).toBe('John Doe, taken: 0');
    const moves: [string, string, string][] = [
      [PEER, 'h2', 'h4'],
      [ME, 'g7', 'g5'],
      [PEER, 'h4', 'g5'],
      [ME, 'g8', 'f6'],
      [PEER, 'g5', 'g6'],
      [ME, 'f6', 'g4'],
      [PEER, 'g6', 'g7'],
      [ME, 'g4', 'f2'],
    ];
    for (const [i, [by, from, to]] of moves.entries()) {
      if (by === PEER) await act(async () => fake.move(PEER, id, i + 1, { from: S(from), to: S(to) }));
      else {
        await square(from);
        await square(to);
      }
      await settle();
    }
    await act(async () => fake.move(PEER, id, 9, { from: S('g7'), to: S('h8'), promotion: 'q' }));
    await settle();
    expect(label('h8')).toBe('h8, white queen');
    expect(card('black')).toBe('John Doe, to play, taken: 1');
    await square('f2');
    await square('d1');
    await settle();
    expect(fake.games.get(id)!.events.at(-1)!.event).toEqual({ color: 'black', from: S('f2'), to: S('d1') });
    expect(card('white')).toBe('Jane Doe, to play, taken: 2');
    expect(fake.present.at(-1)).toBe(id);
  });

  it('says how an online game ended, from the player’s side', async () => {
    const id = fake.open(ME, 'white');
    fake.join(PEER, id);
    await online({ launch: { to: 'match', game: 'chess', id } });
    await settle();
    for (const [i, [from, to]] of [
      ['f2', 'f3'],
      ['e7', 'e5'],
      ['g2', 'g4'],
      ['d8', 'h4'],
    ].entries()) {
      if (i % 2 === 0) {
        await square(from);
        await square(to);
      } else await act(async () => fake.move(PEER, id, i + 1, { from: S(from), to: S(to) }));
      await settle();
    }
    expect(status()).toBe('Checkmate. Jane Doe wins.');
    expect(label('e1')).toBe('e1, white king, in check');
  });
});
