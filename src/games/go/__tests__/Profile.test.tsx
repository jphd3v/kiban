import { fireEvent, render, screen } from '@testing-library/react-native';
import { rankName } from '../../../go/rating';
import { readable } from '../../../go/__tests__/records';
import { readFinished } from '../../../go/finished';
import { setLanguage } from '../../../ui/i18n';
import type { GameProfileProps } from '../../types';
import { GoStatsHeader, GoStatsList } from '../Profile';

const identity: GameProfileProps['identity'] = {
  identity: { name: 'Mia' },
  family: null,
  familyState: null,
  onlineGames: null,
  me: null,
  joinProblem: null,
  welcome: async () => null,
  joinFromProfile: async () => null,
  rename: async () => null,
  changeAvatar: async () => null,
};

beforeEach(() => {
  localStorage.clear();
  setLanguage('en');
  localStorage.setItem('go.profile', JSON.stringify({ name: 'Mia', level: 'beginner', rating: 150, games: 0 }));
  const source = readable().find(([name]) => name === 'v1/bot-9-scored.json')?.[1];
  const game = readFinished(source);
  if (!game || 'newer' in game) throw new Error('Expected a readable finished game');
  localStorage.setItem(
    'go.finishedGames',
    JSON.stringify([{ game: { ...game, id: '00000000-0000-4000-8000-000000000001' }, uploaded: false }]),
  );
});

it('gives Stats the level and the finished games, which open at a tap', async () => {
  const onOpen = jest.fn();
  await render(
    <>
      <GoStatsHeader />
      <GoStatsList account={null} connection={null} canJoin={false} identity={identity} onOpen={onOpen} />
    </>,
  );
  expect(screen.getByTestId('hub-level-value')).toHaveTextContent(`Beginner · ${rankName(150)}`);
  const history = screen.getByTestId('history-00000000-0000-4000-8000-000000000001');
  expect(history).toHaveTextContent(/Replay/);
  expect(history).toHaveTextContent(/Bot/);
  expect(history).toHaveTextContent(/9×9/);
  await fireEvent.press(history);
  expect(onOpen).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001');
});
