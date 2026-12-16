import { fireEvent, render, screen } from '@testing-library/react-native';
import type { FamilyGame } from '../../results/family';
import type { GameStat, StatsLoad } from '../../results/stats';
import { setLanguage } from '../../ui/i18n';
import { StatsPage } from '../StatsPage';

const stat = (over: Partial<GameStat>): GameStat => ({
  game: 'mill',
  id: 'x',
  mode: 'online',
  outcome: 'won',
  winner: 'white',
  opponent: 'aino',
  startedAt: null,
  endedAt: '2026-11-20T10:00:00.000Z',
  playMs: null,
  moves: 30,
  reason: 'blocked',
  ...over,
});

const page = (load: StatsLoad) => (
  <StatsPage
    games={[{ id: 'mill', name: 'Mill', load: async () => load }]}
    initial={null}
    nameOf={(id) => (id === 'aino' ? 'Aino' : undefined)}
    onBack={() => {}}
  />
);

beforeEach(() => {
  localStorage.clear();
  setLanguage('en');
});

describe('StatsPage', () => {
  it('says there is nothing yet for a game without finished games', async () => {
    await render(page({ games: [] }));
    expect(await screen.findByTestId('stats-empty')).toHaveTextContent(/No finished games yet/);
    expect(screen.queryByTestId('stats-game-all')).toBeNull();
  });

  it('counts online games by family member and lists face to face games for no one', async () => {
    await render(
      page({
        games: [
          stat({ id: 'o1', moves: 41, playMs: 1_800_000 }),
          stat({ id: 'o2', outcome: 'lost' }),
          stat({ id: 'o3', opponent: 'gone', outcome: 'drawn' }),
          stat({ id: 'f1', mode: 'face_to_face', outcome: null, opponent: null }),
        ],
        earlier: { won: 2 },
      }),
    );
    expect(await screen.findByTestId('stats-opponent-aino')).toHaveTextContent('Aino' + 'You 1 · Aino 1');
    expect(screen.getByTestId('stats-opponent-gone')).toHaveTextContent(/A former member.*Drawn 1/);
    expect(screen.getByTestId('stats-face-to-face')).toHaveTextContent('1 face to face');
    expect(screen.getByTestId('stats-bot')).toHaveTextContent('Won 2 · Lost 0 · Drawn 0 · Left 0');
    expect(screen.getByTestId('stats-game-row-o1')).toHaveTextContent(/Online with Aino41 moves · 30 min · /);
    expect(screen.getByTestId('stats-game-row-f1')).toHaveTextContent(/^Face to face30 moves/);
  });

  it('totals the games against the player’s own bot apart, and says how well it knows them when asked', async () => {
    localStorage.setItem('mill.ownBot', 'on');
    const ownFit = jest.fn(async () => ({ tested: 40, own: 0.31, start: 0.18 }));
    const games = [
      stat({ id: 'b1', mode: 'bot', opponent: null, outcome: 'won' }),
      stat({ id: 'b2', mode: 'bot', opponent: null, outcome: 'lost', ownBot: true }),
      stat({ id: 'b3', mode: 'bot', opponent: null, outcome: 'lost', ownBot: true }),
    ];
    await render(
      <StatsPage
        games={[{ id: 'mill', name: 'Mill', load: async () => ({ games }), ownFit }]}
        initial="mill"
        nameOf={() => undefined}
        onBack={() => {}}
      />,
    );
    expect(await screen.findByTestId('stats-own-bot')).toHaveTextContent('Won 0 · Lost 2 · Drawn 0 · Left 0');
    expect(screen.getByTestId('stats-bot')).toHaveTextContent('Won 1 · Lost 2 · Drawn 0 · Left 0');
    expect(ownFit).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('own-fit-check'));
    expect(await screen.findByTestId('own-fit-result')).toHaveTextContent('It would pick your move 31% of the time.');
    expect(screen.getByTestId('own-fit')).toHaveTextContent(
      /Tried on your latest 40 moves\. Before learning from you it would pick it 18% of the time\./,
    );
  });

  it('shows no own-bot figures for a game whose own bot is off, and says when there is too little to tell', async () => {
    const games = [stat({ id: 'b1', mode: 'bot', opponent: null })];
    const view = (ownFit: () => Promise<null>) => (
      <StatsPage
        games={[{ id: 'mill', name: 'Mill', load: async () => ({ games }), ownFit }]}
        initial="mill"
        nameOf={() => undefined}
        onBack={() => {}}
      />
    );
    localStorage.removeItem('mill.ownBot');
    const first = await render(view(async () => null));
    await screen.findByTestId('stats-bot');
    expect(screen.queryByTestId('own-fit')).toBeNull();
    expect(screen.queryByTestId('stats-own-bot')).toBeNull();
    await first.unmount();
    localStorage.setItem('mill.ownBot', 'on');
    await render(view(async () => null));
    await fireEvent.press(await screen.findByTestId('own-fit-check'));
    expect(await screen.findByTestId('own-fit-none')).toBeTruthy();
  });

  it('opens a finished game from its row', async () => {
    const onOpen = jest.fn();
    const games = [stat({ id: 'o1' }), stat({ id: 'b1', mode: 'bot', opponent: null })];
    await render(
      <StatsPage
        games={[{ id: 'mill', name: 'Mill', load: async () => ({ games }) }]}
        initial="mill"
        nameOf={() => undefined}
        onBack={() => {}}
        onOpen={onOpen}
      />,
    );
    await fireEvent.press(await screen.findByTestId('stats-game-row-b1'));
    expect(onOpen).toHaveBeenCalledWith(games[1]);
    expect(screen.getByTestId('stats-game-row-o1').props.accessibilityRole).toBe('button');
  });

  it('says when the online games could not be read', async () => {
    await render(page({ games: [stat({ mode: 'bot', opponent: null })], onlineMissing: true }));
    expect(await screen.findByText(/Online games could not be loaded just now/)).toBeTruthy();
  });
});

describe('the Family tab', () => {
  let n = 0;
  const fg = (a: string, b: string, winner: string | null, game = 'mill'): FamilyGame => ({
    game,
    id: `f${n++}`,
    players: [a, b],
    winner,
    drawn: winner === null,
    endedAt: new Date().toISOString(),
    moves: 20,
  });
  const people = [
    { id: 'me', name: 'Mia', avatar: '🐱', lastSeenAt: new Date().toISOString(), joinedAt: '2026-10-05T10:00:00.000Z' },
    {
      id: 'aino',
      name: 'Aino',
      avatar: '🦊',
      lastSeenAt: new Date(Date.now() - 5 * 86_400_000).toISOString(),
      joinedAt: '2026-03-01T10:00:00.000Z',
    },
    { id: 'lumi', name: 'Lumi', avatar: '🐰', lastSeenAt: null },
  ];
  const games = [
    ...Array.from({ length: 3 }, () => fg('aino', 'me', 'aino')),
    ...Array.from({ length: 2 }, () => fg('aino', 'me', 'me')),
    fg('lumi', 'me', 'lumi'),
  ];
  const familyPage = (initial: string | null) => (
    <StatsPage
      games={[
        { id: 'mill', name: 'Mill', load: async () => ({ games: [] }), family: async () => ({ games }) },
        {
          id: 'go',
          name: 'Go',
          load: async () => ({ games: [] }),
          family: async () => ({ games: [fg('me', 'aino', 'me', 'go')], ratings: [{ member: 'aino', rating: 1400, rank: '4k' }] }),
        },
      ]}
      initial={initial}
      nameOf={() => undefined}
      onBack={() => {}}
      family={{ me: 'me', people }}
    />
  );

  it('shows a game’s top players by wins, and who is not ranked yet', async () => {
    await render(familyPage('mill'));
    await fireEvent.press(screen.getByTestId('stats-tab-family'));
    expect(await screen.findByTestId('family-top-aino')).toHaveTextContent('1🦊 AinoWon 3 of 5 · 60%');
    expect(screen.getByTestId('family-top-me')).toHaveTextContent('2🐱 YouWon 2 of 6 · 33%');
    expect(screen.getByTestId('family-unranked')).toHaveTextContent('Not ranked yet, under 5 games: 🐰 Lumi');
    expect(screen.getByTestId('family-busiest')).toHaveTextContent(/🐱 You · 6/);
    expect(screen.getByTestId('family-grid-aino-me')).toHaveTextContent('3–2');
    expect(screen.getByTestId('family-grid-aino-lumi')).toHaveTextContent('–');
    expect(screen.getByTestId('family-grid-me-lumi')).toHaveTextContent('0–1');
  });

  it('orders Go by rating', async () => {
    await render(familyPage('go'));
    await fireEvent.press(screen.getByTestId('stats-tab-family'));
    expect(await screen.findByTestId('family-top-aino')).toHaveTextContent('1🦊 Aino4k');
  });

  it('lists every member with when they were last online, in days', async () => {
    await render(familyPage(null));
    await fireEvent.press(screen.getByTestId('stats-tab-family'));
    expect(await screen.findByTestId('family-seen-me')).toHaveTextContent('Online today');
    expect(screen.getByTestId('family-seen-aino')).toHaveTextContent('Online 5 days ago');
    expect(screen.getByTestId('family-seen-lumi')).toHaveTextContent('Not online yet');
    expect(screen.getByTestId('family-player-aino')).toHaveTextContent(/Online games6.*Plays mostMill.*Go4k/);
    expect(screen.getByTestId('family-player-me')).toHaveTextContent(/Mia \(you\)/);
  });

  it('names members the phone hasn’t loaded, and lists them with the family', async () => {
    const lookup = jest.fn(async () => [{ id: 'aino', name: 'Aino', avatar: '🦊', lastSeenAt: null }]);
    await render(
      <StatsPage
        games={[{ id: 'mill', name: 'Mill', load: async () => ({ games: [] }), family: async () => ({ games }) }]}
        initial="mill"
        nameOf={() => undefined}
        onBack={() => {}}
        family={{ me: 'me', people: people.filter((x) => x.id !== 'aino'), lookup }}
      />,
    );
    await fireEvent.press(screen.getByTestId('stats-tab-family'));
    expect(await screen.findByTestId('family-top-aino')).toHaveTextContent(/🦊 Aino/);
    expect(lookup).toHaveBeenCalledWith(['aino']);
  });

  it('names a few of those not ranked yet, then how many more', async () => {
    const many = ['b', 'c', 'd', 'e', 'f', 'g'].map((x) => fg(x, 'me', 'me'));
    await render(
      <StatsPage
        games={[{ id: 'mill', name: 'Mill', load: async () => ({ games: [] }), family: async () => ({ games: many }) }]}
        initial="mill"
        nameOf={() => undefined}
        onBack={() => {}}
        family={{ me: 'me', people }}
      />,
    );
    await fireEvent.press(screen.getByTestId('stats-tab-family'));
    expect(await screen.findByTestId('family-unranked')).toHaveTextContent(
      /A former member, A former member, A former member, A former member and 2 more$/,
    );
  });

  it('has no Family tab outside a family', async () => {
    await render(page({ games: [] }));
    expect(screen.queryByTestId('stats-tab-family')).toBeNull();
  });
});
