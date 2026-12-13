import { memo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { MoveTarget } from '../../ui/MoveTarget';
import { Wood } from '../../ui/Wood';
import { haptic } from '../../ui/haptics';
import { t, type Language } from '../../ui/i18n';
import { SetDown } from '../../ui/SetDown';
import { colors } from '../../ui/theme';
import { useMoveMotion } from '../../ui/useMoveMotion';
import { PieceView } from './PieceView';
import { BLACK, EMPTY, POINTS, gridOf, pointName, type Cell, type Color } from './rules/rules';

/** Distance from the outer square to the board's edge, in grid steps. */
const MARGIN = 0.65;
const TRACK = 'M0 0H6V6H0Z M1 1H5V5H1Z M2 2H4V4H2Z M3 0V2 M3 4V6 M0 3H2 M4 3H6';

/** What the board marks besides the pieces. */
export interface BoardMarks {
  /** The piece about to move. */
  picked: number | null;
  /** Where the picked piece may go. */
  targets: readonly number[];
  /** Pieces the player may take after closing a mill. */
  removable: readonly number[];
  /** Where the last turn took a piece. */
  removed?: { point: number; color: Color };
  /** The mill just closed. */
  mill: readonly number[];
  /** Where the last piece landed. */
  last: number | null;
  /** The points the last piece passed through: where it was and where it went, or only where it was placed. */
  moved: readonly number[] | null;
}

/**
 * The board: three squares joined at their midpoints. It is the only touch responder, and a tap goes
 * to the nearest point where the finger lifts. Positions come from page coordinates, because on
 * Android `locationX/Y` is relative to whichever view is under the finger. The per-point views exist
 * for screen readers (the `activate` action) and tests, and take no touches.
 */
export const Board = memo(function Board({
  board,
  width,
  marks,
  enabled,
  onTap,
}: {
  board: readonly Cell[];
  width: number;
  marks: BoardMarks;
  /** Whether a tap does anything: the player is to play. */
  enabled: boolean;
  /** The language the point labels are read in: the board is memoised, so a change must redraw it. */
  language: Language;
  onTap: (point: number) => void;
}) {
  const step = width / (6 + 2 * MARGIN);
  const at = (i: number) => step * (MARGIN + i);
  const pieceSize = step * 0.78;

  const boardRef = useRef<View>(null);
  const page = useRef({ x: 0, y: 0 });
  const measure = (then?: () => void) =>
    boardRef.current?.measure((_x, _y, _w, _h, px, py) => {
      page.current = { x: px, y: py };
      then?.();
    });
  const pointAt = (pageX: number, pageY: number): number | null => {
    const fx = (pageX - page.current.x) / step - MARGIN;
    const fy = (pageY - page.current.y) / step - MARGIN;
    let best: number | null = null;
    let bestDistance = 0.45 ** 2;
    for (let p = 0; p < POINTS; p++) {
      const { column, row } = gridOf(p);
      const d = (fx - column) ** 2 + (fy - row) ** 2;
      if (d < bestDistance) {
        best = p;
        bestDistance = d;
      }
    }
    return best;
  };

  const colorOf = (cell: Cell) => (cell === BLACK ? 'black' : 'white');
  const motion = useMoveMotion({
    width,
    board,
    path: marks.moved,
    removed: marks.removed?.point,
    empty: EMPTY,
    side: colorOf,
    cell: (p) => ({ x: at(gridOf(p).column) - step / 2, y: at(gridOf(p).row) - step / 2 }),
    size: step,
    draw: (cell) => <PieceView color={colorOf(cell)} size={pieceSize} />,
  });
  const targets = new Set(marks.targets);
  const removable = new Set(marks.removable);
  const mill = new Set(marks.mill);
  const frame = step * 0.135;
  const track = `translate(${at(0)} ${at(0)}) scale(${step})`;

  return (
    <View
      ref={boardRef}
      testID="mill-board"
      style={{ width, height: width }}
      onLayout={() => measure()}
      onStartShouldSetResponder={() => enabled}
      onResponderGrant={() => measure()}
      onResponderRelease={(e) => {
        const p = pointAt(e.nativeEvent.pageX, e.nativeEvent.pageY);
        if (p === null) return;
        void haptic('tick');
        onTap(p);
      }}
    >
      <Svg width={width} height={width} pointerEvents="none">
        <Wood width={width} height={width} radius={6 + frame / 2} />
        <Rect
          x={frame / 2}
          y={frame / 2}
          width={width - frame}
          height={width - frame}
          rx={6}
          fill="none"
          stroke="#674025"
          strokeWidth={frame}
        />
        <Rect
          x={frame}
          y={frame}
          width={width - 2 * frame}
          height={width - 2 * frame}
          rx={3}
          fill="none"
          stroke="#FFE3A5"
          strokeWidth={1.5}
        />
        <Path d={TRACK} transform={`translate(0 1) ${track}`} fill="none" stroke="#FFE5AA" strokeWidth={0.052} />
        <Path d={TRACK} transform={track} fill="none" stroke="#58361C" strokeWidth={0.045} />
        {Array.from({ length: POINTS }, (_, p) => {
          const { column, row } = gridOf(p);
          return <Circle key={p} cx={at(column)} cy={at(row)} r={step * 0.072} fill="#43250F" />;
        })}
      </Svg>
      {board.map((cell, p) => {
        const { column, row } = gridOf(p);
        const color = cell === EMPTY ? null : colorOf(cell);
        const name = pointName(p);
        const notes = [
          color === 'black' ? t('black piece') : color === 'white' ? t('white piece') : t('empty'),
          removable.has(p) ? t('can be taken') : null,
          p === marks.removed?.point ? t('piece taken here') : null,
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
            style={[styles.point, { left: at(column) - step / 2, top: at(row) - step / 2, width: step, height: step }]}
          >
            {color && (
              <View style={[styles.piece, motion.hidden.includes(p) && styles.hidden]}>
                <SetDown play={p === marks.last && marks.moved?.length === 1 && !motion.still} size={pieceSize}>
                  <PieceView color={color} size={pieceSize} last={p === marks.last} mill={mill.has(p)} />
                </SetDown>
              </View>
            )}
            {(removable.has(p) || p === marks.picked) && (
              <View
                style={[
                  styles.ring,
                  { width: pieceSize * 1.14, height: pieceSize * 1.14, borderRadius: pieceSize * 0.57 },
                  p === marks.picked ? styles.picked : styles.removable,
                ]}
              />
            )}
            {p === marks.removed?.point && !targets.has(p) && (
              <View testID={`mill-imprint-${marks.removed.color}`} style={styles.piece}>
                <Svg width={pieceSize} height={pieceSize} viewBox="0 0 100 100">
                  <Circle cx={50} cy={50} r={40} fill="none" stroke="#71411F" strokeOpacity={0.4} strokeWidth={9} />
                  <Circle
                    cx={50}
                    cy={50}
                    r={40}
                    fill="none"
                    stroke={marks.removed.color === 'black' ? '#39281F' : '#FFF8DF'}
                    strokeWidth={6}
                    strokeDasharray="13 8"
                  />
                </Svg>
              </View>
            )}
            {targets.has(p) && <MoveTarget step={step} />}
          </View>
        );
      })}
      {motion.layer}
    </View>
  );
});

const styles = StyleSheet.create({
  point: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderWidth: 4 },
  picked: { borderColor: colors.pickedDark },
  removable: { borderColor: '#92402E', borderStyle: 'dashed' },
  hidden: { opacity: 0 },
  // Fills the square and centres the piece in it, as the square does, whatever the piece's own layout.
  piece: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
});
