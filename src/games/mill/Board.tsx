import { memo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { MoveTarget } from '../../ui/MoveTarget';
import { Wood } from '../../ui/Wood';
import { haptic } from '../../ui/haptics';
import { t, type Language } from '../../ui/i18n';
import { SetDown } from '../../ui/SetDown';
import { Stone } from '../../ui/Stone';
import { colors } from '../../ui/theme';
import { useMoveMotion } from '../../ui/useMoveMotion';
import { BLACK, EMPTY, MILLS, POINTS, gridOf, pointName, type Cell } from './rules/rules';

/** Distance from the outer square to the board's edge, in grid steps. */
const MARGIN = 0.6;

/** What the board marks besides the pieces. */
export interface BoardMarks {
  /** The piece about to move. */
  picked: number | null;
  /** Where the picked piece may go. */
  targets: readonly number[];
  /** Pieces the player may take after closing a mill. */
  removable: readonly number[];
  /** Where the last turn took a piece. */
  removed?: number;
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
  const pieceSize = step * 0.62;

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
    removed: marks.removed,
    empty: EMPTY,
    side: colorOf,
    cell: (p) => ({ x: at(gridOf(p).column) - step / 2, y: at(gridOf(p).row) - step / 2 }),
    size: step,
    draw: (cell) => <Stone color={colorOf(cell)} size={pieceSize} />,
  });
  const targets = new Set(marks.targets);
  const removable = new Set(marks.removable);
  const mill = new Set(marks.mill);
  const lines: [number, number, number, number][] = [];
  for (const ring of [0, 1, 2]) {
    const near = ring;
    const far = 6 - ring;
    lines.push([near, near, far, near], [far, near, far, far], [far, far, near, far], [near, far, near, near]);
  }
  lines.push([3, 0, 3, 2], [4, 3, 6, 3], [3, 4, 3, 6], [0, 3, 2, 3]);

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
        <Wood width={width} height={width} />
        {lines.map(([c1, r1, c2, r2], i) => (
          <Line key={i} x1={at(c1)} y1={at(r1)} x2={at(c2)} y2={at(r2)} stroke={colors.grid} strokeWidth={2} />
        ))}
        {MILLS.filter((line) => line.every((p) => mill.has(p))).map(([start, , end]) => {
          const a = gridOf(start);
          const b = gridOf(end);
          return (
            <Line
              key={`mill-${start}-${end}`}
              x1={at(a.column)}
              y1={at(a.row)}
              x2={at(b.column)}
              y2={at(b.row)}
              stroke="#52703B"
              strokeWidth={step * 0.085}
              strokeLinecap="round"
            />
          );
        })}
        {Array.from({ length: POINTS }, (_, p) => {
          const { column, row } = gridOf(p);
          return <Circle key={p} cx={at(column)} cy={at(row)} r={step * 0.09} fill={colors.grid} />;
        })}
      </Svg>
      {board.map((cell, p) => {
        const { column, row } = gridOf(p);
        const color = cell === EMPTY ? null : colorOf(cell);
        const name = pointName(p);
        const notes = [
          color === 'black' ? t('black piece') : color === 'white' ? t('white piece') : t('empty'),
          removable.has(p) ? t('can be taken') : null,
          p === marks.removed ? t('piece taken here') : null,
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
                <SetDown play={p === marks.last && !motion.still} size={pieceSize}>
                  <Stone color={color} size={pieceSize} marked={p === marks.last && !mill.size} />
                </SetDown>
              </View>
            )}
            {(removable.has(p) || p === marks.picked) && (
              <View
                style={[
                  styles.ring,
                  { width: pieceSize * 1.25, height: pieceSize * 1.25, borderRadius: pieceSize * 0.625 },
                  p === marks.picked ? styles.picked : styles.removable,
                ]}
              />
            )}
            {p === marks.removed && !targets.has(p) && (
              <View style={[styles.imprint, { width: pieceSize * 0.92, height: pieceSize * 0.92, borderRadius: pieceSize * 0.46 }]} />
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
  // Where a taken piece stood, a faint mark on the wood until the next turn.
  imprint: { position: 'absolute', backgroundColor: 'rgba(84, 52, 20, 0.16)' },
  hidden: { opacity: 0 },
  // Fills the square and centres the piece in it, as the square does, whatever the piece's own layout.
  piece: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
});
