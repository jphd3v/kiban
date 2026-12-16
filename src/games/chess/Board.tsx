import { memo, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { CheckeredBoard } from '../../ui/CheckeredBoard';
import { MoveTarget } from '../../ui/MoveTarget';
import { phrase, t, type Language } from '../../ui/i18n';
import { colors, fonts } from '../../ui/theme';
import { useMoveMotion } from '../../ui/useMoveMotion';
import { PieceView } from './PieceView';
import { EMPTY, colorOf, kindOf, squareName, type Piece } from './rules/rules';

/** What the board marks besides the pieces. */
export interface BoardMarks {
  /** The piece about to move. */
  picked: number | null;
  /** Where the picked piece may go. */
  targets: readonly number[];
  /** The squares the last move left and reached. */
  last: readonly number[];
  /** The king in check. */
  check: number | null;
}

/** By kind, White's then Black's. */
const PIECE_NAMES = {
  white: [
    '',
    phrase('white pawn'),
    phrase('white knight'),
    phrase('white bishop'),
    phrase('white rook'),
    phrase('white queen'),
    phrase('white king'),
  ],
  black: [
    '',
    phrase('black pawn'),
    phrase('black knight'),
    phrase('black bishop'),
    phrase('black rook'),
    phrase('black queen'),
    phrase('black king'),
  ],
};

/** A piece as a screen reader says it: "white knight". */
export const pieceLabel = (p: Piece) => t(PIECE_NAMES[colorOf(p) ?? 'white'][kindOf(p)]);

/**
 * The board, a1 at the bottom left for White and at the top right when `flipped` puts Black at the
 * bottom. It is the only touch responder; a tap goes to the square under the finger where it lifts,
 * found from page coordinates, because on Android `locationX/Y` is relative to whichever view is under
 * the finger. The per-square views exist for screen readers (the `activate` action) and tests.
 */
export const Board = memo(function Board({
  board,
  width,
  flipped,
  turnBlack,
  marks,
  enabled,
  onTap,
}: {
  board: readonly Piece[];
  width: number;
  /** Black at the bottom. */
  flipped: boolean;
  /** Black's pieces turned to face a player across the table. */
  turnBlack: boolean;
  marks: BoardMarks;
  /** Whether a tap does anything: the player is to move. */
  enabled: boolean;
  /** The language the squares are read in: the board is memoised, so a change must redraw it. */
  language: Language;
  onTap: (square: number) => void;
}) {
  const step = width / 8;
  /** A square's column and row on screen, from the top left. */
  const placeOf = (s: number) => {
    const column = s & 7;
    const row = 7 - (s >> 3);
    return flipped ? { column: 7 - column, row: 7 - row } : { column, row };
  };

  const boardRef = useRef<View>(null);
  const page = useRef({ x: 0, y: 0 });
  const measure = () =>
    boardRef.current?.measure((_x, _y, _w, _h, px, py) => {
      page.current = { x: px, y: py };
    });
  const squareAt = (pageX: number, pageY: number): number | null => {
    const column = Math.floor((pageX - page.current.x) / step);
    const row = Math.floor((pageY - page.current.y) / step);
    if (column < 0 || column > 7 || row < 0 || row > 7) return null;
    return flipped ? row * 8 + (7 - column) : (7 - row) * 8 + column;
  };

  const targets = new Set(marks.targets);
  const draw = (piece: Piece) => <PieceView piece={piece} size={step * 0.92} turned={turnBlack && colorOf(piece) === 'black'} />;
  const motion = useMoveMotion({
    width,
    board,
    path: marks.last,
    glide: true,
    empty: EMPTY,
    side: colorOf,
    cell: (s) => ({ x: placeOf(s).column * step, y: placeOf(s).row * step }),
    size: step,
    draw,
  });
  const landing = motion.progress?.interpolate({ inputRange: [0.86, 1], outputRange: [0, 1], extrapolate: 'clamp' });

  return (
    <View
      ref={boardRef}
      testID="chess-board"
      style={{ width, height: width }}
      onLayout={() => measure()}
      onStartShouldSetResponder={() => enabled}
      onResponderGrant={() => measure()}
      onResponderRelease={(e) => {
        const s = squareAt(e.nativeEvent.pageX, e.nativeEvent.pageY);
        if (s === null) return;
        onTap(s);
      }}
    >
      <CheckeredBoard
        width={width}
        last={(landing ? marks.last.slice(0, 1) : marks.last).map(placeOf)}
        picked={marks.picked === null ? null : placeOf(marks.picked)}
      />
      {board.map((piece, s) => {
        const { column, row } = placeOf(s);
        const name = squareName(s);
        const dark = (column + row) % 2 === 1 && s !== marks.picked && !marks.last.includes(s);
        const coord = { fontSize: step * 0.2, color: dark ? '#FFF0D0' : colors.grid };
        const notes = [
          piece === EMPTY ? t('empty') : pieceLabel(piece),
          s === marks.check ? t('in check') : null,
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
            {landing && marks.last[1] === s && marks.picked !== s && (
              <Animated.View
                testID="chess-landing"
                style={[
                  StyleSheet.absoluteFill,
                  { opacity: landing, backgroundColor: (column + row) % 2 ? colors.lastDark : colors.lastLight },
                ]}
              />
            )}
            {s === marks.check && (
              <Animated.View
                style={[styles.check, { opacity: landing ?? 1, width: step * 0.94, height: step * 0.94, borderRadius: step * 0.47 }]}
              />
            )}
            {piece !== EMPTY && <View style={[styles.piece, motion.hidden.includes(s) && styles.hidden]}>{draw(piece)}</View>}
            {targets.has(s) && <MoveTarget step={step} capture={piece !== EMPTY} />}
            {column === 0 && (
              <Text allowFontScaling={false} style={[styles.rank, coord]}>
                {name[1]}
              </Text>
            )}
            {row === 7 && (
              <Text allowFontScaling={false} style={[styles.file, coord]}>
                {name[0]}
              </Text>
            )}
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
  check: { position: 'absolute', borderWidth: 4, borderColor: colors.danger, backgroundColor: 'rgba(240, 110, 91, 0.35)' },
  rank: { position: 'absolute', left: 2, top: 0, fontFamily: fonts.bold },
  file: { position: 'absolute', right: 2, bottom: 0, fontFamily: fonts.bold },
});
