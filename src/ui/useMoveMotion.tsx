import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { useReduceMotion } from './motion';

/**
 * A step of a moving piece takes longer the further it goes, as a hand lifts, carries and sets down a
 * real piece: slow enough to follow with the eye, with the longest moves capped.
 */
const STEP_MS = 240;
const SQUARE_MS = 70;
const MAX_STEP_MS = 600;
/** A taken piece lifted off and set aside, one step of progress long however long the steps are. */
const TAKE_MS = 420;
/** How far ahead of the mover's arrival, in steps, a piece it lands on starts to leave. */
const LEAD = 0.3;
/** A board change that touches more squares than this is not one move (a new game, another game loaded). */
const MAX_CHANGED = 16;

export interface Motion<P> {
  /** Where the piece passes, as the top left of each square, first to last. */
  path: { x: number; y: number }[];
  mover: P;
  /** The square the piece lands on, whose own piece waits hidden until it does. */
  landing: number;
  /**
   * Taken pieces, where they stood, the step at which each starts to leave, and the way it is pushed: the way
   * the piece that took it travelled, or none for a piece taken away from the mover's path (a mill's).
   */
  taken: { at: { x: number; y: number }; piece: P; after: number; away: { x: number; y: number } }[];
}

/** Whether `p` lies on the segment from `a` to `b`, strictly between its ends. */
function between(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  if (Math.abs(cross) > 1e-6) return false;
  const dot = (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y);
  const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  return dot > 1e-6 && dot < length - 1e-6;
}

function towards(a: { x: number; y: number }, b: { x: number; y: number }) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return length ? { x: (b.x - a.x) / length, y: (b.y - a.y) / length } : { x: 0, y: 0 };
}

/**
 * The last move's motion, read from the board before and after it: the piece on the move's last square
 * came from its first, and pieces of the other side that left the board were taken. Null when the change
 * is not that one move, as when a new game starts or another game is loaded.
 */
export function motionOf<P>(
  before: readonly P[],
  after: readonly P[],
  path: readonly number[],
  o: { empty: P; side: (piece: P) => unknown; cell: (s: number) => { x: number; y: number }; jumps: boolean },
): Motion<P> | null {
  const landing = path[path.length - 1];
  const mover = after[landing];
  if (mover === o.empty || (path.length > 1 && before[path[0]] === o.empty)) return null;
  const changed = after.flatMap((piece, s) => (piece === before[s] ? [] : [s]));
  if (!changed.length || changed.length > MAX_CHANGED) return null;
  const points = path.map(o.cell);
  const steps = points.length - 1;
  const taken: Motion<P>['taken'] = [];
  for (const s of changed) {
    // A piece of the other side that arrived anywhere means more than one move.
    if (s !== landing && after[s] !== o.empty && o.side(after[s]) !== o.side(mover)) return null;
    const was = before[s];
    if (was === o.empty || o.side(was) === o.side(mover)) continue;
    // Only a piece of the other side that left the board, or was replaced by the mover, was taken.
    if (after[s] !== o.empty && s !== landing) return null;
    const at = o.cell(s);
    const hop = o.jumps ? points.findIndex((a, i) => i < steps && between(at, a, points[i + 1])) : -1;
    if (hop >= 0) taken.push({ at, piece: was, after: hop + 0.5, away: towards(points[hop], points[hop + 1]) });
    else if (steps && s === landing) taken.push({ at, piece: was, after: steps - LEAD, away: towards(points[steps - 1], points[steps]) });
    // A piece taken elsewhere, as a mill takes, goes once the mover has landed.
    else taken.push({ at, piece: was, after: steps, away: { x: 0, y: 0 } });
  }
  return steps || taken.length ? { path: points, mover, landing, taken } : null;
}

/**
 * Shows each move as it happens: the piece is lifted, carried from square to square along the move and set
 * down, and the pieces it takes are lifted off the board and set aside, fading, a jumped piece as the mover
 * passes over it, one on the landing square just before the mover arrives, and any other once it has landed. The
 * board hides the piece on `hidden` (keeping it mounted, so it doesn't appear anew) and draws `layer` over
 * its pieces. When the phone asks for less motion, the board just changes.
 */
export function useMoveMotion<P>(p: {
  board: readonly P[];
  /** The squares the last move's piece passed through, first to last, or null with no last move. */
  path: readonly number[] | null;
  empty: P;
  /** The side a piece belongs to: a taken piece belongs to the other side. */
  side: (piece: P) => unknown;
  /** A square's top left on the board. */
  cell: (s: number) => { x: number; y: number };
  /** The size of a square. */
  size: number;
  /** Draws a moving or taken piece in a square-sized box, as the board does. */
  draw: (piece: P) => ReactNode;
  /** Whether a piece takes the pieces it jumps over (checkers), rather than where it lands. */
  jumps?: boolean;
  /** A removal chosen separately after the mover has already landed. */
  removed?: number;
}): { hidden: number | null; layer: ReactNode; still: boolean } {
  const still = useReduceMotion();
  const size = p.size;
  const move = p.path?.join(' ') ?? '';
  const [seen, setSeen] = useState({ board: p.board, move, removed: p.removed });
  const [motion, setMotion] = useState<Motion<P> | null>(null);
  if (seen.board !== p.board || seen.move !== move || seen.removed !== p.removed) {
    setSeen({ board: p.board, move, removed: p.removed });
    // Choosing the victim of a mill changes only its point. The stone that closed the mill is already in place.
    const separateCapture =
      p.removed !== undefined && p.removed !== seen.removed && seen.board[p.removed] !== p.empty && p.board[p.removed] === p.empty;
    const path = seen.move !== move ? p.path : separateCapture ? p.path?.slice(-1) : null;
    if (path?.length || seen.move !== move) {
      setMotion(
        still || !path?.length
          ? null
          : motionOf(seen.board, p.board, path, { empty: p.empty, side: p.side, cell: p.cell, jumps: !!p.jumps }),
      );
    }
  }

  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!motion) return;
    if (still) {
      setMotion(null);
      return;
    }
    progress.setValue(0);
    const steps = motion.path.length - 1;
    const end = Math.max(steps, ...motion.taken.map((t) => t.after + 1));
    const run = Animated.sequence([
      ...motion.path.slice(1).map((q, i) => {
        const a = motion.path[i];
        const squares = Math.hypot(q.x - a.x, q.y - a.y) / size;
        const duration = Math.min(MAX_STEP_MS, STEP_MS + SQUARE_MS * squares);
        return Animated.timing(progress, { toValue: i + 1, duration, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
      }),
      ...(end > steps
        ? [
            Animated.timing(progress, {
              toValue: end,
              duration: (end - steps) * TAKE_MS,
              easing: Easing.out(Easing.quad),
              useNativeDriver: true,
            }),
          ]
        : []),
    ]);
    run.start(({ finished }) => finished && setMotion(null));
    return () => run.stop();
  }, [motion, progress, still, size]);

  if (!motion || still) return { hidden: null, layer: null, still };
  const steps = motion.path.length - 1;
  const box = { width: p.size, height: p.size };
  // Interpolation wants at least two points, so a move of one square (a placement) stands still.
  const along = (axis: 'x' | 'y') =>
    steps === 0
      ? motion.path[0][axis]
      : progress.interpolate({
          inputRange: motion.path.map((_, i) => i),
          outputRange: motion.path.map((q) => q[axis]),
          extrapolate: 'clamp',
        });
  // A jumping piece arcs over each piece it jumps; any other is raised, carried level and lowered.
  const rise = p.jumps ? [0, 0.5] : [0, 0.2, 0.8];
  const lift =
    steps > 0 &&
    progress.interpolate({
      inputRange: [...Array.from({ length: steps }, (_, i) => rise.map((r) => i + r)).flat(), steps],
      outputRange: [...Array.from({ length: steps }, () => rise.map((_, j) => (j ? 1 : 0))).flat(), 0],
      extrapolate: 'clamp',
    });
  const layer = (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={StyleSheet.absoluteFill}
      testID="move-motion"
    >
      {motion.taken.map((t, i) => {
        const range = [t.after, t.after + 1];
        // Held in sight while it is picked up, then gone as it is set aside.
        const fade = progress.interpolate({
          inputRange: [t.after, t.after + 0.4, t.after + 1],
          outputRange: [1, 0.9, 0],
          extrapolate: 'clamp',
        });
        const aside = (axis: 'x' | 'y') =>
          progress.interpolate({ inputRange: range, outputRange: [0, t.away[axis] * p.size * 0.45], extrapolate: 'clamp' });
        const up = progress.interpolate({ inputRange: range, outputRange: [0, -p.size * 0.18], extrapolate: 'clamp' });
        const near = progress.interpolate({ inputRange: range, outputRange: [1, 1.1], extrapolate: 'clamp' });
        return (
          <Animated.View
            key={i}
            style={[
              styles.cell,
              box,
              {
                left: t.at.x,
                top: t.at.y,
                opacity: fade,
                transform: [{ translateX: aside('x') }, { translateY: Animated.add(aside('y'), up) }, { scale: near }],
              },
            ]}
          >
            {p.draw(t.piece)}
          </Animated.View>
        );
      })}
      {lift && (
        <Animated.View
          style={[
            styles.cell,
            box,
            {
              left: 0,
              top: 0,
              transform: [
                { translateX: along('x') },
                { translateY: Animated.add(along('y'), Animated.multiply(lift, -p.size * (p.jumps ? 0.17 : 0.06))) },
                { scale: Animated.add(1, Animated.multiply(lift, 0.05)) },
              ],
            },
          ]}
        >
          {p.draw(motion.mover)}
        </Animated.View>
      )}
    </View>
  );
  return { hidden: steps > 0 ? motion.landing : null, layer, still };
}

const styles = StyleSheet.create({
  cell: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
