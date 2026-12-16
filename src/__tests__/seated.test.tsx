/**
 * What the shared screen of the games of two seats does in every one of them: the ways to play, the
 * bot, the game kept on the phone, the menu, reports, and online games through a fake server. Moves
 * come from each game's own bot, so nothing here knows a game's board; each game's own tests cover
 * its board and how a move is entered. Undo, the players' cards and a finished game from Stats are in
 * `review.test.tsx`.
 */
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import type { GameId } from '../games/types';
import { reporter } from '../report/install';
import { loadFinished } from '../results/finished';
import { useIdentity } from '../screens/useIdentity';
import * as sound from '../ui/sound';
import { ME, PEER } from './fakeSeated';
import { freshPhone, GAMES, onPhone, props, settle, tap, type AnyFake, type Shell } from './seatedGames';

freshPhone();

describe.each(GAMES)('$id on the shared screen', (f) => {
  const { id, Screen, game, parts, bot } = f;
  const { first, second, rules, Local, status, card, saved, played, keep, resume, Stats } = onPhone(f);

  describe('on this phone', () => {
    it('opens on its board, behind the ways to play, with no game to continue', async () => {
      await render(<Local {...props()} />);
      expect(screen.getByTestId(`${id}-play-bot`)).toBeTruthy();
      expect(screen.getByTestId(`${id}-play-human`)).toBeTruthy();
      expect(screen.queryByTestId(`${id}-resume`)).toBeNull();
      expect(parts.summary()).toEqual({ inProgress: false });
    });

    it('leads back to the Games screen by the arrow above the board or Android’s back, which first closes New game', async () => {
      const onGames = jest.fn();
      const back = jest.spyOn(BackHandler, 'addEventListener');
      const pressBack = () => act(() => void (back.mock.calls.at(-1)![1] as () => void)());
      await render(<Local {...props({ onGames })} />);
      expect(screen.queryByTestId(`${id}-about`)).toBeNull();
      await tap(`${id}-games`);
      expect(onGames).toHaveBeenCalledTimes(1);
      await tap(`${id}-play-human`);
      await tap(`${id}-options`);
      await tap('new-game');
      await pressBack();
      expect(screen.queryByTestId(`${id}-play-bot`)).toBeNull();
      expect(onGames).toHaveBeenCalledTimes(1);
      await pressBack();
      expect(onGames).toHaveBeenCalledTimes(2);
      back.mockRestore();
    });

    it('lets the player take the second colour: the bot moves first, after a moment', async () => {
      jest.useFakeTimers();
      try {
        await render(<Local {...props()} />);
        await tap(`${id}-play-bot`);
        await tap(`${id}-you-${second}`);
        await tap(`${id}-start`);
        expect(card(first)).toMatch(/^Bot, to play/);
        expect(screen.getByTestId(`${id}-undo`).props.accessibilityState).toMatchObject({ disabled: true });
        await act(async () => jest.runAllTimers());
        expect(card(second)).toMatch(/^Player, to play/);
        expect(saved().moves).toHaveLength(1);
      } finally {
        jest.useRealTimers();
      }
    });

    it('keeps the game on the phone, opens straight into it for a resume launch, and the summary says so', async () => {
      keep(played(3), 'human');
      expect(parts.summary()).toEqual({ inProgress: true, opponent: 'human' });
      const onLaunched = jest.fn();
      await resume({ onLaunched });
      expect(onLaunched).toHaveBeenCalled();
      expect(screen.queryByTestId(`${id}-play-bot`)).toBeNull();
      expect(card(second)).toMatch(new RegExp(`^${game.words.player(second)}, to play`));
    });

    it('opens its ways to play for a launch, and reports the launch done', async () => {
      const onLaunched = jest.fn();
      await render(<Local {...props({ launch: { to: 'game', game: id as GameId }, onLaunched })} />);
      expect(onLaunched).toHaveBeenCalled();
      expect(screen.getByTestId(`${id}-play-bot`)).toBeTruthy();
    });

    it('keeps a game face to face once resigned, crediting neither side, with nothing left in progress', async () => {
      await render(<Local {...props()} />);
      await tap(`${id}-play-human`);
      await tap(`${id}-options`);
      await tap('resign');
      await tap('resign-yes');
      expect(status()).toBe(`${game.words.player(first)} resigned`);
      expect(parts.summary()).toEqual({ inProgress: false });
      expect(loadFinished(id)).toEqual([
        expect.objectContaining({ mode: 'face_to_face', you: null, result: expect.objectContaining({ winner: second }) }),
      ]);
      await tap(`${id}-new-game`);
      expect(screen.getByTestId(`${id}-play-human`)).toBeTruthy();
      expect(screen.queryByTestId(`${id}-resume`)).toBeNull();
      await tap(`${id}-again`);
      expect(card(first)).toContain('to play');
      expect(loadFinished(id)).toHaveLength(1);
    });

    it('counts a game against the bot in Stats once it ends', async () => {
      await render(<Local {...props()} />);
      await tap(`${id}-play-bot`);
      await tap(`${id}-start`);
      await tap(`${id}-options`);
      await tap('resign');
      await tap('resign-yes');
      expect(status()).toBe('You resigned');
      await render(<Stats />);
      expect((await screen.findByTestId('stats-bot')).props.children).toBe('Won 0 · Lost 1 · Drawn 0 · Left 0');
    });

    if (game.levels) {
      const { count, start } = game.levels;
      const selected = (n: number) => screen.getByTestId(`${id}-level-${n}`).props.accessibilityState.selected;

      it('offers the levels of the bot, opening on the easiest, and keeps the one chosen with the game', async () => {
        await render(<Local {...props()} />);
        await tap(`${id}-play-bot`);
        expect(screen.queryByTestId(`${id}-level-${count + 1}`)).toBeNull();
        expect(selected(1)).toBe(true);
        expect(screen.getByText(`Level 1 of ${count}`)).toBeTruthy();
        const other = 2;
        await tap(`${id}-level-${other}`);
        expect(selected(other)).toBe(true);
        expect(selected(1)).toBe(false);
        expect(screen.getByText(`Level ${other} of ${count}`)).toBeTruthy();
        await tap(`${id}-start`);
        expect(saved().level).toBe(other);
        await tap(`${id}-options`);
        await tap('resign');
        await tap('resign-yes');
        const seats = Object.values(loadFinished(id)[0].seats);
        expect(seats).toContainEqual(expect.objectContaining({ kind: 'bot', level: String(other) }));
      });

      it('offers the level last played at again, and plays a game saved before there were levels at the start level', async () => {
        keep(played(2), 'bot');
        const old = saved();
        expect(old.level).toBeUndefined();
        await render(<Local {...props()} />);
        await tap(`${id}-options`);
        await tap('new-game');
        await tap(`${id}-play-bot`);
        expect(selected(start)).toBe(true);
        globalThis.localStorage.setItem(`${id}.game`, JSON.stringify({ ...old, level: 1 }));
        await render(<Local {...props()} />);
        await tap(`${id}-options`);
        await tap('new-game');
        await tap(`${id}-play-bot`);
        expect(selected(1)).toBe(true);
      });

      it('leaves the levels out for face to face games and records none', async () => {
        await render(<Local {...props()} />);
        await tap(`${id}-play-human`);
        expect(saved().level).toBeUndefined();
      });
    } else {
      it('offers no levels where the bot has none, and records none', async () => {
        await render(<Local {...props()} />);
        await tap(`${id}-play-bot`);
        expect(screen.queryByTestId(`${id}-level-1`)).toBeNull();
        await tap(`${id}-start`);
        expect(saved().level).toBeUndefined();
      });
    }

    it('shows the rules before a game, from under the ways to play', async () => {
      await render(<Local {...props()} />);
      await tap(`${id}-rules`);
      expect(screen.getByTestId(`${id}-help`)).toBeTruthy();
    });

    it('opens ☰ over the board during a game, and Keep playing goes back to it', async () => {
      keep(played(2), 'bot');
      await render(<Local {...props()} />);
      await tap(`${id}-options`);
      expect(screen.getByTestId('options-menu')).toBeTruthy();
      expect(screen.queryByTestId('options-sheet')).toBeNull();
      // Rules and Settings stand once, at the foot of the screen; Feedback lives on the Games screen.
      expect(screen.getByTestId(`${id}-rules`)).toBeTruthy();
      expect(screen.queryByTestId(`${id}-feedback`)).toBeNull();
      await tap('options-resume');
      expect(screen.queryByTestId('options-menu')).toBeNull();
      expect(card(first)).toMatch(/^Player, to play/);
    });

    it('lays the ways to play over the game for New game, and asks before one takes its place', async () => {
      const state = played(2);
      keep(state, 'bot');
      await render(<Local {...props()} />);
      await tap(`${id}-options`);
      await tap('new-game');
      expect(screen.getByTestId(`${id}-play-bot`)).toBeTruthy();
      await tap(`${id}-resume`);
      expect(screen.queryByTestId(`${id}-play-bot`)).toBeNull();
      await tap(`${id}-options`);
      await tap('new-game');
      await tap(`${id}-play-human`);
      expect(screen.getByText('Your current game will be lost.')).toBeTruthy();
      await tap(`${id}-discard`);
      expect(card(first)).toMatch(new RegExp(`^${game.words.player(first)}, to play`));
      // Saved by an older version, without an id or a start: kept all the same, with what is known.
      expect(loadFinished(id)).toEqual([
        expect.objectContaining({
          mode: 'bot',
          result: null,
          startedAt: null,
          final: rules.toText(state),
          moves: JSON.parse(JSON.stringify(state.moves)),
        }),
      ]);
    });

    it('says what is on the board in a report while the game is open, and nothing once it closes', async () => {
      const state = played(4);
      keep(state, 'bot');
      const view = await resume();
      reporter.captureError(new Error(`while ${id} is open`), 'error', 'test');
      const open = reporter.queued().find((r) => r.message === `Error: while ${id} is open`)!;
      expect(open.details).toMatchObject({
        game: id,
        screen: {
          mode: 'bot',
          online_game: null,
          you: first,
          position: rules.toText(state),
          moves: JSON.parse(JSON.stringify(state.moves)),
        },
      });
      await view.unmount();
      reporter.captureError(new Error(`after ${id} closed`), 'error', 'test');
      expect(reporter.queued().find((r) => r.message === `Error: after ${id} closed`)!.details).not.toHaveProperty('game');
    });
  });

  describe('online', () => {
    let fake: AnyFake;
    const account = { id: ME, email: 'john.doe@example.com' };
    /** The screen signed in to the fake server, with the shell's family loading the game's online games. */
    function Online(p: Shell) {
      const identity = useIdentity({ account, connection: fake, online: [[id, parts.online]] });
      return <Screen {...p} identity={identity} />;
    }
    const online = (extra: Partial<Shell> = {}) => render(<Online {...props({ account, connection: fake, hasBackend: true, ...extra })} />);
    const match = (gameId: string): Partial<Shell> => ({ launch: { to: 'match', game: id as GameId, id: gameId } });
    /** Move `n` of online game `gameId`, the bot's choice, played by `by` on another phone. */
    const moves = (by: string, gameId: string, n: number) =>
      act(async () => fake.move(by, gameId, n, bot(fake.games.get(gameId)!.state as never, n)));

    beforeEach(() => {
      fake = GAMES.find((g) => g.id === id)!.fake();
    });

    it('leads an invitation a notification names to the Games screen’s inbox, not to its board', async () => {
      const gameId = fake.open(PEER, first, ME);
      const onGames = jest.fn();
      await online({ ...match(gameId), onGames });
      await settle();
      expect(onGames).toHaveBeenCalled();
    });

    it('Play online opens the Online page at this game, counting an invitation that arrives while the ways to play show', async () => {
      const onOnline = jest.fn();
      await online({ onOnline });
      await settle();
      expect(screen.queryByTestId(`${id}-play-online-badge`)).toBeNull();
      await act(async () => void fake.open(PEER, second, ME));
      await settle();
      expect(screen.getByTestId(`${id}-play-online-badge`)).toBeTruthy();
      await tap(`${id}-play-online`);
      expect(onOnline).toHaveBeenCalled();
    });

    it('says the game is loading, with a spinner, until the server has sent it', async () => {
      const gameId = fake.open(PEER, first, ME);
      let release = () => {};
      const load = fake.loadGame.bind(fake);
      fake.loadGame = async (...a) => {
        await new Promise<void>((r) => (release = r));
        return load(...a);
      };
      fake.join(ME, gameId);
      await online(match(gameId));
      await settle();
      expect(screen.getByTestId(`${id}-loading`)).toBeTruthy();
      expect(status()).toBe('Loading game…');
      await act(async () => release());
      await settle();
      expect(screen.queryByTestId(`${id}-loading`)).toBeNull();
      expect(status()).not.toBe('Loading game…');
    });

    it('opens online play from the pause menu without starting a new game', async () => {
      const onOnline = jest.fn();
      await online({ onOnline });
      await tap(`${id}-play-human`);
      await tap(`${id}-options`);
      await tap('options-online');
      expect(onOnline).toHaveBeenCalledTimes(1);
      await tap('options-resume');
      expect(card(first)).toMatch(/to play/);
    });

    it('opens the game a link or a notification names, follows the other player’s moves, and resigns it', async () => {
      const gameId = fake.open(PEER, second);
      fake.join(ME, gameId);
      const onLaunched = jest.fn();
      await online({ ...match(gameId), onLaunched });
      await settle();
      expect(onLaunched).toHaveBeenCalled();
      expect(card(first)).toMatch(/^John Doe, to play/);
      expect(card(second)).toMatch(/^Jane Doe/);
      const cue = jest.spyOn(sound, 'play');
      await moves(ME, gameId, 1);
      await settle();
      expect(cue).not.toHaveBeenCalled();
      expect(card(second)).toMatch(/^Jane Doe, to play/);
      await moves(PEER, gameId, 2);
      await settle();
      await waitFor(() => expect(cue).toHaveBeenCalledWith('turn'));
      const sounds = cue.mock.calls.slice();
      expect(sounds.length).toBeGreaterThan(1);
      expect(screen.getByTestId(`${id}-last-move`).props.accessibilityLabel).toMatch(/^Replay last move, /);
      await act(async () => void fake.open(PEER, first));
      await settle();
      expect(cue.mock.calls).toEqual(sounds);
      cue.mockClear();
      expect(card(first)).toMatch(/^John Doe, to play/);
      await tap(`${id}-options`);
      await tap('resign');
      await tap('resign-yes');
      await settle();
      expect(fake.games.get(gameId)!.row.result).toMatchObject({ winner: second, reason: 'resignation' });
      expect(status()).toBe('You resigned');
      expect(cue.mock.calls).toEqual([['end']]);
      expect(screen.getByTestId(`${id}-new-game`)).toBeTruthy();
    });

    it('says when the other player resigned', async () => {
      const gameId = fake.open(PEER, first);
      fake.join(ME, gameId);
      await online(match(gameId));
      await settle();
      const cue = jest.spyOn(sound, 'play');
      await act(async () => fake.resignAs(PEER, gameId, 1));
      await settle();
      expect(status()).toBe('Jane Doe resigned');
      expect(cue.mock.calls).toEqual([['win']]);
    });

    it('looks back through the moves, keeps the view when a move comes in, and Latest returns', async () => {
      const gameId = fake.open(ME, first, PEER);
      fake.join(PEER, gameId);
      await online(match(gameId));
      await settle();
      await moves(ME, gameId, 1);
      await moves(PEER, gameId, 2);
      await moves(ME, gameId, 3);
      await settle();
      await tap(`${id}-back`);
      expect(status()).toBe('Looking back: move 2 of 3');
      expect(screen.getByTestId(`${id}-looking-back`)).toBeTruthy();
      // The other player moves meanwhile: the view stays where it was, and says so.
      await moves(PEER, gameId, 4);
      await settle();
      expect(status()).toBe('A new move came in. Tap Latest to see it.');
      await tap(`${id}-latest`);
      expect(screen.queryByTestId(`${id}-looking-back`)).toBeNull();
    });

    it('opens the other player’s card with their results in this game and against the player', async () => {
      const gameId = fake.open(PEER, first, ME);
      fake.join(ME, gameId);
      const done = (n: number, winner: string) =>
        ({
          ...fake.games.get(gameId)!.row,
          id: `done-${n}`,
          status: 'over' as const,
          [first]: PEER,
          [second]: n === 3 ? 'someone' : ME,
          result: { winner, reason: 'resignation' },
        }) as never;
      jest.spyOn(fake, 'finishedGames').mockResolvedValue([done(1, first), done(2, second), done(3, first)]);
      await online(match(gameId));
      await settle();
      await tap(`${id}-player-${first}`);
      expect(await screen.findByTestId(`player-sheet-${game.words.title()}`)).toHaveTextContent('Won 2 of 3 · 67%');
      expect(screen.getByTestId('player-sheet-You')).toHaveTextContent('You 1 · Jane Doe 1');
      expect(screen.queryByTestId('player-sheet-profile')).toBeNull();
    });

    it('keeps presence fresh while an online game is open', async () => {
      const gameId = fake.open(PEER, first);
      fake.people[1].last_seen_at = new Date(Date.now() - 600_000).toISOString();
      fake.join(ME, gameId);
      const view = await online();
      await settle();
      jest.useFakeTimers();
      try {
        await view.rerender(<Online {...props({ account, connection: fake, hasBackend: true, ...match(gameId) })} />);
        await act(async () => {
          await jest.advanceTimersByTimeAsync(0);
        });
        expect(fake.present.at(-1)).toBe(gameId);
        expect(screen.getByTestId(`${id}-presence`).props.accessibilityLabel).toBe('Seen 10 min ago');
        fake.people[1].last_seen_at = new Date().toISOString();
        await act(async () => {
          await jest.advanceTimersByTimeAsync(25_000);
        });
        expect(fake.present.filter((g) => g === gameId).length).toBeGreaterThan(1);
        expect(screen.getByTestId(`${id}-presence`).props.accessibilityLabel).toBe('Online now');
      } finally {
        jest.useRealTimers();
      }
    });

    it('Play online leads a member who is not signed in to the Online page, where they sign in', async () => {
      const onOnline = jest.fn();
      await render(<Local {...props({ hasBackend: true, onOnline })} />);
      await tap(`${id}-play-online`);
      expect(onOnline).toHaveBeenCalled();
    });
  });
});
