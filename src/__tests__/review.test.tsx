/**
 * Undo, the players' cards, and a finished game from Stats, in every game of two seats: what the
 * shared screen does alike in each, with moves the game's own bot chose.
 */
import { render, screen } from '@testing-library/react-native';
import type { GameId } from '../games/types';
import { loadFinished } from '../results/finished';
import { freshPhone, GAMES, onPhone, props, tap } from './seatedGames';

freshPhone();

describe.each(GAMES)('$id: Undo, cards and review', (f) => {
  const { id, game } = f;
  const { first, second, Local, status, card, saved, played, keep, resume } = onPhone(f);

  it('takes back the player’s move and the bot’s answer with Undo, and the kept game says so', async () => {
    const state = played(6);
    keep(state, 'bot');
    await resume();
    await tap(`${id}-undo`);
    expect(saved().moves).toEqual(JSON.parse(JSON.stringify(state.moves.slice(0, 4))));
    expect(saved().tookBack).toBe(true);
    await tap(`${id}-options`);
    await tap('resign');
    await tap('resign-yes');
    expect(loadFinished(id)[0]).toMatchObject({ tookBack: true });
    expect(screen.queryByTestId(`${id}-undo`)).toBeNull();
  });

  it('takes back the last move face to face', async () => {
    const state = played(6);
    keep(state, 'human');
    await resume();
    await tap(`${id}-undo`);
    expect(saved().moves).toEqual(JSON.parse(JSON.stringify(state.moves.slice(0, 5))));
  });

  it('opens the player’s card and the bot’s from their pictures against the bot, and none face to face', async () => {
    const onProfile = jest.fn();
    const state = played(2);
    keep(state, 'bot');
    const view = await resume({ onProfile });
    await tap(`${id}-player-${first}`);
    expect(await screen.findByTestId('player-sheet-Against the bot')).toHaveTextContent('Won 0 · Lost 0 · Drawn 0 · Left 0');
    expect(screen.getByTestId('player-sheet-Online')).toBeTruthy();
    await tap('player-sheet-profile');
    expect(onProfile).toHaveBeenCalled();
    await tap(`${id}-player-${second}`);
    expect(screen.getByTestId('player-sheet-name')).toHaveTextContent('Bot');
    expect(screen.queryByTestId('player-sheet-Online')).toBeNull();
    await view.unmount();
    keep(state, 'human');
    await resume();
    expect(screen.getByTestId(`${id}-player-${first}`).props.accessibilityRole).toBeUndefined();
  });

  it('opens a finished game from Stats at its end, steps through it read-only, and Done goes back to Stats', async () => {
    const state = played(6);
    keep(played(0), 'human');
    globalThis.localStorage.setItem(
      `${id}.finished`,
      JSON.stringify([
        {
          format: 1,
          id: 'kept-1',
          game: id,
          rules: 1,
          mode: 'bot',
          startedAt: null,
          endedAt: '2026-11-20T10:00:00.000Z',
          utcOffset: 0,
          app: { build: 'kiban', variant: 'local', version: '1.0.0', versionCode: 1 },
          install: 'i',
          seats: { [first]: { kind: 'you', name: 'Ann' } },
          you: first,
          moves: state.moves,
          final: '',
          result: null,
        },
      ]),
    );
    const onStats = jest.fn();
    await render(<Local {...props({ launch: { to: 'review', game: id as GameId, id: 'kept-1' }, onStats })} />);
    expect(status()).toBe('Game over');
    expect(screen.queryByTestId(`${id}-options`)).toBeNull();
    expect(screen.queryByTestId(`${id}-new-game`)).toBeNull();
    await tap(`${id}-back`);
    expect(status()).toBe('Looking back: move 5 of 6');
    expect(screen.getByTestId(`${id}-looking-back`)).toBeTruthy();
    await tap(`${id}-start`);
    expect(status()).toBe('Looking back: move 0 of 6');
    await tap(`${id}-forward`);
    expect(status()).toBe('Looking back: move 1 of 6');
    await tap(`${id}-end`);
    expect(status()).toBe('Game over');
    await tap(`${id}-review-done`);
    expect(onStats).toHaveBeenCalled();
    expect(screen.queryByTestId(`${id}-looking-back`)).toBeNull();
    // The game on the phone is as it was, behind the review.
    expect(card(first)).toMatch(new RegExp(`^${game.words.player(first)}, to play`));
  });
});
