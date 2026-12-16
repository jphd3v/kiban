import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import type { ReactNode } from 'react';
import { AppState, BackHandler, Linking } from 'react-native';
import App from '../../App';
import { reporter } from '../report/install';
import { setLanguage } from '../ui/i18n';
import { colors } from '../ui/theme';
import { FakeOnline, ME, PEER } from './fakeOnline';

/** The shell with two fake games, so selection and launches are tested without Go. */
jest.mock('../games/registry', () => {
  const { Pressable, Text, View } = jest.requireActual('react-native');
  const Fake = (id: string) =>
    function FakeScreen(p: {
      launch: { to: string; id?: string } | null;
      onLaunched: () => void;
      onGames?: () => void;
      onStats?: () => void;
      onOnline?: () => void;
      settings?: ReactNode;
    }) {
      return (
        <View testID={`${id}-screen`}>
          {p.settings}
          <Text testID={`${id}-launch`}>{p.launch ? p.launch.to : 'none'}</Text>
          <Text testID={`${id}-launch-id`}>{p.launch?.id ?? ''}</Text>
          <Pressable testID={`${id}-launched`} onPress={p.onLaunched} />
          <Pressable testID={`${id}-games`} onPress={p.onGames} />
          <Pressable testID={`${id}-stats`} onPress={p.onStats} />
          <Pressable testID={`${id}-family`} onPress={p.onOnline} />
        </View>
      );
    };
  // Each game's online games, as its source loads them: what they ask of the player, set by a test. Beta's
  // games are listed by the shell, which acts on them; Alpha's are not, as Go's.
  const online = (id: 'alpha' | 'beta') => ({
    connect: () => ({
      load: async () => ({ players: [], ...mockOnline[id] }),
      actions: id === 'beta' ? mockActions : undefined,
    }),
  });
  const games = [
    {
      id: 'beta',
      name: 'Beta',
      Screen: Fake('beta'),
      Emblem: () => <View testID="beta-emblem" />,
      summary: () => ({ inProgress: false }),
      online: online('beta'),
      sides: { labels: ['You play Black', 'You play White'], first: 'Black plays first.' },
      family: async () => ({ games: mockFinished }),
      onReturning: (returning: boolean) =>
        returning ? globalThis.localStorage.setItem('beta.returning', '1') : globalThis.localStorage.removeItem('beta.returning'),
    },
    {
      id: 'alpha',
      name: 'Alpha',
      Screen: Fake('alpha'),
      // A game's own splash belongs to a build of that game alone; Kiban shows its sketch instead.
      Splash: () => <View testID="alpha-splash" />,
      Emblem: () => <View testID="alpha-emblem" />,
      summary: () => ({ inProgress: true }),
      online: online('alpha'),
      StatsList: (p: { onOpen: (id: string) => void }) => <Pressable testID="alpha-stats-open" onPress={() => p.onOpen('a1')} />,
      stats: async () => ({
        games: [
          {
            game: 'alpha',
            id: 'a1',
            mode: 'bot',
            outcome: 'won',
            winner: 'white',
            opponent: null,
            startedAt: '2026-11-20T10:00:00.000Z',
            endedAt: '2026-11-20T10:30:00.000Z',
            playMs: 1_800_000,
            moves: 41,
            reason: 'checkmate',
          },
        ],
      }),
    },
  ];
  return {
    GAMES: games,
    ONLINE_GAMES: games.map((g) => [g.id, g.online]),
    gameEntry: (id: string) => games.find((g) => g.id === id),
    destinationOf: (o: { game: string; id?: string }) =>
      games.some((g) => g.id === o.game) ? (o.id ? { to: 'match', ...o } : { to: 'game', game: o.game }) : null,
  };
});

type MockLive = {
  id: string;
  status: 'open' | 'playing';
  createdBy: string;
  invited: string | null;
  seats: [string | null, string | null];
  toMove: string | null;
  createdAt: string;
  updatedAt: string;
};
const mockOnline: Record<'alpha' | 'beta', { yourMove: number; yourMoveGame?: string; invitations: number; live?: MockLive[] }> = {
  alpha: { yourMove: 0, invitations: 0 },
  beta: { yourMove: 0, invitations: 0 },
};
let mockFinished: unknown[] = [];
// Beta's server, as the shell acts on it: each action changes what the next load gives.
const mockActions = {
  join: jest.fn(async (id: string) => {
    const g = mockOnline.beta.live!.find((x) => x.id === id)!;
    Object.assign(g, { status: 'playing', seats: [g.seats[0] ?? mockMe, g.seats[1] ?? mockMe], toMove: g.seats[0] ?? mockMe });
  }),
  cancel: jest.fn(async (id: string) => {
    mockOnline.beta.live = mockOnline.beta.live!.filter((x) => x.id !== id);
  }),
  ask: jest.fn(async (seat: 0 | 1, invited: string | null) => {
    const id = `asked-${(mockOnline.beta.live ??= []).length + 1}`;
    const seats: [string | null, string | null] = seat === 0 ? [mockMe, null] : [null, mockMe];
    const at = new Date().toISOString();
    mockOnline.beta.live.push({ id, status: 'open', createdBy: mockMe, invited, seats, toMove: null, createdAt: at, updatedAt: at });
    return id;
  }),
  watch: jest.fn(() => () => {}),
};
const mockMe = 'aaaaaaaa-0000-4000-8000-000000000001';

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
/** A Beta game Jane asks the player to play, `minutes` ago. */
const invitation = (id: string, minutes = 20): MockLive => ({
  id,
  status: 'open',
  createdBy: PEER,
  invited: ME,
  seats: [PEER, null],
  toMove: null,
  createdAt: ago(minutes),
  updatedAt: ago(minutes),
});
/** A Beta game with Jane, whose last move was `minutes` ago; `toMove` says whose move it is now. */
const playing = (id: string, minutes: number, toMove = ME): MockLive => ({
  id,
  status: 'playing',
  createdBy: PEER,
  invited: ME,
  seats: [PEER, ME],
  toMove,
  createdAt: ago(minutes + 60),
  updatedAt: ago(minutes),
});

// No server unless a test signs in to one.
let mockApi: FakeOnline | null = null;
jest.mock('../net/client', () => ({
  get api() {
    return mockApi;
  },
}));

let outside: (g: { game: string; id?: string }) => void = () => {};

const mockShortcuts = { set: jest.fn(), pin: jest.fn(), canPin: true };
jest.mock('../../modules/shortcuts', () => ({
  setShortcuts: (s: unknown) => mockShortcuts.set(s),
  pinShortcut: (s: unknown) => mockShortcuts.pin(s),
  canPinShortcuts: () => mockShortcuts.canPin,
}));
jest.mock('../screens/outside', () => ({
  useOutsideGame: (on: typeof outside) => {
    outside = on;
  },
}));

// The build is Kiban, with several games: the welcome and the Licences page show its name.
jest.mock('../config', () => {
  const actual = jest.requireActual('../config');
  return { ...actual, build: { ...actual.build, appName: 'Kiban', mark: '棋盤', games: ['beta', 'alpha'] } };
});

const tap = async (id: string) => fireEvent.press(await screen.findByTestId(id));

beforeEach(() => {
  mockApi = null;
  Object.assign(mockOnline, { alpha: { yourMove: 0, invitations: 0 }, beta: { yourMove: 0, invitations: 0 } });
  mockFinished = [];
  jest.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('go.profile', JSON.stringify({ name: 'Jane Doe', level: 'beginner', rating: 150, games: 0 }));
  setLanguage('en');
});

describe('a build with several games', () => {
  it('offers each game’s one thing to do on its card; a game the inbox lists leaves its online games to the inbox', async () => {
    mockApi = new FakeOnline();
    mockApi.joined = true;
    mockOnline.beta.invitations = 1;
    await render(<App />);
    const card = (id: string) => screen.getByTestId(`games-${id}`).props.accessibilityLabel as string;
    await waitFor(() => expect(card('beta')).toBe('Beta, Accept an invitation, 1 invitation to play'));
    expect(card('alpha')).toBe('Alpha, Continue');

    mockOnline.alpha.yourMove = 2;
    Object.assign(mockOnline.beta, { live: [invitation('g1')] });
    await tap('games-alpha');
    await tap('alpha-games');
    await waitFor(() => expect(card('alpha')).toBe('Alpha, Continue, 2 games wait for your move'));
    expect(card('beta')).toBe('Beta');
  });

  it('Continue opens the one thing that waits: the online game on the player’s move, or the game in progress', async () => {
    mockApi = new FakeOnline();
    mockApi.joined = true;
    Object.assign(mockOnline.beta, { yourMove: 1, yourMoveGame: 'g1' });
    await render(<App />);
    await waitFor(() => expect(screen.getByTestId('games-beta')).toHaveTextContent(/Continue/));
    await tap('games-beta');
    expect(screen.getByTestId('beta-launch')).toHaveTextContent('match');
    expect(screen.getByTestId('beta-launch-id')).toHaveTextContent('g1');
    await tap('beta-launched');
    await tap('beta-games');
    // Alpha has a game in progress and nothing online: Continue opens it.
    await tap('games-alpha');
    expect(screen.getByTestId('alpha-launch')).toHaveTextContent('resume');
  });

  it('Continue opens the game’s menu when more than one thing waits', async () => {
    mockApi = new FakeOnline();
    mockApi.joined = true;
    // Alpha's game in progress and an online game on the player's move; Beta's two online games.
    Object.assign(mockOnline.alpha, { yourMove: 1, yourMoveGame: 'g1' });
    Object.assign(mockOnline.beta, { yourMove: 2 });
    await render(<App />);
    await waitFor(() =>
      expect(screen.getByTestId('games-beta').props.accessibilityLabel).toBe('Beta, Continue, 2 games wait for your move'),
    );
    await tap('games-alpha');
    expect(await screen.findByTestId('alpha-launch')).toHaveTextContent('none');
    await tap('alpha-games');
    await tap('games-beta');
    expect(await screen.findByTestId('beta-launch')).toHaveTextContent('none');
  });

  it('sends the reports a member left queued, with no game open', async () => {
    mockApi = new FakeOnline();
    mockApi.joined = true;
    const fake = mockApi;
    reporter.setOwner(fake.identity!.id);
    reporter.captureError(new Error('lost on the Games screen'), 'error', 'test');
    await render(<App />);
    await screen.findByTestId('games-alpha');
    await waitFor(() => expect(fake.reports.map((r) => r.message)).toContain('Error: lost on the Games screen'));
  });

  it('keeps the games played on this phone in the account, and brings down the ones kept on its other phones', async () => {
    mockApi = new FakeOnline();
    mockApi.joined = true;
    const fake = mockApi;
    const record = (id: string, game: string) => ({ format: 1, id, game, endedAt: '2026-11-20T10:00:00.000Z', you: null, result: null });
    const here = record('00000000-0000-4000-8000-0000000000a1', 'alpha');
    const there = record('00000000-0000-4000-8000-0000000000b1', 'beta');
    localStorage.setItem('alpha.finished', JSON.stringify([here]));
    await fake.keepRecord(there);
    await render(<App />);
    await screen.findByTestId('games-alpha');
    await waitFor(() => expect(fake.kept.map((k) => k.id)).toEqual([there.id, here.id]));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('beta.finished') ?? '[]')).toEqual([there]));
  });

  it('lists the games, offers to continue the one in progress, and returns to the list from a game', async () => {
    await render(<App />);
    expect(await screen.findByTestId('games-alpha')).toHaveTextContent(/Continue/);
    expect(screen.getByTestId('games-beta')).not.toHaveTextContent(/Continue/);
    await tap('games-alpha');
    expect(screen.getByTestId('alpha-screen')).toBeTruthy();
    await tap('alpha-games');
    expect(screen.getByTestId('games-beta')).toBeTruthy();
  });

  it('opens the shared profile from Games without mounting a game', async () => {
    await render(<App />);
    await tap('games-profile');
    expect(screen.getByText('Profile')).toBeTruthy();
    expect(screen.queryByTestId('alpha-screen')).toBeNull();
    await tap('hub-back');
    expect(screen.getByTestId('games-alpha')).toBeTruthy();
  });

  it('opens Stats from the profile at all games, and from a game at that game; back returns to where it was', async () => {
    const back = jest.spyOn(BackHandler, 'addEventListener');
    const pressBack = () => act(() => void (back.mock.calls.at(-1)![1] as () => void)());
    await render(<App />);
    await tap('games-profile');
    await tap('hub-stats');
    expect(await screen.findByTestId('stats-all')).toHaveTextContent(/1 game/);
    expect(screen.getByTestId('stats-row-beta')).toHaveTextContent(/No finished games yet/);
    await tap('stats-row-alpha');
    expect(screen.getByTestId('stats-bot')).toHaveTextContent('Won 1 · Lost 0 · Drawn 0 · Left 0');
    // The game's own list of finished games stands in place of the shared one.
    expect(screen.getByTestId('alpha-stats-open')).toBeTruthy();
    expect(screen.queryByTestId('stats-game-row-a1')).toBeNull();
    await tap('stats-back');
    expect(screen.queryByTestId('stats')).toBeNull();
    expect(screen.getByTestId('hub-back')).toBeTruthy();
    await tap('hub-back');
    await tap('games-alpha');
    await tap('alpha-stats');
    expect(await screen.findByTestId('stats-counts')).toBeTruthy();
    expect(screen.getByTestId('stats-game-alpha').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('alpha-screen')).toBeTruthy();
    await pressBack();
    expect(screen.queryByTestId('stats')).toBeNull();
    expect(screen.getByTestId('alpha-screen')).toBeTruthy();
    back.mockRestore();
  });

  it('opens a finished game from a game’s own list in Stats on that game’s board', async () => {
    await render(<App />);
    await tap('games-beta');
    await tap('beta-stats');
    await tap('stats-game-alpha');
    await tap('alpha-stats-open');
    expect(screen.queryByTestId('stats')).toBeNull();
    expect(screen.getByTestId('alpha-launch')).toHaveTextContent('review');
    expect(screen.getByTestId('alpha-launch-id')).toHaveTextContent('a1');
  });

  it('a launch opens the game it names from wherever the player is, and the game acts on it once', async () => {
    await render(<App />);
    await tap('games-alpha');
    await act(async () => outside({ game: 'beta', id: '00000000-0000-4000-9000-000000000001' }));
    expect(screen.queryByTestId('alpha-screen')).toBeNull();
    expect(screen.getByTestId('beta-launch')).toHaveTextContent('match');
    await tap('beta-launched');
    expect(await screen.findByTestId('beta-launch')).toHaveTextContent('none');
  });

  it('a shortcut opens the game it names, with no online game to open', async () => {
    await render(<App />);
    await tap('games-alpha');
    await act(async () => outside({ game: 'beta' }));
    expect(screen.getByTestId('beta-launch')).toHaveTextContent('game');
  });

  it('does not let a delayed artwork measurement override an outside launch', async () => {
    await render(<App />);
    await tap('games-beta');
    await act(async () => outside({ game: 'alpha', id: '00000000-0000-4000-9000-000000000001' }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 350)));
    expect(screen.getByTestId('alpha-launch')).toHaveTextContent('match');
    expect(screen.queryByTestId('beta-screen')).toBeNull();
  });

  it('lists the games by name, and the Games screen’s Settings change the language and where the app opens', async () => {
    await render(<App />);
    const ids = () => screen.getAllByTestId(/^games-(alpha|beta)$/).map((e) => e.props.testID);
    expect(ids()).toEqual(['games-alpha', 'games-beta']);
    await tap('games-settings');
    expect(screen.getByTestId('open-at-menu')).toBeTruthy();
    expect(screen.getByTestId('sound')).toBeTruthy();
    await tap('opt-lang-fi');
    await tap('sheet-close');
    expect(await screen.findByText('Pelit')).toBeTruthy();
    await tap('games-feedback');
    expect(screen.getByTestId('feedback-sheet')).toBeTruthy();
  });

  it('asks for feedback about the app on the Games screen, not about a game', async () => {
    mockApi = new FakeOnline();
    mockApi.joined = true;
    localStorage.setItem('app.pushAsked', 'on');
    await render(<App />);
    await tap('games-feedback');
    expect(screen.getByText(/^The app version \(.+\) is sent along\.$/)).toBeTruthy();
    expect(screen.getByTestId('feedback-text').props.placeholder).toBe('What happened, and in which game? What did you expect?');
    await tap('feedback-idea');
    expect(screen.getByTestId('feedback-text').props.placeholder).toBe('What would make the app better?');
  });

  it('offers each game as a launcher shortcut, and adds one to the home screen from Settings', async () => {
    mockShortcuts.set.mockClear();
    await render(<App />);
    expect(mockShortcuts.set).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 'alpha', label: 'Alpha', link: 'kiban://alpha' }),
      expect.objectContaining({ id: 'beta', label: 'Beta', link: 'kiban://beta' }),
    ]);
    await tap('games-alpha');
    await tap('add-shortcut-beta');
    expect(mockShortcuts.pin).toHaveBeenCalledWith(expect.objectContaining({ id: 'beta', link: 'kiban://beta' }));
  });

  it('a launch naming a game this build lacks changes nothing', async () => {
    await render(<App />);
    await tap('games-alpha');
    await act(async () => outside({ game: 'chess', id: '00000000-0000-4000-9000-000000000001' }));
    expect(screen.getByTestId('alpha-screen')).toBeTruthy();
  });

  it('opens at the main menu until Settings names a game to open at', async () => {
    const first = await render(<App />);
    expect(await screen.findByTestId('games-alpha')).toBeTruthy();
    await tap('games-alpha');
    expect(screen.getByTestId('open-at-menu').props.accessibilityState).toMatchObject({ selected: true });
    await tap('open-at-beta');
    await first.unmount();
    await render(<App />);
    expect(await screen.findByTestId('beta-screen')).toBeTruthy();
  });

  it('opens at the main menu when the game it should open at is not in this build', async () => {
    localStorage.setItem('app.openAt', 'chess');
    await render(<App />);
    expect(await screen.findByTestId('games-alpha')).toBeTruthy();
  });

  it("the welcome shows the app's name, its mark and what the mark means", async () => {
    localStorage.removeItem('go.profile');
    mockApi = new FakeOnline();
    await render(<App />);
    expect(await screen.findByText('One board, many games')).toBeTruthy();
    expect(screen.getByRole('header', { name: /^Kiban\s+棋盤$/ })).toBeTruthy();
  });

  it('a returning player’s games are told, so each takes its own data from the account', async () => {
    localStorage.removeItem('go.profile');
    mockApi = new FakeOnline();
    mockApi.identity = null;
    mockApi.joined = true;
    await render(<App />);
    await tap('welcome-returning');
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'john.doe@example.com');
    await tap('send-code');
    await fireEvent.changeText(screen.getByTestId('sign-in-code'), '123456');
    await tap('verify-code');
    expect(localStorage.getItem('beta.returning')).toBe('1');
  });

  it('a player who signs in as returning but has no profile starts as new in every game', async () => {
    localStorage.removeItem('go.profile');
    mockApi = new FakeOnline();
    mockApi.identity = null;
    await render(<App />);
    await tap('welcome-returning');
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'john.doe@example.com');
    await tap('send-code');
    await fireEvent.changeText(screen.getByTestId('sign-in-code'), '123456');
    await tap('verify-code');
    await tap('welcome-continue');
    await fireEvent.changeText(screen.getByTestId('welcome-name'), 'John Doe');
    await tap('welcome-next');
    await fireEvent.changeText(screen.getByTestId('welcome-family-code'), 'family');
    await tap('welcome-done');
    expect(localStorage.getItem('beta.returning')).toBeNull();
  });

  it('the welcome asks for a name and animal only; the games ask their own questions later', async () => {
    localStorage.removeItem('go.profile');
    await render(<App />);
    await fireEvent.changeText(await screen.findByTestId('welcome-name'), 'Jane Doe');
    await tap('welcome-done');
    expect(await screen.findByTestId('games-beta')).toBeTruthy();
    expect(screen.queryByTestId('welcome-name')).toBeNull();
  });
});

describe('online play on the Games screen', () => {
  const family = () => {
    mockApi = new FakeOnline();
    mockApi.joined = true;
    localStorage.setItem('app.pushAsked', 'on');
  };

  it('lists the invitations and the games on the player’s move, each with its game, person and wait; a tap opens the board', async () => {
    family();
    mockOnline.beta.live = [invitation('g1', 20), playing('g2', 180), playing('g3', 5, PEER)];
    await render(<App />);
    expect(await screen.findByTestId('inbox-g1')).toHaveTextContent(/Beta with Jane Doe/);
    expect(screen.getByTestId('inbox-g1')).toHaveTextContent(/Wants to play with you · asked 20 min ago/);
    expect(screen.getByTestId('inbox-g2')).toHaveTextContent(/Beta with Jane Doe/);
    expect(screen.getByTestId('inbox-g2')).toHaveTextContent(/Your move · waiting 3 h/);
    // A game on the other player's move waits on the Online page, not in the inbox.
    expect(screen.queryByTestId('inbox-g3')).toBeNull();
    await tap('inbox-g2');
    expect(screen.getByTestId('beta-launch')).toHaveTextContent('match');
    expect(screen.getByTestId('beta-launch-id')).toHaveTextContent('g2');
  });

  it('joins an invitation from the inbox and opens its board', async () => {
    family();
    mockOnline.beta.live = [invitation('g1')];
    await render(<App />);
    await tap('inbox-join-g1');
    await waitFor(() => expect(mockActions.join).toHaveBeenCalledWith('g1'));
    expect(await screen.findByTestId('beta-launch')).toHaveTextContent('match');
    expect(screen.getByTestId('beta-launch-id')).toHaveTextContent('g1');
  });

  it('shows what waits on the Online button; back returns to the games', async () => {
    family();
    mockOnline.beta.live = [];
    await render(<App />);
    expect(await screen.findByTestId('games-online')).toHaveTextContent(/No games waiting/);
    await tap('games-online');
    expect(screen.getByTestId('online-page')).toBeTruthy();
    expect(await screen.findByTestId(`online-person-${PEER}`)).toHaveTextContent(/Jane Doe/);
    await tap('online-back');
    expect(screen.queryByTestId('online-page')).toBeNull();
    expect(screen.getByTestId('games-beta')).toBeTruthy();
  });

  it('sets up online play on the Online page: signing in first', async () => {
    mockApi = new FakeOnline();
    mockApi.identity = null;
    await render(<App />);
    expect(await screen.findByTestId('games-online')).toHaveTextContent(/Play online with your family/);
    await tap('games-online');
    expect(screen.getByTestId('online-page')).toBeTruthy();
    expect(screen.getByTestId('sign-in-email')).toBeTruthy();
    expect(screen.getByText(/^Signing in keeps your name, animal and Go rating in your account/)).toBeTruthy();
  });

  it('sets up online play on the Online page: then the family code, after which the page shows the family', async () => {
    mockApi = new FakeOnline();
    // The player here is Jane Doe; the other member has another name, as names are unique in a family.
    mockApi.people[1].name = 'Jill Doe';
    localStorage.setItem('app.pushAsked', 'on');
    await render(<App />);
    await tap('games-online');
    expect(await screen.findByTestId('signed-in')).toHaveTextContent(/Signed in as john.doe@example.com/);
    await fireEvent.changeText(screen.getByTestId('hub-family-code'), 'family');
    await tap('hub-join');
    expect(await screen.findByTestId(`online-person-${PEER}`)).toBeTruthy();
    expect(screen.queryByTestId('hub-family-code')).toBeNull();
  });

  it('shows on the profile when online play is set up', async () => {
    family();
    await render(<App />);
    await tap('games-profile');
    expect(await screen.findByTestId('hub-family-member')).toHaveTextContent(/You’re in the family/);
    expect(screen.getByTestId('signed-in')).toBeTruthy();
  });

  it('lists each person’s games with the player on the Online page, and acts on them', async () => {
    family();
    const mine: MockLive = { ...invitation('g4'), createdBy: ME, invited: PEER, seats: [ME, null] };
    const anyone: MockLive = { ...invitation('g5'), invited: null };
    mockOnline.beta.live = [invitation('g1'), playing('g2', 180), playing('g3', 5, PEER), mine, anyone];
    await render(<App />);
    await tap('games-online');
    const jane = await screen.findByTestId(`online-person-${PEER}`);
    expect(jane).toHaveTextContent(/Wants to play with you/);
    expect(jane).toHaveTextContent(/Your move · waiting 3 h/);
    expect(jane).toHaveTextContent(/Jane Doe’s move/);
    expect(jane).toHaveTextContent(/Waiting for Jane Doe to join/);
    expect(screen.getByTestId('online-anyone')).toHaveTextContent(/Started by Jane Doe/);
    await tap('online-cancel-g4');
    await waitFor(() => expect(mockActions.cancel).toHaveBeenCalledWith('g4'));
    await waitFor(() => expect(screen.queryByTestId('online-cancel-g4')).toBeNull());
    await tap('online-row-g2');
    expect(screen.queryByTestId('online-page')).toBeNull();
    expect(screen.getByTestId('beta-launch-id')).toHaveTextContent('g2');
  });

  it('asks a person to play, starting from the person, then the game and the side', async () => {
    family();
    mockOnline.beta.live = [];
    await render(<App />);
    await tap('games-online');
    await tap(`online-ask-${PEER}`);
    expect(screen.getByTestId('ask-send').props.accessibilityState).toMatchObject({ disabled: true });
    await tap('ask-game-beta');
    expect(screen.getByText('Black plays first.')).toBeTruthy();
    await tap('ask-side-1');
    await tap('ask-send');
    await waitFor(() => expect(mockActions.ask).toHaveBeenCalledWith(1, PEER, {}));
    expect(await screen.findByText('Jane Doe is asked to play Beta')).toBeTruthy();
    await tap('ask-cancel');
    await waitFor(() => expect(mockActions.cancel).toHaveBeenCalledWith('asked-1'));
    await waitFor(() => expect(screen.queryByTestId('ask-cancel')).toBeNull());
  });

  it('highlights only the game just sent to Jane when the confirmation closes', async () => {
    family();
    mockOnline.beta.live = [{ ...invitation('older'), createdBy: ME, invited: PEER, seats: [ME, null] }];
    await render(<App />);
    await tap('games-online');
    await tap(`online-ask-${PEER}`);
    await tap('ask-game-beta');
    await tap('ask-send');
    await tap('ask-done');
    expect(screen.getByTestId('online-game-asked-2')).toHaveStyle({ borderColor: colors.accent });
    expect(screen.getByTestId('online-game-older')).not.toHaveStyle({ borderColor: colors.accent });
  });

  it('opens a game anyone in the family can join', async () => {
    family();
    mockOnline.beta.live = [];
    await render(<App />);
    await tap('games-online');
    await tap('online-open-anyone');
    await tap('ask-game-beta');
    await tap('ask-send');
    await waitFor(() => expect(mockActions.ask).toHaveBeenCalledWith(0, null, {}));
    await tap('ask-done');
    expect(await screen.findByTestId('online-anyone')).toHaveTextContent(/Waiting for someone to join/);
    expect(screen.getByTestId('online-game-asked-1')).toHaveStyle({ borderColor: colors.accent });
  });

  it('opens from a game’s Play online at that game, and back returns to the game', async () => {
    family();
    mockOnline.beta.live = [];
    await render(<App />);
    await tap('games-beta');
    await tap('beta-family');
    expect(screen.getByTestId('online-page')).toBeTruthy();
    await tap(`online-ask-${PEER}`);
    // The game is chosen already: only the side is left.
    expect(screen.getByTestId('ask-game-beta').props.accessibilityState).toMatchObject({ selected: true });
    await tap('sheet-close');
    await tap('online-back');
    expect(screen.queryByTestId('online-page')).toBeNull();
    expect(screen.getByTestId('beta-screen')).toBeTruthy();
  });

  it('says on the Online page what notifications are for while they are off', async () => {
    family();
    mockOnline.beta.live = [];
    await render(<App />);
    await tap('games-online');
    expect(await screen.findByText('Get a notification when it’s your turn, even with the app closed.')).toBeTruthy();
    await tap('push-later');
    expect(screen.queryByTestId('push-note')).toBeNull();
  });

  it('tells more about a person on the Online page, from the family’s finished games', async () => {
    family();
    mockOnline.beta.live = [];
    mockFinished = [
      { game: 'beta', id: 'f1', players: [PEER, ME], winner: PEER, drawn: false, endedAt: '2026-11-20T10:00:00Z', moves: 30 },
    ];
    await render(<App />);
    await tap('games-online');
    await tap(`online-more-${PEER}`);
    expect(await screen.findByTestId(`online-facts-${PEER}`)).toHaveTextContent(/Online games1/);
    expect(screen.getByTestId(`online-facts-${PEER}`)).toHaveTextContent(/Plays mostBeta/);
  });

  it('Stats’ Family tab leads to the Online page for the people, and keeps each game’s top players', async () => {
    family();
    mockOnline.beta.live = [];
    await render(<App />);
    await tap('games-profile');
    await tap('hub-stats');
    await tap('stats-tab-family');
    expect(screen.queryByTestId(`family-player-${PEER}`)).toBeNull();
    await tap('family-stats-people');
    expect(screen.queryByTestId('stats')).toBeNull();
    expect(screen.getByTestId('online-page')).toBeTruthy();
  });
});

describe('the splash of a build with several games', () => {
  it('opens over the Games screen with each game’s sketch, and a tap anywhere leaves it for the games', async () => {
    jest.useFakeTimers();
    try {
      await render(<App />);
      const splash = await screen.findByTestId('games-splash');
      expect(screen.getByTestId('games-splash-alpha')).toBeTruthy();
      expect(screen.getByTestId('games-splash-beta')).toBeTruthy();
      expect(screen.getByRole('header', { name: 'Kiban' })).toBeTruthy();
      expect(screen.getByTestId('games-splash-about')).toHaveTextContent(/^© 2026 JPH · .* · AGPLv3$/);
      expect(screen.queryByTestId('games-splash-close')).toBeNull();
      expect(screen.queryByTestId('alpha-splash')).toBeNull();
      await fireEvent.press(splash);
      // The rows can't say where they are here, so the sketches don't fly and the splash simply closes.
      await act(async () => jest.advanceTimersByTime(500));
      expect(screen.queryByTestId('games-splash')).toBeNull();
      expect(screen.getByTestId('games-alpha')).toBeTruthy();
      expect(screen.getByTestId('alpha-emblem')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('leaves by itself after a moment, and is not shown again on the way back from a game', async () => {
    jest.useFakeTimers();
    try {
      await render(<App />);
      expect(await screen.findByTestId('games-splash')).toBeTruthy();
      await act(async () => jest.advanceTimersByTime(4000));
      expect(screen.queryByTestId('games-splash')).toBeNull();
      await tap('games-alpha');
      await tap('alpha-games');
      expect(screen.queryByTestId('games-splash')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('is not shown when the app opens at a game', async () => {
    localStorage.setItem('app.openAt', 'alpha');
    await render(<App />);
    expect(await screen.findByTestId('alpha-screen')).toBeTruthy();
    expect(screen.queryByTestId('games-splash')).toBeNull();
  });

  it('leaves the Games screen’s licence line to the cover, with a Close button, its own line opening the licences', async () => {
    jest.useFakeTimers();
    try {
      await render(<App />);
      await fireEvent.press(await screen.findByTestId('games-splash'));
      await act(async () => jest.advanceTimersByTime(500));
      await tap('games-about');
      expect(within(screen.getByTestId('games-about-cover')).getByText('Kiban')).toBeTruthy();
      expect(within(screen.getByTestId('games-about-cover')).getByText('棋盤')).toBeTruthy();
      await tap('games-about-cover-about');
      expect(await screen.findByText('Licences')).toBeTruthy();
      expect(screen.getByText(/^Kiban is free software/)).toBeTruthy();
      expect(screen.getByText(/^Kiban is built on these works/)).toBeTruthy();
      expect(screen.getByText(/^The cover picture was made by JPH/)).toBeTruthy();
      await tap('games-about-cover-close');
      await act(async () => jest.advanceTimersByTime(500));
      expect(screen.queryByTestId('games-about-cover')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('notifications in a build with several games', () => {
  it('asks a returning family member on a fresh installation', async () => {
    localStorage.removeItem('go.profile');
    mockApi = new FakeOnline();
    mockApi.identity = null;
    mockApi.joined = true;
    await render(<App />);
    await tap('welcome-returning');
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'john.doe@example.com');
    await tap('send-code');
    await fireEvent.changeText(screen.getByTestId('sign-in-code'), '123456');
    await tap('verify-code');
    expect(await screen.findByTestId('push-page')).toBeTruthy();
  });

  it('are asked about once the splash has gone, over the Games screen, for a player in the family', async () => {
    mockApi = new FakeOnline();
    mockApi.joined = true;
    jest.useFakeTimers();
    try {
      await render(<App />);
      expect(await screen.findByTestId('games-splash')).toBeTruthy();
      expect(screen.queryByTestId('push-page')).toBeNull();
      await fireEvent.press(screen.getByTestId('games-splash'));
      await act(async () => jest.advanceTimersByTime(500));
      expect(await screen.findByTestId('push-page')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('push-page-later'));
      expect(screen.queryByTestId('push-page')).toBeNull();
      expect(screen.getByTestId('games-alpha')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('Settings notifications', () => {
  const status = (granted: boolean, canAskAgain = true) =>
    ({ status: granted ? 'granted' : 'denied', granted, canAskAgain, expires: 'never' }) as Notifications.NotificationPermissionsStatus;
  const setPermission = (p: Notifications.NotificationPermissionsStatus) =>
    jest.mocked(Notifications.getPermissionsAsync).mockImplementation(async () => p);
  const openSettings = async () => {
    await render(<App />);
    await tap('games-settings');
  };
  beforeEach(() => {
    jest.mocked(Notifications.requestPermissionsAsync).mockClear();
    jest.mocked(Linking.openSettings).mockClear();
    localStorage.setItem('app.pushAsked', 'on');
  });
  afterEach(() => setPermission(status(false)));

  it('say they are on, with nothing to turn on', async () => {
    setPermission(status(true));
    await openSettings();
    expect(await screen.findByText('Notifications are on.')).toBeTruthy();
    expect(screen.queryByTestId('notifications-turn-on')).toBeNull();
  });

  it('are asked for through Android while it can still ask, even after Not now, and the status follows', async () => {
    setPermission(status(false));
    localStorage.setItem('go.pushNote', 'off');
    jest.mocked(Notifications.requestPermissionsAsync).mockImplementationOnce(async () => {
      setPermission(status(true));
      return status(true);
    });
    await openSettings();
    expect(await screen.findByText('Notifications are off.')).toBeTruthy();
    await tap('notifications-turn-on');
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Notifications are on.')).toBeTruthy();
    expect(Linking.openSettings).not.toHaveBeenCalled();
  });

  it('a refused question leaves them off and the player can try again', async () => {
    setPermission(status(false));
    await openSettings();
    await tap('notifications-turn-on');
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Notifications are off.')).toBeTruthy();
    expect(screen.getByTestId('notifications-turn-on')).toBeTruthy();
  });

  it('open the app’s Android settings once Android won’t ask again, and are read again on return', async () => {
    setPermission(status(false, false));
    await openSettings();
    expect(await screen.findByText(/Turn them on in the phone’s settings/)).toBeTruthy();
    await tap('notifications-turn-on');
    expect(Linking.openSettings).toHaveBeenCalledTimes(1);
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();

    setPermission(status(true));
    const [, listener] = jest
      .mocked(AppState.addEventListener)
      .mock.calls.filter(([type]) => type === 'change')
      .at(-1)!;
    await act(async () => listener('active'));
    expect(await screen.findByText('Notifications are on.')).toBeTruthy();
    expect(screen.queryByTestId('notifications-turn-on')).toBeNull();
  });

  it('are in each game’s Settings too', async () => {
    setPermission(status(false));
    await render(<App />);
    await tap('games-alpha');
    expect(await screen.findByTestId('notifications-turn-on')).toBeTruthy();
  });
});
