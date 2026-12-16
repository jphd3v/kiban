import { CONTACT_MS } from '../../ui/SetDown';
import { haptic } from '../../ui/haptics';
/** Nine Men's Morris as a seated game: its rules, wording and board for the shared screen. */
import { ownFitOf } from '../seated/ownFit';
import { cue } from '../../ui/sound';
import { stepDuration } from '../../ui/useMoveMotion';
import { language, t } from '../../ui/i18n';
import { SeatedScreen } from '../seated/SeatedScreen';
import { seatedParts } from '../seated/parts';
import type { SeatedGame } from '../seated/types';
import { useTurnState } from '../seated/useTurnState';
import type { GameScreenProps } from '../types';
import { Board, type BoardMarks } from './Board';
import { MillApi, SEATS, type GameRow } from './online/api';
import { matchRules } from './online/match';
import { matchStatus } from './onlineText';
import { PlayerCard } from './PlayerCard';
import { RulesSheet } from './RulesSheet';
import { botTurnAt } from './rules/bot';
import { DEFAULT_LEVEL, LEVELS } from './rules/levels';
import {
  QUIET_LIMIT,
  cellOf,
  gridOf,
  newGame,
  other,
  phaseOf,
  play,
  removable,
  pointName,
  replay,
  resign,
  step,
  targets,
  RULES_VERSION,
  toText,
  type Color,
  type GameState,
  type Turn,
} from './rules/rules';
import { styleOf, turnOfMove, turnsOf, valueOf } from './rules/style';

export const mill = seatedParts<Color, GameRow, MillApi, GameState>('mill', MillApi, replay);

function counterSounds(turn: Turn, still: boolean) {
  if (still || turn.kind === 'place') return [cue('counter', still ? 0 : CONTACT_MS)];
  const a = gridOf(turn.from);
  const b = gridOf(turn.to);
  return [cue('slide'), cue('counter', stepDuration(Math.hypot(a.column - b.column, a.row - b.row)))];
}

/** What the player to play does next, in a few words. */
function hintText(game: GameState): string {
  const phase = phaseOf(game, game.toPlay);
  if (phase === 'placing') return t('Put a piece on any empty point.');
  if (phase === 'flying') return t('Only three pieces left: move one to any empty point.');
  return t('Move a piece along a line to an empty point next to it.');
}

export const millGame: SeatedGame<Color, Turn, GameState, GameRow> = {
  id: 'mill',
  colors: SEATS,
  rules: { version: RULES_VERSION, newGame, play, replay, resign, toText },
  bot: botTurnAt,
  levels: { count: LEVELS.length, start: DEFAULT_LEVEL },
  learn: { newGame, play, toPlay: (game) => game.toPlay, turns: turnsOf, style: styleOf, value: valueOf, turnOf: turnOfMove },
  sounds: (_, after, still, started) => {
    if (started) return [cue('take')];
    const turn = turnOfMove(after.moves.at(-1))!;
    const sounds = counterSounds(turn, still);
    if (turn.remove !== undefined) sounds.push(cue('take', still ? 85 : sounds.at(-1)!.delay));
    return sounds;
  },
  words: {
    notation: (m) => {
      if (m.kind === 'resign') return null;
      const move = m.kind === 'move' ? `${pointName(m.from)} → ${pointName(m.to)}` : pointName(m.to);
      return m.remove === undefined ? move : `${move} × ${pointName(m.remove)}`;
    },
    title: () => t('Nine Men’s Morris'),
    goal: () => t('Make a row of three, a mill, to take one of the other player’s pieces. Leave them two pieces, or no move, and you win.'),
    firstHint: () => t('White plays first.'),
    side: (c) => (c === 'black' ? t('You play Black') : t('You play White')),
    player: (c) => (c === 'black' ? t('Black') : t('White')),
    resign: (c) => (c === 'black' ? t('Resign? Black will lose this game.') : t('Resign? White will lose this game.')),
    result: ({ opponent, you }, _, r) => {
      const vsBot = opponent === 'bot';
      if (r.reason === 'draw') return t('A draw: {n} moves without a mill', { n: QUIET_LIMIT });
      if (r.reason === 'resignation') {
        const loser = other(r.winner);
        if (vsBot) return loser === you ? t('You resigned') : t('Bot resigned');
        return loser === 'black' ? t('Black resigned') : t('White resigned');
      }
      if (vsBot) {
        if (r.reason === 'pieces')
          return r.winner === you ? t('You win! The bot has only two pieces left.') : t('Bot wins. You have only two pieces left.');
        return r.winner === you ? t('You win! The bot cannot move.') : t('Bot wins. You cannot move.');
      }
      if (r.reason === 'pieces')
        return r.winner === 'white' ? t('White wins! Black has only two pieces left.') : t('Black wins! White has only two pieces left.');
      return r.winner === 'white' ? t('White wins! Black cannot move.') : t('Black wins! White cannot move.');
    },
    status: matchStatus,
  },
  boardWidth: (width, height, room) => Math.min(width - 16, room, height * 0.58),
  useBoard: function useMillBoard({ game, canAct, looking, onLatest, commit, turnKey, playSounds, still }) {
    /** The piece the player has picked to move. */
    const [pick, setPick] = useTurnState<number | null>(turnKey, null);
    /** A placement or move that closed a mill, waiting for the piece it takes. */
    const [pending, setPending] = useTurnState<Turn | null>(turnKey, null);
    const stepped = game && pending ? step(game, pending) : null;
    const shown = stepped?.ok ? stepped.board : game?.board;

    /** A placement or move; one that closes a mill waits for the piece it takes. */
    const attempt = (g: GameState, turn: Turn) => {
      const r = step(g, turn);
      if (!r.ok) return;
      if (r.mill && removable(r.board, other(g.toPlay)).length > 0) {
        void haptic('light');
        playSounds(counterSounds(turn, still));
        setPick(null);
        setPending(turn);
      } else commit(turn);
    };
    const onTap = (p: number) => {
      if (looking) return onLatest();
      if (!game || !canAct) return;
      if (pending) {
        if (stepped?.ok && removable(stepped.board, other(game.toPlay)).includes(p)) commit({ ...pending, remove: p }, pending);
        return;
      }
      if (phaseOf(game, game.toPlay) === 'placing') return attempt(game, { kind: 'place', to: p });
      if (game.board[p] === cellOf(game.toPlay)) {
        if (p !== pick) void haptic('tick');
        return setPick(p);
      }
      if (pick !== null && targets(game, pick).includes(p)) return attempt(game, { kind: 'move', from: pick, to: p });
      setPick(null);
    };

    const lastTurn = pending ?? game?.moves.at(-1);
    const turn = lastTurn && lastTurn.kind !== 'resign' ? lastTurn : null;
    const marks: BoardMarks = {
      picked: pick,
      removed: game && turn?.remove !== undefined ? { point: turn.remove, color: game.toPlay } : undefined,
      targets: game && pick !== null ? targets(game, pick) : [],
      removable: stepped?.ok && game ? removable(stepped.board, other(game.toPlay)) : [],
      mill: stepped?.ok ? (stepped.mill ?? []) : (game?.mill ?? []),
      last: turn?.to ?? null,
      moved: turn ? (turn.kind === 'move' ? [turn.from, turn.to] : [turn.to]) : null,
    };
    return {
      board: (width) =>
        shown && <Board board={shown} width={width} marks={marks} enabled={canAct || looking} language={language()} onTap={onTap} />,
      hint: pending ? t('A mill! Take one of the other player’s pieces.') : game ? hintText(game) : null,
      card: (p) =>
        game && (
          <PlayerCard
            {...p}
            detail={
              game.inHand[p.color] > 0
                ? t('to place: {n}', { n: game.inHand[p.color] })
                : t('pieces: {n}', { n: game.board.filter((cell) => cell === cellOf(p.color)).length })
            }
          />
        ),
    };
  },
  RulesSheet,
  matchRules,
  ...mill,
};

export const MillScreen = (props: GameScreenProps) => <SeatedScreen {...props} game={millGame} />;

/** Nine Men's Morris's part of its registry entry. */
export const millEntry = {
  ownFit: ownFitOf(millGame),
  Screen: MillScreen,
  summary: mill.summary,
  stats: mill.stats,
  family: mill.family,
  online: mill.online,
};
