import { navigate, startNav, topPage, type Nav, type NavIntent } from '../navigation';

type L = { to: string; game: string; id?: string };
const run = (from: Nav<L>, ...intents: NavIntent<L>[]) => intents.reduce(navigate<L>, from);
const games = startNav<L>(null, false);

describe('navigate', () => {
  it('opens a game in place of every page over it, and ends the splash', () => {
    const nav = run(
      games,
      { type: 'profile' },
      { type: 'stats', game: null },
      { type: 'online', game: null },
      {
        type: 'open',
        game: 'chess',
        launch: { to: 'review', game: 'chess', id: 'r1' },
      },
    );
    expect(nav).toEqual({ ...startNav<L>('chess', true), launch: { to: 'review', game: 'chess', id: 'r1' } });
  });

  it('keeps the splash for a shortcut, not for an online game a notification names', () => {
    expect(run(games, { type: 'outside', launch: { to: 'game', game: 'mill' } }).splashOver).toBe(false);
    expect(run(games, { type: 'outside', launch: { to: 'match', game: 'mill', id: 'm1' } }).splashOver).toBe(true);
  });

  it('forgets the destination once the game has started there', () => {
    const nav = run(games, { type: 'open', game: 'go', launch: { to: 'match', game: 'go', id: 'g1' } }, { type: 'launched' });
    expect(nav.launch).toBeNull();
    expect(nav.game).toBe('go');
  });

  it('leads back to the Games screen, closing the profile', () => {
    const nav = run(startNav<L>('reversi', true), { type: 'profile' }, { type: 'games' });
    expect(nav.game).toBeNull();
    expect(nav.profile).toBe(false);
  });

  it('closes the page on top first with back: Online, then Stats, then the profile', () => {
    let nav = run(startNav<L>('gomoku', true), { type: 'profile' }, { type: 'stats', game: 'gomoku' }, { type: 'online', game: null });
    const closed: string[] = [];
    for (let top = topPage(nav); top; top = topPage(nav)) {
      closed.push(top);
      nav = navigate(nav, { type: 'close', page: top });
    }
    expect(closed).toEqual(['online', 'stats', 'profile']);
    expect(nav.game).toBe('gomoku');
  });

  it('goes from Stats’ people to the Online page in its place', () => {
    const nav = run(games, { type: 'stats', game: null }, { type: 'people' });
    expect(nav.stats).toBeNull();
    expect(nav.online).toEqual({ game: null });
  });

  it('opens the profile in place of the Games screen’s sheet', () => {
    const nav = run(games, { type: 'sheet', sheet: 'feedback' }, { type: 'profile' });
    expect(nav.sheet).toBeNull();
    expect(nav.profile).toBe(true);
  });
});
