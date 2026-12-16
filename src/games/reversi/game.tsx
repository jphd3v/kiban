/** Reversi as a seated game: its rules, wording and board for the shared screen. */
import { ownFitOf } from '../seated/ownFit';
import { language, t } from '../../ui/i18n';
import { cue } from '../../ui/sound';
import { SeatedScreen } from '../seated/SeatedScreen';
import { seatedParts } from '../seated/parts';
import type { SeatedGame } from '../seated/types';
import type { GameScreenProps } from '../types';
import { CONTACT_MS } from '../../ui/SetDown';
import { Board, type BoardMarks, flipDelay, FLIP_MS } from './Board';
import { ReversiApi, SEATS, type GameRow } from './online/api';
import { matchRules } from './online/match';
import { matchPassText, matchStatus } from './onlineText';
import { PlayerCard } from './PlayerCard';
import { RulesSheet } from './RulesSheet';
import { botMoveAt } from './rules/bot';
import { DEFAULT_LEVEL, LEVELS } from './rules/levels';
import { styleOf, turnOfMove, turnsOf, valueOf } from './rules/style';
import {
  counts,
  flips,
  legalSquares,
  newGame,
  other,
  play,
  squareName,
  replay,
  resign,
  RULES_VERSION,
  toText,
  type Color,
  type GameState,
} from './rules/rules';

export const reversi = seatedParts<Color, GameRow, ReversiApi, GameState>('reversi', ReversiApi, replay);

/** How long the bot seems to think, so its move doesn't land at the same moment as the player's. */
const BOT_DELAY_MS = 500;
/** After a pass the bot waits longer, so the line saying who passed can be read first. */
const PASS_DELAY_MS = 1500;

/** The square of the last disc played, which keeps its mark after a resignation too. */
function lastSquare(game: GameState): number | null {
  for (let i = game.moves.length - 1; i >= 0; i--) {
    const m = game.moves[i];
    if ('square' in m) return m.square;
  }
  return null;
}

export const reversiGame: SeatedGame<Color, number, GameState, GameRow> = {
  id: 'reversi',
  colors: SEATS,
  rules: { version: RULES_VERSION, newGame, play, replay, resign, toText },
  bot: botMoveAt,
  levels: { count: LEVELS.length, start: DEFAULT_LEVEL },
  learn: { newGame, play, toPlay: (game) => game.toPlay, turns: turnsOf, style: styleOf, value: valueOf, turnOf: turnOfMove },
  botDelay: (game) => (game.passed ? PASS_DELAY_MS : BOT_DELAY_MS),
  sounds: (before, after, still) => {
    const square = turnOfMove(after.moves.at(-1))!;
    const waves = new Set(flips(before.board, before.toPlay, square).map((s) => flipDelay(square, s)));
    const flip = still ? 85 : Math.min(...waves) + FLIP_MS / 2;
    const sounds = [cue('disc', still ? 0 : CONTACT_MS), cue(waves.size === 1 ? 'flip' : waves.size === 2 ? 'flipPair' : 'flips', flip)];
    if (after.passed) sounds.push(cue('pass', still ? 280 : Math.max(...waves) + FLIP_MS + 60));
    return sounds;
  },
  words: {
    notation: (m) => ('square' in m ? squareName(m.square) : null),
    title: () => t('Reversi'),
    goal: () => t('Trap the other player’s discs between yours to turn them your colour. Whoever has more discs at the end wins.'),
    firstHint: () => t('Black plays first.'),
    side: (c) => (c === 'black' ? t('You play Black') : t('You play White')),
    player: (c) => (c === 'black' ? t('Black') : t('White')),
    resign: (c) => (c === 'black' ? t('Resign? Black will lose this game.') : t('Resign? White will lose this game.')),
    result: ({ opponent, you }, game, r) => {
      const vsBot = opponent === 'bot';
      if (r.reason === 'resignation') {
        const loser = other(r.winner);
        if (vsBot) return loser === you ? t('You resigned') : t('Bot resigned');
        return loser === 'black' ? t('Black resigned') : t('White resigned');
      }
      const { black, white } = counts(game.board);
      const empty = 64 - black - white;
      if (r.winner === null) {
        const draw = t('A draw, {a}–{b}.', { a: r.black, b: r.white });
        return empty > 0 ? `${draw} ${t('The empty squares are shared.')}` : draw;
      }
      const won = r.winner === 'black' ? r.black : r.white;
      const lost = r.winner === 'black' ? r.white : r.black;
      const score = { a: won, b: lost };
      const line = vsBot
        ? r.winner === you
          ? t('You win {a}–{b}!', score)
          : t('Bot wins {a}–{b}.', score)
        : r.winner === 'black'
          ? t('Black wins {a}–{b}!', score)
          : t('White wins {a}–{b}!', score);
      if (empty === 0) return line;
      return `${line} ${empty === 1 ? t('The empty square counts for the winner.') : t('The {n} empty squares count for the winner.', { n: empty })}`;
    },
    status: matchStatus,
    /** Who had to pass after the last move, said plainly. */
    note: (game, players) => {
      const passed = game.passed;
      if (!passed) return null;
      if (players.mode === 'online') return matchPassText(players.match, passed, players.nameOf);
      if (players.mode === 'bot')
        return passed === players.you ? t('You have no move, so the bot plays again.') : t('The bot has no move, so you play again.');
      return passed === 'black' ? t('Black has no move, so White plays again.') : t('White has no move, so Black plays again.');
    },
  },
  boardWidth: (width, height, room) => Math.min(width - 16, room, height * 0.52),
  useBoard: function useReversiBoard({ game, canAct, looking, onLatest, commit, still }) {
    const legal = game && canAct ? legalSquares(game) : [];
    const marks: BoardMarks = { legal, toPlay: game?.toPlay ?? 'black', last: game ? lastSquare(game) : null };
    const onTap = (s: number) => {
      if (looking) return onLatest();
      if (game && canAct && legal.includes(s)) commit(s);
    };
    return {
      board: (width) =>
        game && (
          <Board
            board={game.board}
            width={width}
            marks={marks}
            enabled={canAct || looking}
            still={still}
            language={language()}
            onTap={onTap}
          />
        ),
      hint: t('Tap a square with a dot.'),
      card: (p) => game && <PlayerCard {...p} detail={t('discs: {n}', { n: counts(game.board)[p.color] })} />,
    };
  },
  RulesSheet,
  matchRules,
  ...reversi,
};

export const ReversiScreen = (props: GameScreenProps) => <SeatedScreen {...props} game={reversiGame} />;

/** Reversi's part of its registry entry. */
export const reversiEntry = {
  ownFit: ownFitOf(reversiGame),
  Screen: ReversiScreen,
  summary: reversi.summary,
  stats: reversi.stats,
  family: reversi.family,
  online: reversi.online,
};
