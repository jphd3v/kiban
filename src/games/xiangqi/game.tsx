import { haptic } from '../../ui/haptics';
/** Xiangqi as a seated game: its rules, wording and board for the shared screen. */
import { ownFitOf } from '../seated/ownFit';
import { useState } from 'react';
import { Segmented } from '../../ui/Buttons';
import { language, t } from '../../ui/i18n';
import { Section } from '../../ui/OptionsSheet';
import { glideBotDelay } from '../../ui/useMoveMotion';
import { glideSounds } from '../seated/glideSounds';
import { SeatedScreen } from '../seated/SeatedScreen';
import { seatedParts } from '../seated/parts';
import type { SeatedGame } from '../seated/types';
import { useTurnState } from '../seated/useTurnState';
import type { GameScreenProps } from '../types';
import { Board, type BoardMarks } from './Board';
import { SEATS, XiangqiApi, type GameRow } from './online/api';
import { matchRules } from './online/match';
import { matchStatus } from './onlineText';
import { PlayerCard } from './PlayerCard';
import { loadPieceStyle, savePieceStyle, type PieceStyle } from './prefs';
import { RulesSheet } from './RulesSheet';
import { botTurnAt } from './rules/bot';
import { DEFAULT_LEVEL, LEVELS } from './rules/levels';
import { styleOf, turnOfMove, turnsOf, valueOf } from './rules/style';
import {
  EMPTY,
  colorOf,
  generalPoint,
  inCheck,
  newGame,
  other,
  play,
  pointName,
  replay,
  resign,
  targets,
  toFen,
  RULES_VERSION,
  type Color,
  type GameState,
  type Turn,
} from './rules/rules';

export const xiangqi = seatedParts<Color, GameRow, XiangqiApi, GameState>('xiangqi', XiangqiApi, replay);

/** Each side starts with sixteen pieces. */
const PIECES = 16;

export const xiangqiGame: SeatedGame<Color, Turn, GameState, GameRow> = {
  id: 'xiangqi',
  colors: SEATS,
  rules: { version: RULES_VERSION, newGame, play, replay, resign, toText: toFen },
  bot: botTurnAt,
  botDelay: glideBotDelay,
  levels: { count: LEVELS.length, start: DEFAULT_LEVEL },
  learn: { newGame, play, toPlay: (game) => game.toPlay, turns: turnsOf, style: styleOf, value: valueOf, turnOf: turnOfMove },
  sounds: (before, after, still) => {
    const turn = turnOfMove(after.moves.at(-1))!;
    const accent = !after.result && inCheck(after) ? 'check' : undefined;
    return glideSounds('tile', turn, { still, taken: before.board[turn.to] !== EMPTY, accent });
  },
  words: {
    notation: (m) => ('from' in m ? `${pointName(m.from)} → ${pointName(m.to)}` : null),
    title: () => t('Chinese chess'),
    goal: () => t('Trap the other player’s general so it can’t escape, and you win.'),
    firstHint: () => t('Red plays first.'),
    side: (c) => (c === 'black' ? t('You play Black') : t('You play Red')),
    player: (c) => (c === 'black' ? t('Black') : t('Red')),
    resign: (c) => (c === 'black' ? t('Resign? Black will lose this game.') : t('Resign? Red will lose this game.')),
    result: ({ opponent, you }, _, r) => {
      const vsBot = opponent === 'bot';
      switch (r.reason) {
        case 'material':
          return t('A draw: neither side has a piece left that can attack.');
        case 'repetition':
          return t('A draw: the same position came a third time.');
        case 'moveLimit':
          return t('A draw: 60 moves each with no piece taken.');
        case 'resignation': {
          const loser = other(r.winner);
          if (vsBot) return loser === you ? t('You resigned') : t('Bot resigned');
          return loser === 'black' ? t('Black resigned') : t('Red resigned');
        }
        case 'checkmate':
          if (vsBot) return r.winner === you ? t('Checkmate! You win.') : t('Checkmate. The bot wins.');
          return r.winner === 'red' ? t('Checkmate! Red wins.') : t('Checkmate! Black wins.');
        case 'stalemate':
          if (vsBot) return r.winner === you ? t('You win: the bot has no move left.') : t('The bot wins: you have no move left.');
          return r.winner === 'red' ? t('Red wins: Black has no move left.') : t('Black wins: Red has no move left.');
        case 'perpetualCheck':
          if (vsBot)
            return r.winner === you
              ? t('You win: the bot kept repeating the same checks.')
              : t('The bot wins: you kept repeating the same checks.');
          return r.winner === 'red'
            ? t('Red wins: Black kept repeating the same checks.')
            : t('Black wins: Red kept repeating the same checks.');
      }
    },
    status: matchStatus,
    moveNumber: (game) => game.fullmoves,
  },
  // The board is ten points high for nine wide.
  boardWidth: (width, height, room) => Math.min(width - 16, 0.9 * room, height * 0.52),
  useBoard: function useXiangqiBoard({ game, canAct, looking, onLatest, commit, you, facing, turnKey }) {
    const [look, setLook] = useState<PieceStyle>(loadPieceStyle);
    /** The piece the player has picked to move. */
    const [pick, setPick] = useTurnState<number | null>(turnKey, null);
    const onTap = (p: number) => {
      if (looking) return onLatest();
      if (!game || !canAct) return;
      if (colorOf(game.board[p]) === game.toPlay) {
        void haptic('tick');
        return setPick(p === pick ? null : p);
      }
      if (pick !== null && targets(game, pick).includes(p)) {
        commit({ from: pick, to: p });
        return;
      }
      setPick(null);
    };
    const lastMove = game?.moves.at(-1);
    const marks: BoardMarks = {
      picked: pick,
      targets: game && pick !== null ? targets(game, pick) : [],
      last: lastMove && !('kind' in lastMove) ? [lastMove.from, lastMove.to] : [],
      check: game && inCheck(game) ? generalPoint(game.board, game.toPlay) : null,
    };
    return {
      board: (width) =>
        game && (
          <Board
            board={game.board}
            width={width}
            flipped={you === 'black'}
            turnBlack={facing}
            look={look}
            marks={marks}
            enabled={canAct || looking}
            language={language()}
            onTap={onTap}
          />
        ),
      hint: game && inCheck(game) ? t('Check! Save your general.') : t('Tap a piece, then a marked point.'),
      card: (p) => {
        if (!game) return null;
        const left = game.board.filter((x) => x !== EMPTY && colorOf(x) === other(p.color)).length;
        return <PlayerCard {...p} detail={t('taken: {n}', { n: PIECES - left })} look={look} />;
      },
      settings: (
        <Section icon="shapes-outline" title={t('Pieces')}>
          <Segmented<PieceStyle>
            value={look}
            onChange={(style) => {
              savePieceStyle(style);
              setLook(style);
            }}
            options={[
              { value: 'pictures', label: t('Pictures'), testID: 'xiangqi-pieces-pictures' },
              { value: 'characters', label: t('Chinese characters'), testID: 'xiangqi-pieces-characters' },
            ]}
          />
        </Section>
      ),
    };
  },
  RulesSheet,
  matchRules,
  ...xiangqi,
};

export const XiangqiScreen = (props: GameScreenProps) => <SeatedScreen {...props} game={xiangqiGame} />;

/** Xiangqi's part of its registry entry. */
export const xiangqiEntry = {
  ownFit: ownFitOf(xiangqiGame),
  Screen: XiangqiScreen,
  summary: xiangqi.summary,
  stats: xiangqi.stats,
  family: xiangqi.family,
  online: xiangqi.online,
};
