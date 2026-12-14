import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GamesScreen } from '../GamesScreen';

it('offers one thing per game, with what waits for the player, and opens the one tapped', async () => {
  const onOpen = jest.fn();
  const onProfile = jest.fn();
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <GamesScreen
        games={[
          { id: 'go', name: 'Go', inProgress: true },
          { id: 'chess', name: 'Chess' },
          { id: 'xiangqi', name: 'Xiangqi', inProgress: true, yourMove: 2, invitations: 1 },
          { id: 'shogi', name: 'Shogi', invitations: 1 },
          { id: 'hex', name: 'Hex', inProgress: true, invitations: 1 },
        ]}
        onOpen={onOpen}
        profile={{ name: 'Jane Doe', avatar: null }}
        onProfile={onProfile}
        onStats={() => {}}
        onFeedback={() => {}}
        onSettings={() => {}}
      />
    </SafeAreaProvider>,
  );
  expect(screen.getByText('Games')).toBeTruthy();
  expect(screen.getByTestId('games-go').props.accessibilityLabel).toBe('Go, Continue');
  expect(screen.getByTestId('games-chess').props.accessibilityLabel).toBe('Chess');
  expect(screen.getByTestId('games-xiangqi').props.accessibilityLabel).toBe('Xiangqi, Continue, 2 games wait for your move');
  expect(screen.getByTestId('games-shogi').props.accessibilityLabel).toBe('Shogi, Accept an invitation, 1 invitation to play');
  expect(screen.getByTestId('games-hex').props.accessibilityLabel).toBe('Hex, Continue');
  await fireEvent.press(screen.getByTestId('games-chess'));
  expect(onOpen).toHaveBeenCalledWith('chess', null);
  await fireEvent.press(screen.getByTestId('games-go'));
  expect(onOpen).toHaveBeenLastCalledWith('go', { to: 'resume' });
  // A game in progress and an invitation: two things wait, so Continue opens the menu.
  await fireEvent.press(screen.getByTestId('games-hex'));
  expect(onOpen).toHaveBeenLastCalledWith('hex', null);
});

it('shows the player at the top and puts Stats between Feedback and Settings above the version', async () => {
  const onProfile = jest.fn();
  const onFeedback = jest.fn();
  const onSettings = jest.fn();
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <GamesScreen
        games={[{ id: 'go', name: 'Go' }]}
        onOpen={() => {}}
        profile={{ name: 'Jane Doe', avatar: '🦉' }}
        onProfile={onProfile}
        onStats={() => {}}
        onFeedback={onFeedback}
        onSettings={onSettings}
      />
    </SafeAreaProvider>,
  );
  expect(screen.getByTestId('games-profile').props.accessibilityLabel).toBe('Profile');
  expect(screen.getByText('Jane Doe')).toBeTruthy();
  expect(screen.getByText('🦉')).toBeTruthy();
  expect(screen.getAllByTestId(/^games-(feedback|stats|settings)$/).map((link) => link.props.accessibilityLabel)).toEqual([
    'Feedback',
    'Stats',
    'Settings',
  ]);
  await fireEvent.press(screen.getByTestId('games-profile'));
  await fireEvent.press(screen.getByTestId('games-feedback'));
  await fireEvent.press(screen.getByTestId('games-settings'));
  expect([onProfile, onFeedback, onSettings].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  expect(screen.getByTestId('games-about').props.children).toMatch(/AGPLv3/);
});
