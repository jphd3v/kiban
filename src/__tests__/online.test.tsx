import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { AppState, AppStateStatus, Linking } from 'react-native';
import App from '../../App';
import { FinishedGame, readFinished } from '../go/finished';
import { pointFromName } from '../go/rules';
import { readable } from '../go/__tests__/records';
import { MatchSync } from '../games/go/online/match';
import { GameEvent, RULES_VERSION } from '../games/go/online/log';
import { setLanguage } from '../ui/i18n';
import * as sound from '../ui/sound';
import { FakeOnline, G1, G2, ME, PEER } from './fakeOnline';

/** Online games on the game screen, against a family server in memory and a second phone. */

let mockServer = new FakeOnline();
const golden = readFinished(readable().find(([f]) => f === 'v1/bot-9-scored.json')![1]) as FinishedGame;
jest.mock('../net/client', () => ({
  get api() {
    return mockServer;
  },
}));

// The bot's network: one that always favours C3.
jest.mock('../../modules/go-net', () => ({
  BOT_NET: 'test-net',
  netAvailable: true,
  preloadNet: jest.fn(),
  evaluateNet: jest.fn(async (_name: string, size: number) => {
    const policy = new Array(size * size).fill(-20);
    policy[2 * size + (size - 3)] = 5;
    return { policy, pass: [-20], value: [0, 0, -20], score: [0], ownership: new Array(size * size).fill(0) };
  }),
}));

// The fake server serves Go's calls alone, so the build holds Go alone.
jest.mock('../config', () => {
  const actual = jest.requireActual('../config');
  return { ...actual, build: { ...actual.build, games: ['go'] } };
});

let mockTestLab = false;
jest.mock('../../modules/test-lab', () => ({
  get onTestLab() {
    return mockTestLab;
  },
}));

let clock = 0;
const realNow = Date.now.bind(Date);
jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clock);
async function tap(id: string) {
  clock += 1000;
  await fireEvent.press(await screen.findByTestId(id));
}
/** Passes, tapping again when the app asks because much of the board is still open. */
async function passAnyway(id: string) {
  await tap(id);
  if (screen.queryAllByText(/^There’s still open space to claim/).length) await tap(id);
}
const point = async (name: string) => {
  clock += 1000;
  await fireEvent(screen.getByTestId(`pt-${name}`), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
};
const label = (name: string) => screen.getByTestId(`pt-${name}`).props.accessibilityLabel as string;
const text = (id: string) => [screen.getByTestId(id).props.children].flat().join('');
/** The message beside the board, or '' when the cards say all there is (whose turn it is). */
const status = () => (screen.queryByTestId('status') ? text('status') : '');
/** Whether the card shows it is this player's turn. */
const toPlay = (c: 'black' | 'white') => /, to play$/.test(screen.getByTestId(`player-${c}`).props.accessibilityLabel as string);

/** Lays out the board, which only draws once it knows its size; a new player's Go shows its question first. */
async function layOut() {
  const area = screen.queryByTestId('board-area');
  if (area) await fireEvent(area, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 700 } } });
}

async function open() {
  const view = await render(<App />);
  await layOut();
  return view;
}

/** Joins the family from the menu's online view. */
/** The profile, on the Games screen in Kiban, which Games above Go's board leads to. */
async function openProfile() {
  if (screen.queryByTestId('hub-games')) await tap('hub-games');
  await tap('games-profile');
}

/** Joins the family from Play online, which opens the shell's Online page at Go. */
async function join() {
  await tap('hub-play-online');
  await fireEvent.changeText(await screen.findByTestId('hub-family-code'), 'family');
  await tap('hub-join');
  await screen.findByTestId('online-open-anyone');
}

/** Opens a 9×9 game as Black from the Online page, which the other phone joins, and opens it on the board; returns that phone. */
async function startGame(): Promise<MatchSync> {
  await join();
  await tap('online-open-anyone');
  await tap('ask-send');
  await tap('ask-done');
  await act(async () => mockServer.join(PEER, G1));
  await tap(`online-row-${G1}`);
  await layOut();
  const peer = await mockServer.peer(G1);
  await waitFor(() => expect(toPlay('black') && status() === '').toBe(true));
  return peer;
}

/** The other phone acts once it has caught up. */
async function peerDoes(peer: MatchSync, event: GameEvent) {
  await act(async () => {
    await peer.refresh();
    const r = await peer.act(event);
    if (!r.ok) throw new Error(JSON.stringify(r.problem));
  });
}

// Links from outside the app: the one it starts with, and those that bring it back.
let initialUrl: string | null = null;
/** Follows a link while the app runs: the mounted app's listener is the one added last. */
async function follow(url: string) {
  const [, listener] = jest.mocked(Linking.addEventListener).mock.calls.at(-1)!;
  await act(async () => listener({ url }));
}

beforeEach(() => {
  clock = 0;
  initialUrl = null;
  jest.spyOn(Linking, 'getInitialURL').mockImplementation(async () => initialUrl);
  localStorage.clear();
  // These tests are about Go, so the app opens straight into it, as Settings' Open at can make it.
  localStorage.setItem('app.openAt', 'go');
  localStorage.setItem('go.confirmMoves', 'off');
  localStorage.setItem('go.profile', JSON.stringify({ name: 'John Doe', level: 'beginner', rating: 150, games: 0 }));
  setLanguage('en');
  mockServer = new FakeOnline();
  mockTestLab = false;
});

describe('online', () => {
  it('both avatars open their cards; refused edits stay there and the game keeps receiving moves', async () => {
    await open();
    const peer = await startGame();
    await tap('profile-white');
    const card = within(screen.getByTestId('member-sheet'));
    expect(card.getByText('Jane Doe')).toBeTruthy();
    expect(card.getByText('🦉')).toBeTruthy();
    expect(card.getByText('Level')).toBeTruthy();
    expect(card.getByText('Rated games')).toBeTruthy();
    expect(card.getByText('Suggested handicap on 19×19')).toBeTruthy();
    expect(card.getByText('No rating yet')).toBeTruthy();
    expect(screen.queryByTestId('member-edit-profile')).toBeNull();
    expect(screen.queryByTestId('hub-player-name')).toBeNull();
    await tap('sheet-backdrop');
    await point('E5');
    await tap('profile-black');
    expect(within(screen.getByTestId('member-sheet')).getByText('John Doe')).toBeTruthy();
    expect(screen.queryByText('Suggested handicap on 19×19')).toBeNull();
    expect(screen.queryByTestId('hub-player-name')).toBeNull();
    await tap('member-edit-profile');
    await fireEvent.changeText(screen.getByTestId('hub-player-name'), 'Jane Doe');
    await tap('hub-back');
    expect(await screen.findByTestId('hub-name-error')).toBeTruthy();
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    await fireEvent.changeText(screen.getByTestId('hub-player-name'), 'Johnny Doe');
    await tap('hub-profile-done');
    await waitFor(() => expect(label('C3')).toBe('C3, white stone'));
    expect(label('E5')).toBe('E5, black stone');
    expect(screen.queryByTestId('hub-player-name')).toBeNull();
    expect(screen.getByTestId('player-black').props.accessibilityLabel).toMatch(/^Johnny Doe/);
  });

  it('disables reserved animals, preserves your choice, and refuses a claim lost to another phone', async () => {
    await open();
    await join();
    await tap('online-back');
    await openProfile();
    await tap('hub-avatar-toggle');
    await waitFor(() => expect(screen.getByTestId('hub-avatar-36').props.accessibilityState.disabled).toBe(true));
    expect(screen.getByTestId('hub-avatar-36').props.accessibilityLabel).toBe('🦉, already chosen');
    // A tap on a reserved animal warns instead of choosing it.
    await tap('hub-avatar-36');
    expect(screen.getByTestId('hub-avatar-warning')).toHaveTextContent('🦉 already belongs to someone in the family. Choose another.');
    expect(mockServer.people[0].avatar).toBeNull();
    await tap('hub-avatar-30');
    await waitFor(() => expect(mockServer.people[0].avatar).toBe('🦘'));
    mockServer.people[1].avatar = '🦘';
    await tap('hub-back');
    await openProfile();
    await tap('hub-avatar-toggle');
    expect(screen.getByTestId('hub-avatar-30').props.accessibilityState.disabled).toBe(false);
    expect(screen.getByTestId('hub-avatar-30').props.accessibilityState.checked).toBe(true);
    mockServer.people[1].avatar = '🐬';
    await tap('hub-avatar-49');
    expect(await screen.findByText('Someone already has that animal. Please choose another.')).toBeTruthy();
    expect(mockServer.people[0].avatar).toBe('🦘');
    await tap('hub-avatar-toggle');
    expect(screen.getByTestId('hub-avatar-49').props.accessibilityState.disabled).toBe(true);
    expect(mockServer.reports).toEqual([]);
  });

  it('does not keep an offline animal that another family member has reserved', async () => {
    localStorage.setItem('go.profile', JSON.stringify({ name: 'John Doe', avatar: '🦉', level: 'beginner', rating: 150, games: 0 }));
    mockServer.joined = true;
    await open();
    await waitFor(() => expect(JSON.parse(localStorage.getItem('go.profile')!).avatar).toBeUndefined());
    expect(mockServer.people[0].avatar).toBeNull();
    await openProfile();
    expect(await screen.findByTestId('hub-avatar-error')).toHaveTextContent('Someone already has that animal. Please choose another.');
    await tap('hub-avatar-toggle');
    expect(screen.getByTestId('hub-avatar-36').props.accessibilityState.disabled).toBe(true);
    expect(mockServer.reports).toEqual([]);
  });

  it('keeps a newcomer on the animal choice when the family has already reserved it', async () => {
    localStorage.removeItem('go.profile');
    await open();
    await tap('welcome-new');
    await fireEvent.changeText(screen.getByTestId('welcome-name'), 'John Doe');
    await tap('welcome-avatar-toggle');
    await tap('welcome-avatar-36');
    await tap('welcome-next');
    await fireEvent.changeText(await screen.findByTestId('welcome-family-code'), 'family');
    await tap('welcome-done');
    expect(await screen.findByTestId('welcome-avatar-error')).toHaveTextContent('Someone already has that animal. Please choose another.');
    expect(mockServer.joined).toBe(false);
    await tap('welcome-avatar-toggle');
    await tap('welcome-avatar-30');
    await tap('welcome-next');
    await tap('welcome-done');
    await layOut();
    await screen.findByTestId('hub-play-online');
    expect(mockServer.people[0].avatar).toBe('🦘');
  });

  it('joins the family once the code matches, from Play online', async () => {
    await open();
    await tap('hub-play-online');
    expect(await screen.findByTestId('online-page')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('hub-family-code'), 'wrong');
    await tap('hub-join');
    expect(await screen.findByTestId('hub-family-error')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('hub-family-code'), 'family');
    await tap('hub-join');
    expect(await screen.findByTestId('online-open-anyone')).toBeTruthy();
    expect(mockServer.joined).toBe(true);
  });

  it('offers only the family games this app can play', async () => {
    await open();
    mockServer.create(PEER, 9, 'white', 0, RULES_VERSION + 1);
    mockServer.create(PEER, 9, 'white');
    await join();
    expect(await screen.findByTestId(`online-join-${G2}`)).toBeTruthy();
    expect(screen.queryByTestId(`online-join-${G1}`)).toBeNull();
  });

  it('counts the games waiting for your move on Play online, games being counted not among them', async () => {
    await open();
    await join();
    await act(async () => {
      for (const size of [9, 13]) mockServer.join(ME, mockServer.create(PEER, size, 'white'));
    });
    expect(await screen.findByTestId(`online-row-${G1}`)).toHaveTextContent(/^Go.*Your move/);
    expect(screen.getByTestId(`online-row-${G2}`)).toHaveTextContent(/Your move/);
    await tap('online-back');
    await waitFor(() => expect(text('hub-play-online-badge')).toBe('2'));
    expect(screen.getByTestId('hub-play-online').props.accessibilityLabel).toBe(
      'Play online, Play others on their own phones, 2 games wait for your move',
    );
    mockServer.games.set(G2, { ...mockServer.games.get(G2)!, to_play: 'white' });
    mockServer.games.set(G1, { ...mockServer.games.get(G1)!, status: 'scoring' });
    await tap('hub-play-online');
    await waitFor(() => expect(screen.getByTestId(`online-row-${G2}`)).not.toHaveTextContent(/Your move/));
    expect(screen.getByTestId(`online-row-${G1}`)).not.toHaveTextContent(/Your move/);
    await tap('online-back');
    await waitFor(() => expect(screen.queryByTestId('hub-play-online-badge')).toBeNull());
  });

  it('asking someone suggests a start for the board size from both ratings', async () => {
    await open();
    mockServer.people[1].rating = 2500;
    await join();
    await tap(`online-ask-${PEER}`);
    expect(screen.getByTestId('ask-game-go').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('ask-side-0').props.accessibilityState.selected).toBe(true);
    expect(await screen.findByText('Suggested from your ratings: you start with 5 black stones.')).toBeTruthy();
    await tap('ask-size-19');
    expect(await screen.findByText('Suggested from your ratings: you start with 9 black stones.')).toBeTruthy();
    await tap('ask-send');
    const created = [...mockServer.games.values()].at(-1)!;
    expect(created).toMatchObject({ size: 19, handicap: 9, black: ME, invited: PEER });
  });

  it('keeps the 19×19 handicap suggestion in the opponent’s card', async () => {
    await open();
    mockServer.people[1].rating = 2150;
    await startGame();
    await tap('profile-white');
    const card = within(screen.getByTestId('member-sheet'));
    expect(card.getByText('Suggested handicap on 19×19')).toBeTruthy();
    expect(card.getByText('Suggested from your ratings: you start with 9 black stones.')).toBeTruthy();
  });

  it.each([
    [null, 0, 'black', null],
    [150, 0, 'black', 'Your ratings are close. No extra stones are suggested.'],
    [250, 1, 'black', 'Suggested from your ratings: you play Black, and White gets only half a point extra.'],
    [50, 1, 'white', 'Suggested from your ratings: Jane Doe plays Black, and White gets only half a point extra.'],
    [-350, 5, 'white', 'Suggested from your ratings: Jane Doe starts with 5 black stones.'],
  ] as const)('suggests a fair start against rating %s, and lets you override it', async (rating, handicap, color, suggestion) => {
    await open();
    mockServer.people[1].rating = rating;
    await join();
    await tap(`online-ask-${PEER}`);
    await waitFor(() => expect(screen.getByTestId(`ask-side-${color === 'black' ? 0 : 1}`).props.accessibilityState.selected).toBe(true));
    expect(screen.getByTestId('hub-game-settings').props.accessibilityLabel).toBe(
      handicap === 0 ? 'Handicap, None' : handicap === 1 ? 'Handicap, 1 stone' : `Handicap, ${handicap} stones`,
    );
    if (suggestion) expect(screen.getByText(suggestion)).toBeTruthy();
    else expect(screen.queryByTestId('ask-suggestion')).toBeNull();
    await tap('hub-game-settings');
    if (handicap > 0) await tap('online-handicap-less');
    else await tap('online-handicap-more');
    await tap('ask-side-1');
    await tap('ask-send');
    expect(mockServer.games.get(G1)).toMatchObject({ white: ME, handicap: handicap > 0 ? handicap - 1 : 1 });
  });

  it('says how to start another game when too many are waiting, without reporting an error', async () => {
    await open();
    for (let i = 0; i < 10; i++) mockServer.create(ME, 9, 'black');
    await join();
    await tap('online-open-anyone');
    await tap('ask-send');
    expect(
      await screen.findByText('You have too many games waiting for someone to join. Open one and cancel it, then try again.'),
    ).toBeTruthy();
    expect(mockServer.games.size).toBe(10);
    expect(mockServer.reports).toEqual([]);
  });

  it('asks someone to play, and opens the game on the board once they join', async () => {
    await open();
    await join();
    await tap(`online-ask-${PEER}`);
    await tap('ask-send');
    expect(mockServer.games.get(G1)?.invited).toBe(PEER);
    await tap('ask-done');
    await act(async () => mockServer.join(PEER, G1));
    await tap(`online-row-${G1}`);
    await layOut();
    await waitFor(() => expect(toPlay('black') && status() === '').toBe(true));
  });

  it('shows a game addressed to you as an ask, and keeps one addressed to someone else out of the list', async () => {
    await open();
    mockServer.create(PEER, 13, 'black');
    mockServer.games.set(G1, { ...mockServer.games.get(G1)!, invited: ME });
    mockServer.create(PEER, 9, 'black');
    mockServer.games.set(G2, { ...mockServer.games.get(G2)!, invited: 'cccccccc-0000-4000-8000-000000000003' });
    await join();
    expect(await screen.findByTestId(`online-game-${G1}`)).toHaveTextContent(/Wants to play with you/);
    expect(screen.queryByTestId(`online-game-${G2}`)).toBeNull();
    await tap(`online-join-${G1}`);
    await waitFor(() => expect(mockServer.games.get(G1)?.status).toBe('playing'));
  });

  it('plays on the game screen: player cards, your stone at the bottom, Back for Undo', async () => {
    await open();
    const peer = await startGame();
    expect(screen.getByTestId('player-white').props.accessibilityLabel).toMatch(/^Jane Doe/);
    expect(screen.getByTestId('player-black').props.accessibilityLabel).toMatch(/^John Doe.*, to play$/);
    // Each card shows the avatar its player picked on their own phone, or their stone without one.
    expect([screen.getByTestId('avatar-white').props.children].flat().join('')).toBe('🦉');
    expect(screen.getByTestId('disc-stone-black')).toBeTruthy();
    expect(screen.queryByTestId('mark-black')).toBeNull();
    expect(screen.getByTestId('mark-white')).toBeTruthy();
    expect(screen.getByTestId('undo').props.accessibilityLabel).toBe('Back');
    expect(screen.getByTestId('undo').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('guide')).toBeTruthy();
    expect(screen.getByTestId('online-connection')).toBeTruthy();
    expect(screen.getByTestId('options')).toBeTruthy();
    await point('E5');
    await waitFor(() => expect(label('E5')).toBe('E5, black stone'));
    expect(toPlay('white')).toBe(true);
    expect(status()).toBe('');
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    await waitFor(() => expect(label('C3')).toBe('C3, white stone'));
    expect(screen.getByTestId('player-black').props.accessibilityLabel).toMatch(/, to play$/);
  });

  it('shows beside the other player whether they are here, kept fresh during the game, or that this phone is offline', async () => {
    await open();
    const peer = await startGame();
    const status = () => screen.getByTestId('online-connection').props.accessibilityLabel;
    mockServer.people[1].last_seen_at = new Date(Date.now() - 10 * 60_000).toISOString();
    await point('E5');
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    await waitFor(() => expect(status()).toBe('Seen 10 min ago'));

    mockServer.people[1].last_seen_at = new Date().toISOString();
    await point('D4');
    await waitFor(() => expect(status()).toBe('Online now'));

    mockServer.offline = true;
    await act(async () => mockServer.ping(G1));
    await waitFor(() => expect(status()).toBe('Offline. Trying again…'));
  });

  it('tells the family which game is on screen, and none in Play online or the menu', async () => {
    await open();
    await startGame();
    await waitFor(() => expect(mockServer.present.at(-1)).toBe(G1));
    await tap('options');
    await tap('new-game');
    await waitFor(() => expect(mockServer.present.at(-1)).toBeNull());
    expect(mockServer.present).toContain(G1);
  });

  it('says no game is on screen as soon as the app is put away, and not again until it returns', async () => {
    const calls = jest.mocked(AppState.addEventListener).mock.calls;
    const before = calls.length;
    await open();
    await startGame();
    await waitFor(() => expect(mockServer.present.at(-1)).toBe(G1));
    const appState = (s: AppStateStatus) => act(async () => calls.slice(before).forEach(([, listener]) => listener(s)));
    await appState('background');
    expect(mockServer.present.at(-1)).toBeNull();
    // A Realtime hint, such as the other player's move, doesn't mark the game as open again.
    await act(async () => void mockServer.create(PEER, 9, 'white'));
    expect(mockServer.present.at(-1)).toBeNull();
    await appState('active');
    expect(mockServer.present.at(-1)).toBe(G1);
  });

  it('Go opens on the online game after the app restarts, until a game on this phone takes its place', async () => {
    const first = await open();
    await startGame();
    await point('E5');
    await first.unmount();
    const second = await open();
    expect(label('E5')).toBe('E5, black stone');

    await tap('options');
    await tap('new-game');
    await tap('hub-play-human');
    await tap('hub-start');
    await point('D4');
    await second.unmount();
    await open();
    expect(label('D4')).toBe('D4, black stone');
    expect(screen.queryByTestId('online-connection')).toBeNull();
  });

  it('names the other player in the game summary, and keeps the Coach off, greyed out', async () => {
    localStorage.setItem('go.teaching', 'on');
    await open();
    await startGame();
    await point('E5');
    await tap('options');
    expect(screen.getByText('9×9 · 🦉 Jane Doe · Move 1')).toBeTruthy();
    await tap('new-game');
    expect(await screen.findByText('9×9 · 🦉 Jane Doe · Move 1')).toBeTruthy();
    await tap('hub-resume');

    await tap('guide');
    const coach = screen.getByTestId('quick-teaching');
    expect(coach.props.accessibilityState).toMatchObject({ checked: false, disabled: true });
    expect(screen.getByText('Off in online games, where you play without its help.')).toBeTruthy();
    await tap('quick-teaching');
    expect(localStorage.getItem('go.teaching')).toBe('on');
  });

  it('finishes with the same review and count as offline, then offers a rematch', async () => {
    await open();
    const peer = await startGame();
    await point('E5');
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    await waitFor(() => expect(toPlay('black') && status() === '').toBe(true));
    await passAnyway('pass');
    await peerDoes(peer, { kind: 'pass', color: 'white' });
    await waitFor(() => expect(status()).toMatch(/^No stones marked/));
    await tap('accept');
    await waitFor(() => expect(status()).toBe('You already accepted. Waiting for the other player.'));
    expect(screen.getByTestId('accept').props.accessibilityState).toMatchObject({ disabled: true });
    await peerDoes(peer, { kind: 'accept', color: 'white' });
    await tap('count-skip');
    expect(await screen.findByTestId('result-card')).toBeTruthy();
    expect(screen.getByTestId('breakdown-black')).toBeTruthy();
    expect(text('result-subtitle')).toMatch(/^by .* points$/);
    expect(screen.getByTestId('rematch').props.accessibilityLabel ?? '').toMatch(/^Rematch/);

    await tap('rematch');
    await waitFor(() => expect(mockServer.games.size).toBe(2));
    await waitFor(() => expect(status()).toBe('Waiting for someone to join'));

    // The finished game is in the profile's list, once, and no longer in the lobby's.
    await tap('options');
    await tap('new-game');
    await tap('hub-play-online');
    expect(screen.queryByTestId(`online-row-${G1}`)).toBeNull();
    await tap('online-back');
    await tap('go-stats');
    const rows = within(screen.getByTestId('hub-history')).getAllByTestId(/^history-/);
    expect(rows).toHaveLength(1);
    // Opened again it shows its result at once, without counting again, and the cards open nothing.
    await tap(rows[0].props.testID);
    expect(await screen.findByTestId('result-card')).toBeTruthy();
    expect(screen.queryByTestId('count-skip')).toBeNull();
    expect(screen.queryByTestId('profile-black')).toBeNull();
    expect(screen.queryByTestId('profile-white')).toBeNull();
    await tap('rematch');
    expect(within(screen.getByTestId('hub-history')).getAllByTestId(/^history-/)).toHaveLength(1);
    await waitFor(() => expect(mockServer.finished.size).toBe(1));
  });

  it('a tap on the other player’s turn sends nothing, and a tap while scoring sends the mark to the other phone', async () => {
    await open();
    const peer = await startGame();
    await point('E5');
    const sent = () => mockServer.events.get(G1)!.length;
    const before = sent();
    await point('D4');
    await act(() => new Promise((r) => setTimeout(r, 50)));
    // Not even tried: a move the other phone's turn would refuse shows a note.
    expect(screen.queryByTestId('board-note')).toBeNull();
    expect(label('D4')).toBe('D4, empty');
    expect(sent()).toBe(before);
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    await waitFor(() => expect(toPlay('black') && status() === '').toBe(true));
    await passAnyway('pass');
    await peerDoes(peer, { kind: 'pass', color: 'white' });
    await waitFor(() => expect(status()).toMatch(/^No stones marked/));
    await point('C3');
    await waitFor(() => expect(label('C3')).toMatch(/^C3, white stone, marked dead/));
    expect(mockServer.events.get(G1)!.at(-1)!.event).toMatchObject({ kind: 'mark', color: 'black', point: pointFromName(9, 'C3') });
  });

  it('plays a stone missed in the background once when the board is visible again', async () => {
    const calls = jest.mocked(AppState.addEventListener).mock.calls;
    const before = calls.length;
    const appState = (s: AppStateStatus) => act(async () => calls.slice(before).forEach(([, listener]) => listener(s)));
    await open();
    const peer = await startGame();
    await point('E5');
    await waitFor(() => expect(label('E5')).toBe('E5, black stone'));
    await appState('background');
    const cue = jest.spyOn(sound, 'play');
    try {
      await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
      await waitFor(() => expect(label('C3')).toBe('C3, white stone'));
      expect(cue).not.toHaveBeenCalledWith('stone');
      await appState('active');
      expect(label('C3')).toBe('C3, empty');
      await waitFor(() => expect(label('C3')).toBe('C3, white stone'));
      expect(cue.mock.calls.filter(([name]) => name === 'stone')).toHaveLength(1);
      await appState('background');
      await appState('active');
      expect(label('C3')).toBe('C3, white stone');
    } finally {
      cue.mockRestore();
    }
  });

  it('replays a stone from the other player’s card without sending a move', async () => {
    await open();
    const peer = await startGame();
    await point('E5');
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    const replay = await screen.findByLabelText('Replay last move, C3');
    const before = mockServer.events.get(G1)!.length;
    await fireEvent.press(replay);
    expect(label('C3')).toBe('C3, empty');
    await point('D4');
    expect(label('D4')).toBe('D4, empty');
    await waitFor(() => expect(label('C3')).toBe('C3, white stone'));
    expect(mockServer.events.get(G1)).toHaveLength(before);
  });

  it('Back and Forward look through the played moves, a tap returns to the latest, and nothing is sent', async () => {
    await open();
    const peer = await startGame();
    await point('E5');
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    await waitFor(() => expect(label('C3')).toBe('C3, white stone'));
    const sent = () => mockServer.events.get(G1)!.length;
    const before = sent();
    expect(screen.getByTestId('undo').props.accessibilityLabel).toBe('Back');
    expect(screen.getByTestId('redo').props.accessibilityLabel).toBe('Forward');
    expect(screen.queryByTestId('latest')).toBeNull();

    await tap('undo');
    expect(label('C3')).toBe('C3, empty');
    expect(label('E5')).toBe('E5, black stone');
    expect(status()).toBe('Looking back: move 1 of 2');
    expect(screen.getByTestId('looking-back')).toBeTruthy();
    // The first move is as far back as it goes.
    expect(screen.getByTestId('undo').props.accessibilityState).toMatchObject({ disabled: true });
    await tap('redo');
    expect(label('C3')).toBe('C3, white stone');
    expect(status()).toBe('');
    expect(screen.queryByTestId('looking-back')).toBeNull();

    await tap('undo');
    await tap('latest');
    expect(label('C3')).toBe('C3, white stone');
    expect(toPlay('black')).toBe(true);

    // A tap while looking back plays nothing: it comes back to the latest move, where the next tap plays.
    await tap('undo');
    await point('D4');
    expect(label('D4')).toBe('D4, empty');
    expect(label('C3')).toBe('C3, white stone');
    expect(sent()).toBe(before);
    await point('D4');
    await waitFor(() => expect(label('D4')).toBe('D4, black stone'));
    expect(sent()).toBe(before + 1);
  });

  it('the menu, Settings or a player’s card opened while looking back returns to the latest move, then opens', async () => {
    await open();
    const peer = await startGame();
    await point('E5');
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    await waitFor(() => expect(label('C3')).toBe('C3, white stone'));
    for (const [opens, shows] of [
      ['options', 'options-menu'],
      ['guide', 'guide-sheet'],
      ['profile-white', 'member-sheet'],
      ['profile-black', 'member-sheet'],
    ]) {
      await tap('undo');
      expect(label('C3')).toBe('C3, empty');
      // The board comes back first, so the player sees it, and the sheet opens a moment later.
      await tap(opens);
      expect(label('C3')).toBe('C3, white stone');
      expect(screen.queryByTestId('looking-back')).toBeNull();
      expect(screen.queryByTestId(shows)).toBeNull();
      expect(await screen.findByTestId(shows)).toBeTruthy();
      // The menu names the game by its moves played, not the one looked at.
      if (opens === 'options') {
        expect(screen.getByText('9×9 · 🦉 Jane Doe · Move 2')).toBeTruthy();
        await tap('options-resume');
      } else await tap('sheet-backdrop');
    }
  });

  it('a move arriving while looking back leaves the view where it is, and says a new move is in', async () => {
    await open();
    const peer = await startGame();
    await point('E5');
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    await waitFor(() => expect(label('C3')).toBe('C3, white stone'));
    await point('D4');
    await waitFor(() => expect(label('D4')).toBe('D4, black stone'));
    await tap('undo');
    await tap('undo');
    expect(status()).toBe('Looking back: move 1 of 3');
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'G7') });
    await waitFor(() => expect(status()).toBe('Looking back: move 1 of 4'));
    expect(within(screen.getByTestId('board-note')).getByText('A new move came in. Tap Latest to see it.')).toBeTruthy();
    expect(label('C3')).toBe('C3, empty');
    expect(label('G7')).toBe('G7, empty');
    await tap('latest');
    expect(label('G7')).toBe('G7, white stone');
  });

  it('opening the game after the other player moved plays their move once, and not again', async () => {
    const first = await open();
    const peer = await startGame();
    await point('E5');
    // The menu covers the game while the other player moves.
    await tap('options');
    await tap('new-game');
    await screen.findByTestId('hub-resume');
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    await tap('hub-resume');
    expect(label('C3')).toBe('C3, empty');
    expect(status()).toBe('');
    await waitFor(() => expect(label('C3')).toBe('C3, white stone'));
    expect(toPlay('black')).toBe(true);

    await tap('options');
    await tap('new-game');
    await tap('hub-resume');
    expect(label('C3')).toBe('C3, white stone');
    await first.unmount();
    await open();
    expect(label('C3')).toBe('C3, white stone');
  });

  it('resigns from Options, after asking', async () => {
    await open();
    await startGame();
    await tap('options');
    await tap('resign');
    expect(screen.getByText('Resign? You will lose this game.')).toBeTruthy();
    await tap('resign-yes');
    await waitFor(() => expect(text('result-subtitle')).toBe('You resigned'));
    expect(text('result-title')).toBe('Jane Doe wins');
  });

  it('the result shows the player’s rank and how the game moved it, with ranks on', async () => {
    localStorage.setItem('go.showRanks', 'on');
    await open();
    await startGame();
    await tap('options');
    await tap('resign');
    await tap('resign-yes');
    await waitFor(() => expect(text('result-subtitle')).toBe('You resigned'));
    // A new player's first loss against an even rating takes them a rank down.
    expect(await screen.findByText('Your rank: 21k')).toBeTruthy();
    expect(screen.getByTestId('rank-down')).toBeTruthy();
    expect(screen.getByLabelText('Your rank: 21k, down from 20k')).toBeTruthy();
  });

  it('a game that ended before this phone kept ratings says it was not rated', async () => {
    await open();
    await startGame();
    localStorage.setItem('go.ratedGames', JSON.stringify({ since: '2099-01-01T00:00:00.000Z', ids: [] }));
    await tap('options');
    await tap('resign');
    await tap('resign-yes');
    await waitFor(() => expect(text('result-subtitle')).toBe('You resigned'));
    expect(await screen.findByText('Older game: not rated')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('go.profile')!)).toMatchObject({ rating: 150, games: 0 });
  });

  it('keeps the finished game with the server times of its first event and the one that ended it', async () => {
    await open();
    const peer = await startGame();
    clock += 60_000;
    await point('E5');
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    await tap('options');
    await tap('resign');
    await tap('resign-yes');
    await waitFor(() => expect(text('result-subtitle')).toBe('You resigned'));
    const events = mockServer.events.get(G1)!;
    const [{ game }] = JSON.parse(localStorage.getItem('go.finishedGames')!);
    expect(events[0].created_at).not.toBe(mockServer.games.get(G1)!.created_at);
    expect([game.startedAt, game.endedAt]).toEqual([events[0].created_at, events.at(-1)!.created_at]);
    expect(game.startedAt < game.endedAt).toBe(true);
    expect(game.meta).toMatchObject({ player: ME, opponent: PEER, you: 'black' });
  });

  it('sends feedback from the Games screen without the online game left there', async () => {
    await open();
    await startGame();
    await tap('options');
    await tap('new-game');
    await tap('hub-games');
    await tap('games-feedback');
    await fireEvent.changeText(await screen.findByTestId('feedback-text'), 'The board is great');
    await tap('feedback-send');
    expect(await screen.findByText('Thank you! Your message was sent.')).toBeTruthy();
    const report = mockServer.reports.find((r) => r.message === 'The board is great');
    expect(report).toBeTruthy();
    expect(report?.details).not.toMatchObject({ game_id: G1 });
  });

  it('keeps one game at a time: opening an online game asks before it gives up the game on this phone', async () => {
    await open();
    await tap('hub-play-human');
    await tap('hub-start');
    await point('D4');
    mockServer.join(ME, mockServer.create(PEER, 9, 'white'));
    await tap('options');
    await tap('new-game');
    await join();
    await tap(`online-row-${G1}`);
    expect(await screen.findByTestId('lobby-replace-confirm')).toBeTruthy();
    await tap('lobby-keep');
    await tap('hub-resume');
    expect(label('D4')).toBe('D4, black stone');

    await tap('options');
    await tap('new-game');
    await tap('hub-play-online');
    await tap(`online-row-${G1}`);
    await tap('lobby-discard');
    await layOut();
    await waitFor(() => expect(toPlay('black')).toBe(true));
    expect(label('D4')).toBe('D4, empty');

    // Keep playing continues the online game, the only one there is.
    await tap('options');
    await tap('new-game');
    expect(screen.getByTestId('hub-resume').props.accessibilityLabel).toMatch(/^Keep playing, 9×9/);

    // A game on this phone doesn't ask first: the online game still waits in Play online.
    await tap('hub-play-human');
    await tap('hub-start');
    expect(screen.queryByTestId('hub-replace-confirm')).toBeNull();
    await tap('options');
    await tap('new-game');
    await tap('hub-play-online');
    expect(await screen.findByTestId(`online-row-${G1}`)).toBeTruthy();
  });
});

describe('identity and finished games', () => {
  it('offers language and the licence from the welcome choices', async () => {
    localStorage.removeItem('go.profile');
    mockServer.identity = null;
    await open();
    await tap('welcome-lang-fi');
    expect(screen.getByTestId('welcome-lang-fi').props.accessibilityState).toEqual({ selected: true });
    await tap('welcome-about');
    expect(screen.getByTestId('welcome-about-cover')).toBeTruthy();
    await tap('welcome-about-cover-close');
    expect(screen.getByTestId('welcome-new')).toBeTruthy();
  });

  it('the welcome keeps the profile on this device and needs no account or connection', async () => {
    localStorage.removeItem('go.profile');
    mockServer.identity = null;
    mockServer.offline = true;
    await open();
    await tap('welcome-new');
    await fireEvent.changeText(screen.getByTestId('welcome-name'), 'John Doe');
    // Sign-in is offered after the questions, never among them, and can be passed by.
    expect(screen.queryByTestId('sign-in-email')).toBeNull();
    await tap('welcome-next');
    expect(screen.getByTestId('sign-in-email')).toBeTruthy();
    expect(screen.queryByTestId('welcome-family-code')).toBeNull();
    await tap('welcome-done');
    await layOut();
    expect(await screen.findByTestId('hub-play-bot')).toBeTruthy();
    expect(mockServer.joined).toBe(false);
    await openProfile();
    expect(screen.getByTestId('sign-in-email')).toBeTruthy();
    expect(screen.queryByTestId('hub-family-code')).toBeNull();
  });

  it('the welcome signs in and joins the family, and the family sees the animal picked there', async () => {
    localStorage.removeItem('go.profile');
    mockServer.identity = null;
    await open();
    await tap('welcome-new');
    await fireEvent.changeText(screen.getByTestId('welcome-name'), 'John Doe');
    await tap('welcome-avatar-toggle');
    await tap('welcome-avatar-3');
    await tap('welcome-next');
    await signIn();
    await fireEvent.changeText(await screen.findByTestId('welcome-family-code'), 'wrong');
    await tap('welcome-done');
    expect(await screen.findByTestId('welcome-error')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('welcome-family-code'), 'family');
    await tap('welcome-done');
    await layOut();
    expect(await screen.findByTestId('hub-play-bot')).toBeTruthy();
    expect(mockServer.joined).toBe(true);
    await waitFor(() => expect(mockServer.people[0].avatar).toBe('🦊'));
    await tap('hub-play-online');
    expect(await screen.findByTestId('online-open-anyone')).toBeTruthy();
    // Joining tells the family no level the player hasn't given: Go still asks it before the first game against the bot.
    await tap('online-back');
    await tap('hub-play-bot');
    expect(mockServer.people[0].level ?? null).toBeNull();
    // The answer reaches the account at once.
    await tap('hub-level-casual');
    await waitFor(() => expect(mockServer.people[0].level).toBe('casual'));
  });

  it('a returning player signs in and gets the family’s profile back without answering the questions', async () => {
    localStorage.removeItem('go.profile');
    mockServer.identity = null;
    mockServer.joined = true;
    Object.assign(mockServer.people[0], {
      name: 'Cloud name',
      avatar: '🐢',
      level: 'intermediate',
      rating_since: '2026-10-01T00:00:00.000+00:00',
      rating: 900,
      rated_games: 12,
    });
    await open();
    await tap('welcome-returning');
    expect(screen.queryByTestId('welcome-name')).toBeNull();
    // Back goes to the first choice, as Android's back does.
    await tap('welcome-back');
    await tap('welcome-returning');
    await signIn();
    expect(await screen.findByTestId('hub-play-bot')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('go.profile') ?? '{}')).toMatchObject({
      name: 'Cloud name',
      avatar: '🐢',
      level: 'intermediate',
      rating: 900,
      games: 12,
    });
  });

  it('a phone whose stored level date is newer than the account’s takes the account’s rating back', async () => {
    localStorage.setItem(
      'go.profile',
      JSON.stringify({ name: 'John Doe', avatar: '🦊', level: 'beginner', rating: 151, games: 1, ratingSince: '2026-11-14T15:28:51.798Z' }),
    );
    Object.assign(mockServer.people[0], {
      level: 'basics',
      rating_since: '2026-10-24T00:00:00.000+00:00',
      rating: 1346,
      rated_games: 278,
    });
    await open();
    await join();
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem('go.profile') ?? '{}')).toMatchObject({ level: 'basics', rating: 1346, games: 278 }),
    );
    expect(mockServer.people[0]).toMatchObject({ level: 'basics', rated_games: 278 });
  });

  it('sends a level chosen offline when the phone next joins the account', async () => {
    localStorage.setItem(
      'go.profile',
      JSON.stringify({
        name: 'John Doe',
        avatar: '🦊',
        level: 'club',
        rating: 1500,
        games: 0,
        ratingSince: '2026-11-15T00:00:00.000Z',
        unsent: true,
      }),
    );
    Object.assign(mockServer.people[0], {
      level: 'basics',
      rating_since: '2026-10-24T00:00:00.000+00:00',
      rating: 1346,
      rated_games: 278,
    });
    await open();
    await join();
    await waitFor(() => expect(mockServer.people[0]).toMatchObject({ level: 'club', rating_since: '2026-11-15T00:00:00.000Z' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('go.profile') ?? '{}').unsent).toBeUndefined());
  });

  it('the keyboard’s own key sends the code and signs in, so the buttons may stay under the keyboard', async () => {
    localStorage.removeItem('go.profile');
    mockServer.identity = null;
    mockServer.joined = true;
    await open();
    await tap('welcome-returning');
    // An address that isn't one yet sends nothing.
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'john.doe@');
    await fireEvent(screen.getByTestId('sign-in-email'), 'submitEditing');
    expect(screen.queryByTestId('sign-in-code')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'john.doe@example.com');
    await fireEvent(screen.getByTestId('sign-in-email'), 'submitEditing');
    await fireEvent.changeText(await screen.findByTestId('sign-in-code'), '123456');
    await fireEvent(screen.getByTestId('sign-in-code'), 'submitEditing');
    expect(await screen.findByTestId('hub-play-bot')).toBeTruthy();
  });

  it('a returning player whose email has no family profile answers the questions, then joins with the code', async () => {
    localStorage.removeItem('go.profile');
    mockServer.identity = null;
    await open();
    await tap('welcome-returning');
    await signIn();
    await tap('welcome-continue');
    await fireEvent.changeText(screen.getByTestId('welcome-name'), 'John Doe');
    await tap('welcome-next');
    expect(screen.getByTestId('signed-in')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('welcome-family-code'), 'family');
    await tap('welcome-done');
    await layOut();
    expect(await screen.findByTestId('hub-play-bot')).toBeTruthy();
    expect(mockServer.joined).toBe(true);
  });

  it('joining keeps the animal picked on this phone, and the phone takes the family’s when it has one', async () => {
    localStorage.setItem('go.profile', JSON.stringify({ name: 'John Doe', avatar: '🦊', level: 'beginner', rating: 150, games: 0 }));
    await open();
    await join();
    await waitFor(() => expect(mockServer.people[0].avatar).toBe('🦊'));
    await tap('online-back');
    await openProfile();
    expect(screen.getByTestId('hub-player-name').props.value).toBe('John Doe');
    expect(JSON.parse(localStorage.getItem('go.profile') ?? '{}').avatar).toBe('🦊');
  });

  it('a signed-in player joins from the profile; a wrong code or a name in use keeps them out', async () => {
    localStorage.setItem('go.profile', JSON.stringify({ name: 'jane doe', level: 'beginner', rating: 150, games: 0 }));
    await open();
    await openProfile();
    await fireEvent.changeText(screen.getByTestId('hub-family-code'), 'wrong');
    await tap('hub-join');
    expect(await screen.findByText('That family code did not match. Please try again.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('hub-family-code'), 'family');
    await tap('hub-join');
    expect(await screen.findByText('Someone already has that name. Please choose another.')).toBeTruthy();
    expect(mockServer.joined).toBe(false);
    await fireEvent.changeText(screen.getByTestId('hub-player-name'), 'John Doe');
    await tap('hub-profile-done');
    await openProfile();
    await fireEvent.changeText(screen.getByTestId('hub-family-code'), 'family');
    await tap('hub-join');
    expect(await screen.findByText('You’re in the family and can play online with others on their own devices.')).toBeTruthy();
    expect(mockServer.joined).toBe(true);
  });

  it('a finished game stays on this device, and goes to the account on joining the family, with Go closed', async () => {
    await open();
    await start();
    await tap('options');
    await tap('resign');
    await tap('resign-yes');
    await screen.findByTestId('result-card');
    // Played signed in, so the record names its owner even without a family.
    const [{ game }] = JSON.parse(localStorage.getItem('go.finishedGames')!);
    expect(game.meta).toMatchObject({ mode: 'bot', player: ME });
    await tap('options');
    await tap('new-game');
    await tap('go-stats');
    expect(within(screen.getByTestId('hub-history')).getByText('You lost by resignation')).toBeTruthy();
    await tap('stats-back');
    await openProfile();
    await fireEvent.changeText(screen.getByTestId('hub-family-code'), 'family');
    await tap('hub-join');
    await screen.findByText('You’re in the family and can play online with others on their own devices.');
    const rated = JSON.parse(localStorage.getItem('go.profile')!);
    // Joining sends Go's games from the Games screen, with Go closed.
    await waitFor(() => expect(mockServer.finished.size).toBe(1));
    await tap('hub-back');
    await tap('games-go');
    await tap('go-stats');
    expect(within(screen.getByTestId('hub-history')).getByText('You lost by resignation')).toBeTruthy();
    // The server works the rating out from the game it now has: the same one the phone showed.
    await waitFor(() => expect(mockServer.people[0]).toMatchObject({ level: rated.level, rating: rated.rating, rated_games: 1 }));
    expect(JSON.parse(localStorage.getItem('go.profile')!)).toMatchObject({ rating: rated.rating, games: 1 });
  });

  it('lists the games from the account’s other phones, and marks one this phone has not sent yet', async () => {
    mockServer.joined = true;
    const there = { ...golden, id: '11111111-0000-4000-8000-000000000001', meta: { ...golden.meta, player: ME } } as FinishedGame;
    await mockServer.recordFinishedGame(there);
    await open();
    await tap('go-stats');
    expect(await screen.findByTestId(`history-${there.id}`)).toBeTruthy();
    expect(text('hub-history-hint')).toBe('Saved on this device and in your account.');
    expect(screen.queryByTestId(`unsent-${there.id}`)).toBeNull();
    await tap('stats-back');
    mockServer.offline = true;
    await start();
    await tap('options');
    await tap('resign');
    await tap('resign-yes');
    await screen.findByTestId('result-card');
    await tap('options');
    await tap('new-game');
    await tap('go-stats');
    const [{ game }] = JSON.parse(localStorage.getItem('go.finishedGames')!);
    expect(screen.getByTestId(`unsent-${game.id}`)).toBeTruthy();
    expect(screen.getAllByTestId(/^unsent-/)).toHaveLength(1);
  });

  it('a name taken in the family is refused when renaming, and the old name stays', async () => {
    await open();
    await join();
    await tap('online-back');
    await openProfile();
    await fireEvent.changeText(screen.getByTestId('hub-player-name'), 'Jane Doe');
    await tap('hub-profile-done');
    expect(await screen.findByTestId('hub-name-error')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('hub-player-name'), 'Johnny Doe');
    await tap('hub-profile-done');
    await waitFor(() => expect(mockServer.people[0].name).toBe('Johnny Doe'));
  });
});

/** Signs in with an emailed code from whatever page shows the email field. */
async function signIn() {
  await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'john.doe@example.com');
  await tap('send-code');
  await fireEvent.changeText(screen.getByTestId('sign-in-code'), '123456');
  await tap('verify-code');
}

/** Starts a game against the bot from the main menu. */
async function start() {
  await tap('hub-play-bot');
  await tap('hub-start');
}

describe('email sign-in', () => {
  it('sends no code from Google’s test devices, whose crawler types made-up addresses', async () => {
    mockTestLab = true;
    mockServer.identity = null;
    const sendCode = jest.spyOn(mockServer, 'sendCode');
    await open();
    await tap('hub-play-online');
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'crawler@example.com');
    await tap('send-code');
    expect(await screen.findByTestId('sign-in-error')).toBeTruthy();
    expect(sendCode).not.toHaveBeenCalled();
  });

  it('sends no code to the crawler’s address, even where the phone doesn’t say it is a test device', async () => {
    mockServer.identity = null;
    const sendCode = jest.spyOn(mockServer, 'sendCode');
    await open();
    await tap('hub-play-online');
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), ' CrawlerRobo@gmail.com ');
    await tap('send-code');
    expect(await screen.findByTestId('sign-in-error')).toBeTruthy();
    expect(sendCode).not.toHaveBeenCalled();
  });

  it('signs in with a code to the family’s profile, and keeps it on the phone after signing out', async () => {
    mockServer.identity = null;
    mockServer.joined = true;
    const sendCode = jest.spyOn(mockServer, 'sendCode');
    Object.assign(mockServer.people[0], {
      name: 'Cloud name',
      avatar: '🐢',
      level: 'intermediate',
      rating_since: '2026-10-01T00:00:00.000+00:00',
      rating: 900,
      rated_games: 12,
    });
    await open();
    await tap('hub-play-online');
    expect(screen.queryByTestId('family-code')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'john.doe@example.com');
    await tap('send-code');
    // Kiban's redirect scheme, which the shared e-mail templates know its e-mails by.
    expect(sendCode).toHaveBeenCalledWith('john.doe@example.com', 'kiban');
    await fireEvent.changeText(screen.getByTestId('sign-in-code'), '000000');
    await tap('verify-code');
    expect(await screen.findByTestId('sign-in-error')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('sign-in-code'), '123456');
    await tap('verify-code');
    expect(await screen.findByTestId('online-open-anyone')).toBeTruthy();
    expect(screen.queryByTestId('hub-family-code')).toBeNull();
    await tap('online-back');
    await openProfile();
    expect(screen.getByTestId('hub-player-name').props.value).toBe('Cloud name');
    expect(JSON.parse(localStorage.getItem('go.profile') ?? '{}')).toMatchObject({
      avatar: '🐢',
      level: 'intermediate',
      rating: 900,
      games: 12,
    });
    await tap('sign-out');
    expect(screen.queryByTestId('sign-out')).toBeNull();
    expect(screen.getByTestId('hub-player-name').props.value).toBe('Cloud name');
  });
});

describe('a game opened from outside the app', () => {
  it('a link opens the online game from the main menu and plays the other player’s move once', async () => {
    await open();
    const peer = await startGame();
    await point('E5');
    await tap('options');
    await tap('new-game');
    await screen.findByTestId('hub-resume');
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    await follow(`kiban://go/${G1}`);
    expect(screen.queryByTestId('hub-resume')).toBeNull();
    expect(label('C3')).toBe('C3, empty');
    await waitFor(() => expect(label('C3')).toBe('C3, white stone'));
    expect(toPlay('black')).toBe(true);

    // Followed again, with the game already on screen, the link changes nothing.
    await follow(`kiban://go/${G1}`);
    expect(label('C3')).toBe('C3, white stone');
  });

  it('the app started by a link opens that game and plays the other player’s move once', async () => {
    const first = await open();
    const peer = await startGame();
    await point('E5');
    await first.unmount();
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    initialUrl = `kiban://go/${G1}`;
    await open();
    await waitFor(() => expect(screen.queryByTestId('hub-resume')).toBeNull());
    await waitFor(() => expect(label('C3')).toBe('C3, white stone'));
    expect(toPlay('black')).toBe(true);
  });

  it('asks before a link replaces the game on this phone, and leaves a game the player isn’t in to the Games screen', async () => {
    await open();
    await startGame();
    await tap('options');
    await tap('new-game');
    await tap('hub-play-human');
    await tap('hub-start');
    await point('D4');

    await follow(`kiban://go/${G1}`);
    expect(await screen.findByTestId('lobby-replace-confirm')).toBeTruthy();
    await tap('lobby-keep');
    expect(label('D4')).toBe('D4, black stone');

    await act(async () => void mockServer.create(PEER, 9, 'white'));
    await follow(`kiban://go/${G2}`);
    expect(await screen.findByTestId('games-go')).toBeTruthy();
    expect(mockServer.games.get(G2)?.status).toBe('open');
  });
});

describe('notifications', () => {
  const permission = (granted: boolean): Notifications.NotificationPermissionsStatus => ({
    status: granted ? Notifications.PermissionStatus.GRANTED : Notifications.PermissionStatus.DENIED,
    granted,
    canAskAgain: true,
    expires: 'never',
  });
  const allowed = permission(true);
  const denied = permission(false);
  const response = (id: string): Notifications.NotificationResponse => ({
    actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
    notification: {
      date: 0,
      request: {
        identifier: 'turn',
        trigger: { type: 'unknown' },
        content: { title: null, subtitle: null, body: null, categoryIdentifier: null, sound: null, data: { game: 'go', id } },
      },
    },
  });
  beforeEach(() => {
    jest.mocked(Notifications.getPermissionsAsync).mockImplementation(async () => denied);
    jest
      .mocked(Notifications.requestPermissionsAsync)
      .mockClear()
      .mockImplementation(async () => allowed);
    jest.mocked(Notifications.getLastNotificationResponseAsync).mockImplementation(async () => null);
  });
  const asked = () => jest.mocked(Notifications.requestPermissionsAsync).mock.calls.length;

  it('asks once, on a page of its own, when the welcome joins the family; Turn on asks Android and sends the address', async () => {
    localStorage.removeItem('go.profile');
    mockServer.identity = null;
    jest.mocked(Notifications.requestPermissionsAsync).mockImplementation(async () => {
      jest.mocked(Notifications.getPermissionsAsync).mockImplementation(async () => allowed);
      return allowed;
    });
    const first = await open();
    await tap('welcome-new');
    await fireEvent.changeText(screen.getByTestId('welcome-name'), 'John Doe');
    await tap('welcome-next');
    await signIn();
    expect(screen.queryByTestId('push-page')).toBeNull();
    await fireEvent.changeText(await screen.findByTestId('welcome-family-code'), 'family');
    await tap('welcome-done');
    expect(await screen.findByTestId('push-page')).toBeTruthy();
    expect(screen.getByText('Get a notification when it’s your turn or someone asks you to play, even with the app closed.')).toBeTruthy();
    expect(asked()).toBe(0);
    await tap('push-page-on');
    expect(asked()).toBe(1);
    expect(screen.queryByTestId('push-page')).toBeNull();
    await waitFor(() => expect(mockServer.devices.size).toBe(1));
    await layOut();
    await first.unmount();
    await open();
    await screen.findByTestId('hub-play-bot');
    expect(screen.queryByTestId('push-page')).toBeNull();
  });

  it('asks when the player joins the family later, and Not now leaves Android unasked and Play online’s note in place', async () => {
    const first = await open();
    expect(screen.queryByTestId('push-page')).toBeNull();
    await join();
    await tap('push-page-later');
    expect(screen.queryByTestId('push-page')).toBeNull();
    expect(asked()).toBe(0);
    expect(screen.getByTestId('push-note')).toBeTruthy();
    await first.unmount();
    await open();
    await tap('hub-play-online');
    await screen.findByTestId('online-open-anyone');
    expect(screen.queryByTestId('push-page')).toBeNull();
  });

  it('asks a player already in the family once, but not one who turned down Play online’s note, nor one whose notifications are on', async () => {
    mockServer.joined = true;
    const first = await open();
    expect(await screen.findByTestId('push-page')).toBeTruthy();
    await first.unmount();

    localStorage.removeItem('app.pushAsked');
    localStorage.setItem('go.pushNote', 'off');
    const second = await open();
    await waitFor(() => expect(mockServer.devices.size).toBe(0));
    await tap('hub-play-online');
    await screen.findByTestId('online-open-anyone');
    expect(screen.queryByTestId('push-page')).toBeNull();
    await second.unmount();

    localStorage.removeItem('go.pushNote');
    jest.mocked(Notifications.getPermissionsAsync).mockImplementation(async () => allowed);
    await open();
    await waitFor(() => expect(mockServer.devices.size).toBe(1));
    expect(screen.queryByTestId('push-page')).toBeNull();
  });

  it('asks when the player starts a game, not before, and then sends the phone’s push address', async () => {
    await open();
    await join();
    expect(asked()).toBe(0);
    jest.mocked(Notifications.requestPermissionsAsync).mockImplementation(async () => {
      jest.mocked(Notifications.getPermissionsAsync).mockImplementation(async () => allowed);
      return allowed;
    });
    await tap('online-open-anyone');
    await tap('ask-send');
    expect(asked()).toBe(1);
    await waitFor(() =>
      expect([...mockServer.devices.values()]).toEqual([{ token: 'push-address', platform: 'ios', package: '', language: 'en' }]),
    );
  });

  it('asks when the player joins someone’s game, and not when opening their own', async () => {
    await open();
    await act(async () => void mockServer.create(PEER, 9, 'white'));
    await join();
    await tap(`online-join-${G1}`);
    await waitFor(() => expect(mockServer.games.get(G1)?.status).toBe('playing'));
    expect(asked()).toBe(1);
    await layOut();
    await tap('options');
    await tap('new-game');
    await tap('hub-play-online');
    await tap(`online-row-${G1}`);
    expect(asked()).toBe(1);
  });

  it('sends the push address once per start, though fetching it reports it as new, as Android does', async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockImplementation(async () => allowed);
    // expo-notifications on Android tells every push-address listener about the address it just fetched.
    const listeners = jest.mocked(Notifications.addPushTokenListener).mock.calls;
    const before = listeners.length;
    const fetches = jest.mocked(Notifications.getDevicePushTokenAsync).mock.calls;
    const fetchedBefore = fetches.length;
    jest.mocked(Notifications.getDevicePushTokenAsync).mockImplementation(async () => {
      const token = { type: 'android' as const, data: 'push-address' };
      setTimeout(() => listeners.slice(before).forEach(([listener]) => listener(token)));
      return token;
    });
    const saves = jest.spyOn(mockServer, 'saveDevice');
    mockServer.joined = true;
    try {
      await open();
      await waitFor(() => expect(mockServer.devices.size).toBe(1));
      await act(() => new Promise((r) => setTimeout(r, 50)));
      expect(saves).toHaveBeenCalledTimes(1);
      expect(fetches.length - fetchedBefore).toBe(1);
    } finally {
      jest.mocked(Notifications.getDevicePushTokenAsync).mockImplementation(async () => ({ type: 'android', data: 'push-address' }));
    }
  });

  it('a new push address from Android is saved without fetching it again', async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockImplementation(async () => allowed);
    mockServer.joined = true;
    await open();
    await waitFor(() => expect(mockServer.devices.size).toBe(1));
    const fetches = jest.mocked(Notifications.getDevicePushTokenAsync).mock.calls.length;
    const [listener] = jest.mocked(Notifications.addPushTokenListener).mock.calls.at(-1)!;
    await act(async () => listener({ type: 'android', data: 'new-address' }));
    await waitFor(() => expect(mockServer.devices.has('new-address')).toBe(true));
    expect(jest.mocked(Notifications.getDevicePushTokenAsync).mock.calls.length).toBe(fetches);
  });

  it('sends the push address on every start once notifications are allowed, in the language chosen', async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockImplementation(async () => allowed);
    mockServer.joined = true;
    localStorage.setItem('go.language', 'fi');
    await open();
    await waitFor(() => expect(mockServer.devices.get('push-address')?.language).toBe('fi'));
    expect(asked()).toBe(0);
  });

  it('Play online says what notifications are for while they are off, and Turn on asks', async () => {
    await open();
    await join();
    expect(await screen.findByTestId('push-note')).toBeTruthy();
    jest.mocked(Notifications.requestPermissionsAsync).mockImplementation(async () => {
      jest.mocked(Notifications.getPermissionsAsync).mockImplementation(async () => allowed);
      return allowed;
    });
    await tap('push-on');
    expect(asked()).toBe(1);
    await waitFor(() => expect(screen.queryByTestId('push-note')).toBeNull());
    await waitFor(() => expect(mockServer.devices.size).toBe(1));
  });

  it('once Android won’t ask again, Turn on opens the phone’s settings; Not now hides the note for good', async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockImplementation(async () => ({ ...denied, canAskAgain: false }));
    const first = await open();
    await join();
    expect(await screen.findByText(/Turn them on in the phone’s settings/)).toBeTruthy();
    await tap('push-on');
    expect(Linking.openSettings).toHaveBeenCalled();
    expect(asked()).toBe(0);
    await tap('push-later');
    expect(screen.queryByTestId('push-note')).toBeNull();
    await first.unmount();
    await open();
    await tap('hub-play-online');
    await screen.findByTestId('online-open-anyone');
    expect(screen.queryByTestId('push-note')).toBeNull();
  });

  it('a player who refuses the question still plays, and the game counts as waiting in the menu', async () => {
    jest.mocked(Notifications.requestPermissionsAsync).mockImplementation(async () => denied);
    await open();
    await act(async () => void mockServer.create(PEER, 9, 'white'));
    await join();
    await tap(`online-join-${G1}`);
    await waitFor(() => expect(mockServer.games.get(G1)?.status).toBe('playing'));
    expect(asked()).toBe(1);
    expect(mockServer.devices.size).toBe(0);
    await layOut();
    await waitFor(() => expect(toPlay('black')).toBe(true));
    await tap('options');
    await tap('new-game');
    await waitFor(() => expect(text('hub-play-online-badge')).toBe('1'));
  });

  it('signing out stops notifications to this phone, even after they were turned off in its settings', async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockImplementation(async () => allowed);
    mockServer.joined = true;
    await open();
    await waitFor(() => expect(mockServer.devices.size).toBe(1));
    jest.mocked(Notifications.getPermissionsAsync).mockImplementation(async () => denied);
    await openProfile();
    await tap('sign-out');
    await waitFor(() => expect(screen.queryByTestId('sign-out')).toBeNull());
    expect(mockServer.devices.size).toBe(0);
  });

  it('a tap on a notification opens its game; one that started the app opens it at start', async () => {
    const first = await open();
    const peer = await startGame();
    await point('E5');
    await tap('options');
    await tap('new-game');
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'C3') });
    const [listener] = jest.mocked(Notifications.addNotificationResponseReceivedListener).mock.calls.at(-1)!;
    await act(async () => listener(response(G1)));
    await waitFor(() => expect(label('C3')).toBe('C3, white stone'));
    expect(screen.queryByTestId('hub-resume')).toBeNull();
    await point('D4');

    await first.unmount();
    await peerDoes(peer, { kind: 'play', color: 'white', point: pointFromName(9, 'G7') });
    jest.mocked(Notifications.getLastNotificationResponseAsync).mockImplementation(async () => response(G1));
    await open();
    await waitFor(() => expect(label('G7')).toBe('G7, white stone'));
    expect(screen.queryByTestId('hub-resume')).toBeNull();
    expect(Notifications.clearLastNotificationResponseAsync).toHaveBeenCalled();
  });
});
