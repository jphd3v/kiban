/** Gomoku as a seated game: its rules, wording and board for the shared screen. */
import { ownFitOf } from '../seated/ownFit';
import { language, t } from '../../ui/i18n';
import { CONTACT_MS } from '../../ui/SetDown';
import { cue } from '../../ui/sound';
import { SeatedScreen } from '../seated/SeatedScreen';
import { seatedParts } from '../seated/parts';
import type { SeatedGame } from '../seated/types';
import type { GameScreenProps } from '../types';
import { Board } from './Board';
import { SEATS, GomokuApi, type GameRow } from './online/api';
import { matchRules } from './online/match';
import { matchStatus } from './onlineText';
import { PlayerCard } from './PlayerCard';
import { RulesSheet } from './RulesSheet';
import { botMove } from './rules/bot';
import { styleOf, turnOfMove, turnsOf, valueOf } from './rules/style';
import { newGame, play, pointName, replay, resign, RULES_VERSION, toText, type Color, type GameState } from './rules/rules';

export const gomoku = seatedParts<Color, GameRow, GomokuApi, GameState>('gomoku', GomokuApi, replay);

export const gomokuGame: SeatedGame<Color, number, GameState, GameRow> = {
  id: 'gomoku',
  colors: SEATS,
  rules: { version: RULES_VERSION, newGame, play, replay, resign, toText },
  bot: botMove,
  learn: { newGame, play, toPlay: (game) => game.toPlay, turns: turnsOf, style: styleOf, value: valueOf, turnOf: turnOfMove },
  sounds: (_, __, still) => [cue('stone', still ? 0 : CONTACT_MS)],
  words: {
    notation: (m) => (m.kind === 'play' ? pointName(m.point) : null),
    title: () => t('Gomoku'),
    goal: () => t('Take turns placing stones. The first to make five in a row, across, down or diagonally, wins.'),
    firstHint: () => t('Black plays first.'),
    side: (c) => (c === 'black' ? t('You play Black') : t('You play White')),
    player: (c) => (c === 'black' ? t('Black') : t('White')),
    resign: (c) => (c === 'black' ? t('Resign? Black will lose this game.') : t('Resign? White will lose this game.')),
    result: ({ opponent, you }, _, r) => {
      const vsBot = opponent === 'bot';
      if (r.reason === 'draw') return t('A draw: the board is full');
      if (r.reason === 'resignation') {
        const loser = r.winner === 'black' ? 'white' : 'black';
        if (vsBot) return loser === you ? t('You resigned') : t('Bot resigned');
        return loser === 'black' ? t('Black resigned') : t('White resigned');
      }
      if (vsBot) return r.winner === you ? t('You win!') : t('Bot wins');
      return r.winner === 'black' ? t('Black wins!') : t('White wins!');
    },
    status: matchStatus,
  },
  boardWidth: (width, height, room) => Math.min(width - 16, room, height * 0.62),
  useBoard: ({ game, canAct, looking, onLatest, commit }) => ({
    board: (width) =>
      game && (
        <Board
          game={game}
          width={width}
          looking={looking}
          aimColor={canAct ? game.toPlay : null}
          language={language()}
          onTap={(point) => (looking ? onLatest() : canAct && commit(point))}
        />
      ),
    hint: null,
    card: (p) => <PlayerCard {...p} />,
  }),
  RulesSheet,
  matchRules,
  ...gomoku,
};

export const GomokuScreen = (props: GameScreenProps) => <SeatedScreen {...props} game={gomokuGame} />;

/** Gomoku's part of its registry entry. */
export const gomokuEntry = {
  ownFit: ownFitOf(gomokuGame),
  Screen: GomokuScreen,
  summary: gomoku.summary,
  stats: gomoku.stats,
  family: gomoku.family,
  online: gomoku.online,
};
