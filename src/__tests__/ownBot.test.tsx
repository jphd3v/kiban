/** The player's own bot on the shared screen, in Reversi: the switch, how much it has learned from, a game against it and turning it off. */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { reversiGame } from '../games/reversi/game';
import { botMove } from '../games/reversi/rules/bot';
import { finishedRecord, keepFinished, loadFinished } from '../results/finished';
import { ownBotOn, ownBotOptions } from '../results/ownBot';
import { useIdentity } from '../screens/useIdentity';
import { freshPhone, props, settle } from './seatedGames';
import { ReversiScreen } from '../games/reversi/game';

freshPhone();

const { rules } = reversiGame;

function Local() {
  const identity = useIdentity({ account: null, connection: null });
  return <ReversiScreen {...props()} identity={identity} />;
}

/** `n` games of the bot against itself, kept as the player's against the bot as Black. */
function keepGames(n: number) {
  for (let g = 0; g < n; g++) {
    let state = rules.newGame();
    const moves = [];
    while (!state.result && moves.length < 60) {
      const r = rules.play(state, botMove(state, g * 100 + moves.length, 100));
      if (!r.ok) break;
      state = r.state;
      moves.push(...state.moves.slice(moves.length));
    }
    keepFinished(
      finishedRecord({
        game: 'reversi',
        rules: rules.version,
        colors: ['black', 'white'],
        saved: { id: `g${g}`, opponent: 'bot', you: 'black', seed: g, moves: state.moves },
        result: state.result ?? null,
        final: rules.toText(state),
        you: {},
      }),
    );
  }
}

/** Taps a button, waiting for it if a sheet is still opening. */
const tap = async (id: string) => fireEvent.press(await screen.findByTestId(id));

/** The bot's setup, over the board. */
const openSetup = () => tap('reversi-play-bot');

describe('your own bot', () => {
  it('is offered in the setup with whatever there is to learn from, and can be chosen at once', async () => {
    keepGames(2);
    await render(<Local />);
    await openSetup();
    expect(screen.getByTestId('own-bot-learned').props.children).toMatch(
      /^Stays on this phone\. Learns from \d+ of your moves, spread over 2 of your 2 games\./,
    );
    expect(screen.queryByTestId('own-bot-about')).toBeNull();
    await tap('own-bot-how');
    expect(screen.getByTestId('own-bot-about')).toBeTruthy();
    expect(screen.queryByTestId('own-bot-few')).toBeNull();
    await tap('own-bot');
    expect(screen.getByTestId('own-bot-few').props.children).toMatch(
      /^Only \d+ of your moves so far, so it will play much like the regular bot/,
    );
    await tap('reversi-start');
    expect(JSON.parse(globalThis.localStorage.getItem('reversi.game')!)).toMatchObject({
      model: 'own',
      paced: false,
      learned: { games: 2, available: 2 },
    });
  });

  it('plays the games started once it has enough, marks them, and turning it off removes it but keeps the games', async () => {
    keepGames(14);
    await render(<Local />);
    await openSetup();
    expect(screen.getByTestId('own-bot-learned').props.children).toMatch(
      /^Stays on this phone\. Learns from \d+ of your moves, spread over 14 of your 14 games\./,
    );
    await tap('own-bot');
    expect(screen.queryByTestId('own-bot-few')).toBeNull();
    expect(ownBotOn('reversi')).toBe(true);
    const before = loadFinished('reversi').length;
    await tap('reversi-start');
    expect(JSON.parse(globalThis.localStorage.getItem('reversi.game')!).model).toBe('own');
    expect(screen.getByTestId('reversi-player-white').props.accessibilityLabel).toMatch(/^Your own bot/);
    // Turning it off in the next setup removes it, and the game going on is the regular bot's from then.
    await tap('reversi-options');
    await tap('new-game');
    await tap('reversi-play-bot');
    await tap('own-bot');
    expect(ownBotOn('reversi')).toBe(false);
    expect(globalThis.localStorage.getItem('reversi.ownBot')).toBeNull();
    expect(JSON.parse(globalThis.localStorage.getItem('reversi.game')!).model).toBeUndefined();
    expect(loadFinished('reversi')).toHaveLength(before);
    await act(async () => {});
    await settle();
  });

  it('offers varied or steady play and the bot’s own pace, keeps the choices, and marks a steady game', async () => {
    keepGames(14);
    await render(<Local />);
    await openSetup();
    expect(screen.queryByTestId('own-bot-steady')).toBeNull();
    await tap('own-bot');
    expect(ownBotOptions('reversi')).toEqual({ steady: false, paced: false });
    expect(screen.getByTestId('own-bot-style').props.children).toBe('It chooses among good moves the way you would, so games differ.');
    await tap('own-bot-steady');
    expect(screen.getByTestId('own-bot-style').props.children).toBe('It always plays the move you would most likely play.');
    await tap('own-bot-paced');
    expect(ownBotOptions('reversi')).toEqual({ steady: true, paced: true });
    expect(globalThis.localStorage.getItem('reversi.ownBot')).toBe('on:steady,paced');
    await tap('reversi-start');
    expect(JSON.parse(globalThis.localStorage.getItem('reversi.game')!)).toMatchObject({ model: 'own', steady: true });
    await act(async () => {});
    await settle();
  });
});
