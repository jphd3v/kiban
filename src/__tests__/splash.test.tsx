import { act, fireEvent, render, screen } from '@testing-library/react-native';
import App from '../../App';
import { Cover } from '../ui/Cover';
import { setLanguage } from '../ui/i18n';

/** A build of one game: it opens on the Games screen with its splash, like any other. */
jest.mock('../games/registry', () => {
  const { Text, View } = jest.requireActual('react-native');
  function Screen(p: { covered?: boolean; launch: { to: string } | null }) {
    return (
      <View testID="alpha-screen">
        <Text testID="alpha-launch">{p.launch ? p.launch.to : 'none'}</Text>
      </View>
    );
  }
  const games = [{ id: 'alpha', name: 'Alpha', Screen, summary: () => ({ inProgress: false }) }];
  return {
    GAMES: games,
    ONLINE_GAMES: [],
    byName: (g: unknown[]) => g,
    gameEntry: (id: string) => games.find((g) => g.id === id),
    destinationOf: (o: { game: string; id?: string }) =>
      o.game === 'alpha' ? (o.id ? { to: 'match', ...o } : { to: 'game', game: o.game }) : null,
  };
});

let outside: (g: { game: string; id?: string }) => void = () => {};
jest.mock('../screens/outside', () => ({
  useOutsideGame: (on: typeof outside) => {
    outside = on;
  },
}));

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  localStorage.setItem('go.profile', JSON.stringify({ name: 'Jane Doe', level: 'beginner', rating: 150, games: 0 }));
  setLanguage('en');
});
afterEach(() => jest.useRealTimers());

describe('the splash', () => {
  it('covers the Games screen of a build of one game, then leaves it after a moment', async () => {
    await render(<App />);
    expect(screen.getByTestId('games-splash')).toBeTruthy();
    expect(screen.getByTestId('games-alpha')).toBeTruthy();
    await act(async () => jest.advanceTimersByTime(4000));
    expect(screen.queryByTestId('games-splash')).toBeNull();
  });

  it('closes at a tap', async () => {
    await render(<App />);
    await fireEvent.press(screen.getByTestId('games-splash'));
    expect(screen.queryByTestId('games-splash')).toBeNull();
  });

  it('gives way to a notification or link that names an online game', async () => {
    await render(<App />);
    await act(async () => outside({ game: 'alpha', id: '00000000-0000-4000-9000-000000000001' }));
    expect(screen.queryByTestId('games-splash')).toBeNull();
    expect(screen.getByTestId('alpha-launch')).toHaveTextContent('match');
  });

  it('is not shown on the first start, which opens with the welcome, nor after it', async () => {
    localStorage.removeItem('go.profile');
    await render(<App />);
    expect(screen.queryByTestId('games-splash')).toBeNull();
    await fireEvent.changeText(await screen.findByTestId('welcome-name'), 'Jane Doe');
    await fireEvent.press(screen.getByTestId('welcome-done'));
    expect(screen.queryByTestId('games-splash')).toBeNull();
  });
});

describe('the cover', () => {
  it('names the app and closes at its Close button or a tap anywhere', async () => {
    const onClose = jest.fn();
    await render(<Cover testID="cover" onClose={onClose} />);
    expect(screen.getByText('Kiban')).toBeTruthy();
    expect(screen.getByText('棋盤')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('cover-close'));
    await fireEvent.press(screen.getByTestId('cover'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
