import { haptic } from '../../ui/haptics';
/** Checkers as a seated game: its rules, wording and board for the shared screen. */
import { ownFitOf } from '../seated/ownFit';
import { JUMP_MS, jumpBotDelay, stepDuration } from '../../ui/useMoveMotion';
import { cue } from '../../ui/sound';
import { language, t } from '../../ui/i18n';
import { SeatedScreen } from '../seated/SeatedScreen';
import { seatedParts } from '../seated/parts';
import type { SeatedGame } from '../seated/types';
import { useTurnState } from '../seated/useTurnState';
import type { GameScreenProps } from '../types';
import { Board, type BoardMarks } from './Board';
import { CheckersApi, SEATS, type GameRow } from './online/api';
import { matchRules } from './online/match';
import { matchStatus } from './onlineText';
import { PlayerCard } from './PlayerCard';
import { RulesSheet } from './RulesSheet';
import { botTurnAt } from './rules/bot';
import { DEFAULT_LEVEL, LEVELS } from './rules/levels';
import {
  EMPTY,
  KING,
  QUIET_LIMIT,
  colorOf,
  jumped,
  kindOf,
  legalTurns,
  movable,
  newGame,
  nextSquares,
  other,
  play,
  squareName,
  replay,
  resign,
  toFen,
  RULES_VERSION,
  type Color,
  type GameState,
  type Piece,
  type Turn,
} from './rules/rules';
import { styleOf, turnOfMove, turnsOf, valueOf } from './rules/style';

export const checkers = seatedParts<Color, GameRow, CheckersApi, GameState>('checkers', CheckersApi, replay);

/** Each side starts with twelve pieces. */
const PIECES = 12;

function jumpSounds(steps: number, still: boolean) {
  const stride = still ? 155 : JUMP_MS;
  const sounds = still ? [] : [cue('slide')];
  for (let i = 0; i < steps; i++) {
    sounds.push(cue('take', i * stride + (still ? 0 : stride / 2)), cue('counter', i * stride + (still ? 80 : stride)));
  }
  return sounds;
}

/** The board as it looks partway through a turn: the piece where it has landed, the start square empty. */
function shownBoard(board: readonly Piece[], path: readonly number[] | null): readonly Piece[] {
  if (!path || path.length < 2) return board;
  const shown = board.slice();
  shown[path[path.length - 1]] = board[path[0]];
  shown[path[0]] = EMPTY;
  return shown;
}

/** The path carried on while only one landing follows, and the turn it makes once nothing more can follow. */
function settle(game: GameState, path: readonly number[]): { path: number[]; turn: Turn | null } {
  const out = [...path];
  for (let next = nextSquares(game, out); next.length === 1; next = nextSquares(game, out)) out.push(next[0]);
  return { path: out, turn: nextSquares(game, out).length === 0 ? { path: out } : null };
}

export const checkersGame: SeatedGame<Color, Turn, GameState, GameRow> = {
  id: 'checkers',
  colors: SEATS,
  rules: { version: RULES_VERSION, newGame, play, replay, resign, toText: toFen },
  bot: botTurnAt,
  levels: { count: LEVELS.length, start: DEFAULT_LEVEL },
  learn: { newGame, play, toPlay: (game) => game.toPlay, turns: turnsOf, style: styleOf, value: valueOf, turnOf: turnOfMove },
  // Let the last jumped piece reach the tally before the bot replies.
  botDelay: (game) => {
    const move = game.moves.at(-1);
    return move && 'path' in move ? jumpBotDelay(jumped(move.path).length) : 500;
  },
  sounds: (before, after, still, started) => {
    const { path } = turnOfMove(after.moves.at(-1))!;
    const sounds = jumped(path).length
      ? jumpSounds(path.length - (started?.path.length ?? 1), still)
      : still
        ? [cue('counter')]
        : [cue('slide'), cue('counter', stepDuration(Math.SQRT2))];
    if (!after.result && kindOf(before.board[path[0]]) !== KING && kindOf(after.board[path.at(-1)!]) === KING) {
      sounds.push(cue('crown', sounds.at(-1)!.delay + 110));
    }
    return sounds;
  },
  words: {
    notation: (m) => ('path' in m ? m.path.map(squareName).join(jumped(m.path).length ? ' × ' : ' → ') : null),
    title: () => t('Checkers'),
    goal: () => t('Jump over the other player’s pieces to take them. Take them all, or leave them no move, and you win.'),
    firstHint: () => t('Black plays first.'),
    side: (c) => (c === 'black' ? t('You play Black') : t('You play White')),
    player: (c) => (c === 'black' ? t('Black') : t('White')),
    resign: (c) => (c === 'black' ? t('Resign? Black will lose this game.') : t('Resign? White will lose this game.')),
    result: ({ opponent, you }, _, r) => {
      const vsBot = opponent === 'bot';
      switch (r.reason) {
        case 'repetition':
          return t('A draw: the same position came a third time.');
        case 'moveLimit':
          return t('A draw: {n} moves each with no jump and no piece other than a king moved.', { n: QUIET_LIMIT / 2 });
        case 'resignation': {
          const loser = other(r.winner);
          if (vsBot) return loser === you ? t('You resigned') : t('Bot resigned');
          return loser === 'black' ? t('Black resigned') : t('White resigned');
        }
        case 'captured':
          if (vsBot) return r.winner === you ? t('You win! The bot has no pieces left.') : t('Bot wins. You have no pieces left.');
          return r.winner === 'black' ? t('Black wins! White has no pieces left.') : t('White wins! Black has no pieces left.');
        case 'blocked':
          if (vsBot) return r.winner === you ? t('You win! The bot cannot move.') : t('Bot wins. You cannot move.');
          return r.winner === 'black' ? t('Black wins! White cannot move.') : t('White wins! Black cannot move.');
      }
    },
    status: matchStatus,
    moveNumber: (game) => Math.ceil(game.moves.length / 2),
  },
  boardWidth: (width, height, room) => Math.min(width - 16, room, height * 0.52),
  useBoard: function useCheckersBoard({ game, canAct, looking, onLatest, commit, you, facing, turnKey, playSounds, still }) {
    /** The turn being built: the piece's square, then each square it has landed on. */
    const [path, setPath] = useTurnState<number[] | null>(turnKey, null);
    const pieces = game ? movable(game) : [];
    const capturing = !!game && pieces.length > 0 && legalTurns(game).some((x) => jumped(x.path).length > 0);
    const building = !!path && path.length > 1;
    const onTap = (s: number) => {
      if (looking) return onLatest();
      if (!game || !canAct) return;
      // The moving piece, tapped where it stands now, starts the turn over.
      if (path && s === path[path.length - 1]) {
        void haptic('tick');
        if (building) playSounds([cue('undo')]);
        return setPath(null);
      }
      if (!building && pieces.includes(s)) {
        void haptic('tick');
        return setPath([s]);
      }
      if (path && nextSquares(game, path).includes(s)) {
        const settled = settle(game, [...path, s]);
        if (!settled.turn) {
          void haptic('light');
          playSounds(jumpSounds(settled.path.length - path.length, still));
          return setPath(settled.path);
        }
        if (!commit(settled.turn, building ? { path } : undefined)) setPath(null);
        return;
      }
      if (!building) setPath(null);
    };
    const lastMove = game?.moves.at(-1);
    const marks: BoardMarks = {
      picked: path ? path[path.length - 1] : null,
      targets: game && path ? nextSquares(game, path) : [],
      last: building ? path : lastMove && !('kind' in lastMove) ? lastMove.path : [],
      jumped: path ? jumped(path) : [],
      mustJump: canAct && capturing && !path ? pieces : [],
    };
    return {
      board: (width) =>
        game && (
          <Board
            board={shownBoard(game.board, path)}
            width={width}
            flipped={you === 'black'}
            turned={facing ? other(you) : null}
            marks={marks}
            enabled={canAct || looking}
            language={language()}
            onTap={onTap}
          />
        ),
      hint: building
        ? t('Keep jumping: tap the next square.')
        : capturing && path
          ? t('Tap a dot to jump.')
          : capturing
            ? t('You must jump: tap a piece with a ring.')
            : t('Tap a piece, then a marked square.'),
      card: (p) => {
        if (!game) return null;
        const left = game.board.filter((x) => colorOf(x) === other(p.color)).length;
        return <PlayerCard {...p} detail={t('taken: {n}', { n: PIECES - left })} />;
      },
    };
  },
  RulesSheet,
  matchRules,
  ...checkers,
};

export const CheckersScreen = (props: GameScreenProps) => <SeatedScreen {...props} game={checkersGame} />;

/** Checkers's part of its registry entry. */
export const checkersEntry = {
  ownFit: ownFitOf(checkersGame),
  Screen: CheckersScreen,
  summary: checkers.summary,
  stats: checkers.stats,
  family: checkers.family,
  online: checkers.online,
};
