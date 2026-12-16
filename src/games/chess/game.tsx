import { haptic } from '../../ui/haptics';
/** Chess as a seated game: its rules, wording and board for the shared screen. */
import { ownFitOf } from '../seated/ownFit';
import { language, t } from '../../ui/i18n';
import { glideBotDelay } from '../../ui/useMoveMotion';
import { glideSounds } from '../seated/glideSounds';
import { SeatedScreen } from '../seated/SeatedScreen';
import { seatedParts } from '../seated/parts';
import type { SeatedGame } from '../seated/types';
import { useTurnState } from '../seated/useTurnState';
import type { GameScreenProps } from '../types';
import { Board, type BoardMarks } from './Board';
import { ChessApi, SEATS, type GameRow } from './online/api';
import { matchRules } from './online/match';
import { matchStatus } from './onlineText';
import { PlayerCard } from './PlayerCard';
import { PromotionSheet } from './PromotionSheet';
import { RulesSheet } from './RulesSheet';
import { botTurnAt } from './rules/bot';
import { DEFAULT_LEVEL, LEVELS } from './rules/levels';
import {
  EMPTY,
  PAWN,
  colorOf,
  inCheck,
  kindOf,
  kingSquare,
  newGame,
  other,
  play,
  squareName,
  replay,
  resign,
  targets,
  toFen,
  RULES_VERSION,
  type Color,
  type GameState,
  type Promotion,
  type Turn,
} from './rules/rules';
import { styleOf, turnOfMove, turnsOf, valueOf } from './rules/style';

export const chess = seatedParts<Color, GameRow, ChessApi, GameState>('chess', ChessApi, replay);

const reachesLastRow = (game: GameState, turn: Turn) =>
  kindOf(game.board[turn.from]) === PAWN && (game.toPlay === 'white' ? turn.to >= 56 : turn.to < 8);

export const chessGame: SeatedGame<Color, Turn, GameState, GameRow> = {
  id: 'chess',
  colors: SEATS,
  rules: { version: RULES_VERSION, newGame, play, replay, resign, toText: toFen },
  bot: botTurnAt,
  botDelay: glideBotDelay,
  levels: { count: LEVELS.length, start: DEFAULT_LEVEL },
  learn: { newGame, play, toPlay: (game) => game.toPlay, turns: turnsOf, style: styleOf, value: valueOf, turnOf: turnOfMove },
  sounds: (before, after, still) => {
    const turn = turnOfMove(after.moves.at(-1))!;
    const kind = kindOf(before.board[turn.from]);
    const enPassant = kind === PAWN && turn.to === before.enPassant;
    const taken = before.board[turn.to] !== EMPTY || enPassant;
    const accent = after.result ? undefined : turn.promotion ? 'crown' : inCheck(after) ? 'check' : undefined;
    return glideSounds('piece', turn, { still, taken, enPassant, accent });
  },
  words: {
    notation: (m) =>
      'from' in m ? `${squareName(m.from)} → ${squareName(m.to)}${m.promotion ? '=' + m.promotion.toUpperCase() : ''}` : null,
    title: () => t('Chess'),
    goal: () => t('Trap the other player’s king so it can’t escape: that’s checkmate, and you win.'),
    firstHint: () => t('White plays first.'),
    side: (c) => (c === 'black' ? t('You play Black') : t('You play White')),
    player: (c) => (c === 'black' ? t('Black') : t('White')),
    resign: (c) => (c === 'black' ? t('Resign? Black will lose this game.') : t('Resign? White will lose this game.')),
    result: ({ opponent, you }, _, r) => {
      const vsBot = opponent === 'bot';
      switch (r.reason) {
        case 'stalemate':
          return t('A draw by stalemate: no move left, but not in check.');
        case 'material':
          return t('A draw: neither side has the pieces left to checkmate.');
        case 'repetition':
          return t('A draw: the same position came a third time.');
        case 'fiftyMoves':
          return t('A draw: 50 moves each with no piece taken and no pawn moved.');
        case 'resignation': {
          const loser = other(r.winner);
          if (vsBot) return loser === you ? t('You resigned') : t('Bot resigned');
          return loser === 'black' ? t('Black resigned') : t('White resigned');
        }
        case 'checkmate':
          if (vsBot) return r.winner === you ? t('Checkmate! You win.') : t('Checkmate. The bot wins.');
          return r.winner === 'white' ? t('Checkmate! White wins.') : t('Checkmate! Black wins.');
      }
    },
    status: matchStatus,
    moveNumber: (game) => game.fullmoves,
  },
  boardWidth: (width, height, room) => Math.min(width - 16, room, height * 0.58),
  useBoard: function useChessBoard({ game, canAct, looking, onLatest, commit, you, facing, turnKey }) {
    /** The piece the player has picked to move. */
    const [pick, setPick] = useTurnState<number | null>(turnKey, null);
    /** A pawn's move to the far row, waiting for the piece it becomes. */
    const [promoting, setPromoting] = useTurnState<Turn | null>(turnKey, null);
    const onTap = (s: number) => {
      if (looking) return onLatest();
      if (!game || !canAct) return;
      if (colorOf(game.board[s]) === game.toPlay) {
        void haptic('tick');
        return setPick(s === pick ? null : s);
      }
      if (pick !== null && targets(game, pick).includes(s)) {
        const turn = { from: pick, to: s };
        if (reachesLastRow(game, turn)) {
          void haptic('tick');
          return setPromoting(turn);
        }
        commit(turn);
        return;
      }
      setPick(null);
    };
    const lastMove = game?.moves.at(-1);
    const marks: BoardMarks = {
      picked: pick,
      targets: game && pick !== null ? targets(game, pick) : [],
      last: promoting ? [promoting.from] : lastMove && !('kind' in lastMove) ? [lastMove.from, lastMove.to] : [],
      check: game && inCheck(game) ? kingSquare(game.board, game.toPlay) : null,
    };
    return {
      board: (width) =>
        game && (
          <Board
            board={game.board}
            width={width}
            flipped={you === 'black'}
            turnBlack={facing}
            marks={marks}
            enabled={canAct || looking}
            language={language()}
            onTap={onTap}
          />
        ),
      hint: game && inCheck(game) ? t('Check! Save your king.') : t('Tap a piece, then a marked square.'),
      card: (p) => {
        if (!game) return null;
        const left = game.board.filter((x) => x !== EMPTY && colorOf(x) === other(p.color)).length;
        return <PlayerCard {...p} detail={t('taken: {n}', { n: 16 - left })} />;
      },
      sheet: (
        <PromotionSheet
          color={promoting && game ? game.toPlay : null}
          onChoose={(promotion: Promotion) => promoting && commit({ ...promoting, promotion })}
          onClose={() => {
            setPromoting(null);
            setPick(null);
          }}
        />
      ),
    };
  },
  RulesSheet,
  matchRules,
  ...chess,
};

export const ChessScreen = (props: GameScreenProps) => <SeatedScreen {...props} game={chessGame} />;

/** Chess's part of its registry entry. */
export const chessEntry = {
  ownFit: ownFitOf(chessGame),
  Screen: ChessScreen,
  summary: chess.summary,
  stats: chess.stats,
  family: chess.family,
  online: chess.online,
};
