import { memo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { MoveTarget } from '../../ui/MoveTarget';
import { Wood } from '../../ui/Wood';
import { phrase, t, type Language } from '../../ui/i18n';
import { colors, fonts } from '../../ui/theme';
import { useMoveMotion } from '../../ui/useMoveMotion';
import { PieceView } from './PieceView';
import type { PieceStyle } from './prefs';
import { EMPTY, colorOf, fileOf, kindOf, pointName, rankOf, type Piece } from './rules/rules';

/** What the board marks besides the pieces. */
export interface BoardMarks {
  /** The piece about to move. */
  picked: number | null;
  /** Where the picked piece may go. */
  targets: readonly number[];
  /** The points the last move left and reached. */
  last: readonly number[];
  /** The general in check. */
  check: number | null;
}

/** By kind, Red's then Black's. */
const PIECE_NAMES = {
  red: [
    '',
    phrase('red soldier'),
    phrase('red advisor'),
    phrase('red elephant'),
    phrase('red horse'),
    phrase('red chariot'),
    phrase('red cannon'),
    phrase('red general'),
  ],
  black: [
    '',
    phrase('black soldier'),
    phrase('black advisor'),
    phrase('black elephant'),
    phrase('black horse'),
    phrase('black chariot'),
    phrase('black cannon'),
    phrase('black general'),
  ],
};

/** A piece as a screen reader says it: "red horse". */
export const pieceLabel = (p: Piece) => t(PIECE_NAMES[colorOf(p) ?? 'red'][kindOf(p)]);

const LINE = 'rgba(28, 18, 4, 0.7)';

/**
 * The board: nine files and ten ranks of points, the river across the middle and a palace at each
 * end, a0 at the bottom left for Red and at the top right when `flipped` puts Black at the bottom. It
 * is the only touch responder; a tap goes to the point nearest the finger where it lifts, found from
 * page coordinates, because on Android `locationX/Y` is relative to whichever view is under the finger.
 * The per-point views exist for screen readers (the `activate` action) and tests.
 */
export const Board = memo(function Board({
  board,
  width,
  flipped,
  turnBlack,
  look,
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
  look: PieceStyle;
  marks: BoardMarks;
  /** Whether a tap does anything: the player is to move. */
  enabled: boolean;
  /** The language the points are read in: the board is memoised, so a change must redraw it. */
  language: Language;
  onTap: (point: number) => void;
}) {
  const margin = width * 0.035;
  const step = (width - 2 * margin) / 9;
  const height = width + step;
  const coord = { fontSize: margin * 0.74, lineHeight: margin, height: margin };
  const edge = -margin * 0.88;
  /** A point's column and row on screen, from the top left. */
  const placeOf = (p: number) => {
    const column = fileOf(p);
    const row = 9 - rankOf(p);
    return flipped ? { column: 8 - column, row: 9 - row } : { column, row };
  };
  const start = (i: number) => margin + i * step;
  const at = (i: number) => start(i) + step / 2;

  const boardRef = useRef<View>(null);
  const page = useRef({ x: 0, y: 0 });
  const measure = () =>
    boardRef.current?.measure((_x, _y, _w, _h, px, py) => {
      page.current = { x: px, y: py };
    });
  const pointAt = (pageX: number, pageY: number): number | null => {
    const x = pageX - page.current.x;
    const y = pageY - page.current.y;
    if (x < 0 || x >= width || y < 0 || y >= height) return null;
    // The margins belong to the outer points, so an edge piece is still easy to tap.
    const column = Math.max(0, Math.min(8, Math.floor((x - margin) / step)));
    const row = Math.max(0, Math.min(9, Math.floor((y - margin) / step)));
    return flipped ? row * 9 + (8 - column) : (9 - row) * 9 + column;
  };

  const targets = new Set(marks.targets);
  const draw = (piece: Piece) => <PieceView piece={piece} size={step * 0.9} look={look} turned={turnBlack && colorOf(piece) === 'black'} />;
  const motion = useMoveMotion({
    width,
    board,
    path: marks.last,
    glide: true,
    empty: EMPTY,
    side: colorOf,
    cell: (p) => ({ x: start(placeOf(p).column), y: start(placeOf(p).row) }),
    size: step,
    draw,
  });
  const lit = new Set(marks.picked === null ? marks.last : [...marks.last, marks.picked]);
  const lines: [number, number, number, number][] = [];
  for (let r = 0; r < 10; r++) lines.push([0, r, 8, r]);
  for (let c = 0; c < 9; c++) {
    if (c === 0 || c === 8) lines.push([c, 0, c, 9]);
    else lines.push([c, 0, c, 4], [c, 5, c, 9]);
  }
  lines.push([3, 0, 5, 2], [5, 0, 3, 2], [3, 7, 5, 9], [5, 7, 3, 9]);

  return (
    <View
      ref={boardRef}
      testID="xiangqi-board"
      style={{ width, height }}
      onLayout={() => measure()}
      onStartShouldSetResponder={() => enabled}
      onResponderGrant={() => measure()}
      onResponderRelease={(e) => {
        const p = pointAt(e.nativeEvent.pageX, e.nativeEvent.pageY);
        if (p === null) return;
        onTap(p);
      }}
    >
      <Svg width={width} height={height} pointerEvents="none">
        <Wood width={width} height={height} />
        {lines.map(([c1, r1, c2, r2], i) => (
          <Line key={i} x1={at(c1)} y1={at(r1)} x2={at(c2)} y2={at(r2)} stroke={LINE} strokeWidth={1.5} />
        ))}
        {/* A piece covers nearly its whole point, so a marked piece gets a ring in the gap around it; an empty point is filled. */}
        {marks.picked !== null && (
          <Circle cx={at(placeOf(marks.picked).column)} cy={at(placeOf(marks.picked).row)} r={step * 0.47} fill="#FFF2CB" />
        )}
        {[...lit].map((p) => {
          const { column, row } = placeOf(p);
          const picked = p === marks.picked;
          return board[p] === EMPTY ? (
            <Circle
              key={`lit-${p}`}
              cx={at(column)}
              cy={at(row)}
              r={step * 0.43}
              fillOpacity={0.62}
              fill={colors.lastLight}
              stroke={colors.lastDark}
              strokeWidth={step * 0.05}
            />
          ) : (
            <Circle
              key={`lit-${p}`}
              cx={at(column)}
              cy={at(row)}
              r={step * (picked ? 0.48 : 0.49)}
              fill="none"
              stroke={picked ? '#16452E' : colors.lastDark}
              strokeWidth={step * (picked ? 0.064 : 0.09)}
            />
          );
        })}
      </Svg>
      {board.map((piece, p) => {
        const { column, row } = placeOf(p);
        const name = pointName(p);
        const notes = [
          piece === EMPTY ? t('empty') : pieceLabel(piece),
          p === marks.check ? t('in check') : null,
          targets.has(p) ? t('can move here') : null,
        ].filter(Boolean);
        return (
          <View
            key={p}
            testID={`pt-${name}`}
            pointerEvents="none"
            accessible
            accessibilityLabel={[name, ...notes].join(', ')}
            accessibilityState={p === marks.picked ? { selected: true } : undefined}
            accessibilityActions={[{ name: 'activate' }]}
            onAccessibilityAction={(e) => e.nativeEvent.actionName === 'activate' && enabled && onTap(p)}
            style={[styles.point, { left: start(column), top: start(row), width: step, height: step }]}
          >
            {p === marks.check && <View style={[styles.check, { width: step, height: step, borderRadius: step / 2 }]} />}
            {piece !== EMPTY && <View style={[styles.piece, motion.hidden.includes(p) && styles.hidden]}>{draw(piece)}</View>}
            {targets.has(p) && <MoveTarget step={step} capture={piece !== EMPTY} />}
            {(column === 0 || (turnBlack && column === 8)) && (
              <Text
                allowFontScaling={false}
                style={[styles.coord, coord, { width: margin }, column === 0 ? { left: -margin } : [styles.far, { right: -margin }]]}
              >
                {name[1]}
              </Text>
            )}
            {(row === 9 || (turnBlack && row === 0)) && (
              <Text allowFontScaling={false} style={[styles.coord, coord, row === 9 ? { bottom: edge } : [styles.far, { top: edge }]]}>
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
  // Fills the square and centres the piece in it, as the square does, whatever the piece's own layout.
  piece: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  hidden: { opacity: 0 },
  point: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  coord: { position: 'absolute', fontFamily: fonts.bold, textAlign: 'center', includeFontPadding: false, color: colors.grid },
  far: { transform: [{ rotate: '180deg' }] },
  check: { position: 'absolute', borderWidth: 4, borderColor: colors.danger, backgroundColor: 'rgba(240, 110, 91, 0.35)' },
});
