import { memo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { CheckeredBoard } from '../../ui/CheckeredBoard';
import { MoveTarget } from '../../ui/MoveTarget';
import { haptic } from '../../ui/haptics';
import { phrase, t, type Language } from '../../ui/i18n';
import { colors } from '../../ui/theme';
import { useMoveMotion } from '../../ui/useMoveMotion';
import { PieceView } from './PieceView';
import { EMPTY, KING, SQUARES, colOf, colorOf, jumped, kindOf, rowOf, squareName, type Color, type Piece } from './rules/rules';

/** What the board marks besides the pieces. */
export interface BoardMarks {
  /** The piece being moved, where it stands now. */
  picked: number | null;
  /** Where it may land next. */
  targets: readonly number[];
  /** The squares the last move passed through. */
  last: readonly number[];
  /** Pieces jumped in the turn being built. */
  jumped: readonly number[];
  /** Pieces that can jump, when the player must. */
  mustJump: readonly number[];
}

const PIECE_NAMES = {
  black: { man: phrase('black piece'), king: phrase('crowned black piece') },
  white: { man: phrase('white piece'), king: phrase('crowned white piece') },
};

/** A piece as a screen reader says it: "crowned white piece". */
export const pieceLabel = (p: Piece) => t(PIECE_NAMES[colorOf(p) ?? 'white'][kindOf(p) === KING ? 'king' : 'man']);

/**
 * The board, White's side at the bottom, or Black's when `flipped`; pieces stand on the dark squares,
 * numbered 1 to 32 as game records do. It is the only touch responder; a tap goes to the square under
 * the finger where it lifts, found from page coordinates, because on Android `locationX/Y` is relative
 * to whichever view is under the finger. The per-square views exist for screen readers and tests.
 */
export const Board = memo(function Board({
  board,
  width,
  flipped,
  turned,
  marks,
  enabled,
  onTap,
}: {
  board: readonly Piece[];
  width: number;
  /** Black at the bottom. */
  flipped: boolean;
  /** The side whose pieces are turned to face a player across the table, if any. */
  turned: Color | null;
  marks: BoardMarks;
  /** Whether a tap does anything: the player is to move. */
  enabled: boolean;
  /** The language the squares are read in: the board is memoised, so a change must redraw it. */
  language: Language;
  onTap: (square: number) => void;
}) {
  const step = width / 8;
  /** A square's column and row on screen, from the top left. */
  const placeOf = (s: number) => (flipped ? { column: 7 - colOf(s), row: 7 - rowOf(s) } : { column: colOf(s), row: rowOf(s) });

  const boardRef = useRef<View>(null);
  const page = useRef({ x: 0, y: 0 });
  const measure = () =>
    boardRef.current?.measure((_x, _y, _w, _h, px, py) => {
      page.current = { x: px, y: py };
    });
  const squareAt = (pageX: number, pageY: number): number | null => {
    let column = Math.floor((pageX - page.current.x) / step);
    let row = Math.floor((pageY - page.current.y) / step);
    if (column < 0 || column > 7 || row < 0 || row > 7) return null;
    if (flipped) {
      column = 7 - column;
      row = 7 - row;
    }
    return (row + column) % 2 === 1 ? row * 4 + (column >> 1) : null;
  };

  const targets = new Set(marks.targets);
  const draw = (piece: Piece) => <PieceView piece={piece} size={step} turned={turned === colorOf(piece)} />;
  const motion = useMoveMotion({
    width,
    board,
    path: marks.last,
    empty: EMPTY,
    side: colorOf,
    cell: (s) => ({ x: placeOf(s).column * step, y: placeOf(s).row * step }),
    size: step,
    draw,
    jumps: jumped(marks.last).length > 0,
  });
  const crossed = new Set(marks.jumped);
  const mustJump = new Set(marks.mustJump);
  const squares = [...Array(SQUARES).keys()];

  return (
    <View
      ref={boardRef}
      testID="checkers-board"
      style={{ width, height: width }}
      onLayout={() => measure()}
      onStartShouldSetResponder={() => enabled}
      onResponderGrant={() => measure()}
      onResponderRelease={(e) => {
        const s = squareAt(e.nativeEvent.pageX, e.nativeEvent.pageY);
        if (s === null) return;
        void haptic('tick');
        onTap(s);
      }}
    >
      <CheckeredBoard width={width} last={marks.last.map(placeOf)} picked={marks.picked === null ? null : placeOf(marks.picked)} />
      {squares.map((s) => {
        const { column, row } = placeOf(s);
        const piece = board[s];
        const name = squareName(s);
        const notes = [
          piece === EMPTY ? t('empty') : pieceLabel(piece),
          mustJump.has(s) ? t('must jump') : null,
          targets.has(s) ? t('can move here') : null,
        ].filter(Boolean);
        return (
          <View
            key={s}
            testID={`sq-${name}`}
            pointerEvents="none"
            accessible
            accessibilityLabel={[name, ...notes].join(', ')}
            accessibilityState={s === marks.picked ? { selected: true } : undefined}
            accessibilityActions={[{ name: 'activate' }]}
            onAccessibilityAction={(e) => e.nativeEvent.actionName === 'activate' && enabled && onTap(s)}
            style={[styles.square, { left: column * step, top: row * step, width: step, height: step }]}
          >
            {mustJump.has(s) && s !== marks.picked && (
              <View style={[styles.mustJump, { width: step * 0.96, height: step * 0.96, borderRadius: step * 0.48 }]} />
            )}
            {piece !== EMPTY && (
              <View style={[styles.piece, motion.hidden.includes(s) && styles.hidden]}>
                <PieceView piece={piece} size={step} turned={turned === colorOf(piece)} dim={crossed.has(s)} />
              </View>
            )}
            {targets.has(s) && <MoveTarget step={step} />}
          </View>
        );
      })}
      {motion.layer}
    </View>
  );
});

const styles = StyleSheet.create({
  square: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  // Fills the square and centres the piece in it, as the square does, whatever the piece's own layout.
  piece: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  hidden: { opacity: 0 },
  mustJump: { position: 'absolute', borderWidth: 4, borderColor: colors.accent },
});
