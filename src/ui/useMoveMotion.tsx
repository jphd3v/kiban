import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { useReduceMotion } from './motion';
import { CONTACT_MS } from './SetDown';
import { CaptureTally } from './SeatCard';

/** Longer moves take longer, up to the point where they would hold up the next turn. */
const MAX_GLIDE_MS = 640;
export const MAX_TAKE_MS = 620;
export const JUMP_MS = 360;
export const glideDuration = (squares: number) => Math.min(MAX_GLIDE_MS, 425 + 40 * squares);
export const stepDuration = (squares: number) => Math.min(455, 300 + 33 * squares);
/** Fraction of the last step when a piece on the landing square starts to leave. */
export const CAPTURE_AT = 0.7;
/** A board change that touches more squares than this is not one move (a new game, another game loaded). */
const MAX_CHANGED = 16;

export interface Motion<P> {
  /** Where the piece passes, as the top left of each square, first to last. */
  path: { x: number; y: number }[];
  mover: P;
  /** A rook travelling with the king during castling. */
  companion?: { from: { x: number; y: number }; to: { x: number; y: number }; landing: number; piece: P };
  /** The square the piece lands on, whose own piece waits hidden until it does. */
  landing: number;
  /** Where each captured piece stood and how many steps into the move it leaves. */
  taken: { at: { x: number; y: number }; piece: P; after: number }[];
}

/** Whether `p` lies on the segment from `a` to `b`, strictly between its ends. */
function between(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  if (Math.abs(cross) > 1e-6) return false;
  const dot = (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y);
  const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  return dot > 1e-6 && dot < length - 1e-6;
}

/** A piece crossing the whole board needs longer to reach the player's card. */
export function captureDuration(squares: number) {
  return Math.min(MAX_TAKE_MS, 480 + 15 * squares);
}

type Position = { board: readonly number[] };

/** A capture starts before the glide ends, or at the landing for en passant. */
export function glideBotDelay(game: Position, before?: Position) {
  const capture = before && game.board.filter(Boolean).length < before.board.filter(Boolean).length;
  return capture ? 540 + MAX_TAKE_MS : MAX_GLIDE_MS + 200;
}

export function jumpBotDelay(jumps: number) {
  return jumps ? (jumps - 0.5) * JUMP_MS + MAX_TAKE_MS + 50 : 560;
}

/** Distance to carry the whole piece beyond the nearer side of the board. */
export function captureExit(x: number, width: number, size: number) {
  return x + size / 2 < width / 2 ? -size - x : width - x;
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
  // A local jump may pause at a fork. Continue from the piece's visible square when the player chooses.
  if (o.jumps && path.length > 2 && before[path[0]] === o.empty) {
    const here = path.findIndex((s) => before[s] !== o.empty);
    if (here < 0 || here === path.length - 1) return null;
    path = path.slice(here);
  }
  const landing = path[path.length - 1];
  const start = path[0];
  const mover = path.length > 1 ? before[start] : after[landing];
  if (mover === o.empty || after[landing] === o.empty || o.side(mover) !== o.side(after[landing])) return null;
  if (start !== landing && after[start] !== o.empty) return null;
  const changed = after.flatMap((piece, s) => (piece === before[s] ? [] : [s]));
  if (!changed.length || changed.length > MAX_CHANGED) return null;
  const points = path.map(o.cell);
  const steps = points.length - 1;
  const taken: Motion<P>['taken'] = [];
  let companion: Motion<P>['companion'];
  for (const s of changed) {
    if (s !== landing && after[s] !== o.empty) {
      const from = changed.find((q) => q !== start && before[q] === after[s] && after[q] === o.empty);
      if (from === undefined || changed.length !== 4 || steps !== 1 || o.side(after[s]) !== o.side(mover)) return null;
      companion = { from: o.cell(from), to: o.cell(s), landing: s, piece: after[s] };
    }
    const was = before[s];
    if (was === o.empty || o.side(was) === o.side(mover)) continue;
    // Only a piece of the other side that left the board, or was replaced by the mover, was taken.
    if (after[s] !== o.empty && s !== landing) return null;
    const at = o.cell(s);
    const hop = o.jumps ? points.findIndex((a, i) => i < steps && between(at, a, points[i + 1])) : -1;
    // A jumped piece leaves as the mover passes overhead. In Mill the capture follows the landing.
    const afterStep = hop >= 0 ? hop + 0.5 : steps && s === landing ? steps - 1 + CAPTURE_AT : steps;
    taken.push({ at, piece: was, after: afterStep });
  }
  return steps || taken.length ? { path: points, mover, landing, taken, companion } : null;
}

/**
 * The board keeps pieces on `hidden` mounted but invisible until their moving copies land.
 * Captures travel independently so a piece can finish leaving while the next jump begins.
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
  width: number;
  /** The size of a square. */
  size: number;
  /** Draws a moving or taken piece in a square-sized box, as the board does. */
  draw: (piece: P) => ReactNode;
  /** The longer, deliberate slide of chess and xiangqi. */
  glide?: boolean;
  /** A turn that jumps over pieces in checkers. */
  jumps?: boolean;
  /** A removal chosen separately after the mover has already landed. */
  removed?: number;
}): { hidden: readonly number[]; layer: ReactNode; still: boolean; progress?: Animated.Value } {
  const still = useReduceMotion();
  const tally = useContext(CaptureTally);
  const layerRef = useRef<View>(null);
  const [target, setTarget] = useState<{ x: number; y: number } | null>(null);
  const { size, glide } = p;
  const move = p.path?.join(' ') ?? '';
  const [seen, setSeen] = useState({ board: p.board, move, removed: p.removed });
  const [motion, setMotion] = useState<
    (Motion<P> & { placing: boolean; jumping: boolean; progress: Animated.Value; exits: Animated.Value[] }) | null
  >(null);
  if (seen.board !== p.board || seen.move !== move || seen.removed !== p.removed) {
    setSeen({ board: p.board, move, removed: p.removed });
    // Choosing the victim of a mill changes only its point. The stone that closed the mill is already in place.
    const separateCapture =
      p.removed !== undefined && p.removed !== seen.removed && seen.board[p.removed] !== p.empty && p.board[p.removed] === p.empty;
    const path = seen.move !== move ? p.path : separateCapture ? p.path?.slice(-1) : null;
    // Resigning clears the last move but leaves the pieces where they are. Let the move finish.
    if (path?.length || (seen.move !== move && p.board.some((piece, i) => piece !== seen.board[i]))) {
      const next =
        still || !path?.length
          ? null
          : motionOf(seen.board, p.board, path, { empty: p.empty, side: p.side, cell: p.cell, jumps: !!p.jumps });
      setTarget(null);
      setMotion(
        next && {
          ...next,
          placing: seen.move !== move && path?.length === 1,
          jumping: !!p.jumps,
          progress: new Animated.Value(0),
          exits: next.taken.map(() => new Animated.Value(0)),
        },
      );
    }
  }

  useEffect(() => {
    if (!motion) return;
    if (still) {
      setMotion(null);
      return;
    }
    // Both rectangles include the far player's rotation. Measure once before the first piece leaves.
    let destination: { x: number; y: number } | null = null;
    if (motion.taken.length) {
      const count = tally?.current?.getBoundingClientRect?.();
      const board = layerRef.current?.getBoundingClientRect?.();
      if (count && board) {
        destination = { x: count.x + (count.width - size) / 2 - board.x, y: count.y + (count.height - size) / 2 - board.y };
        setTarget(destination);
      }
    }
    const times = [0];
    const travel = motion.path.slice(1).map((q, i) => {
      const a = motion.path[i];
      const squares = Math.hypot(q.x - a.x, q.y - a.y) / size;
      const duration = glide ? glideDuration(squares) : motion.jumping ? JUMP_MS : stepDuration(squares);
      times.push(times[i] + duration);
      return Animated.timing(motion.progress, {
        toValue: i + 1,
        duration,
        easing: motion.jumping ? Easing.inOut(Easing.quad) : Easing.bezier(0.42, 0, 0.25, 1),
        useNativeDriver: true,
      });
    });
    const exits = motion.taken.map(({ at, after }, i) => {
      const step = Math.floor(after);
      const delay = motion.placing ? CONTACT_MS : times[step] + (after - step) * ((times[step + 1] ?? times[step]) - times[step]);
      return Animated.timing(motion.exits[i], {
        toValue: 1,
        delay,
        duration: destination ? captureDuration(Math.hypot(destination.x - at.x, destination.y - at.y) / size) : 450,
        easing: Easing.bezier(0.32, 0.04, 0.45, 1),
        useNativeDriver: true,
      });
    });
    const run = Animated.parallel(travel.length ? [Animated.sequence(travel), ...exits] : exits);
    run.start(({ finished }) => finished && setMotion((current) => (current === motion ? null : current)));
    return () => run.stop();
  }, [motion, still, size, glide, tally]);

  if (!motion || still) return { hidden: [], layer: null, still };
  const { progress, companion } = motion;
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
  const lift =
    motion.jumping &&
    steps > 0 &&
    progress.interpolate({
      inputRange: Array.from({ length: 4 * steps + 1 }, (_, i) => i / 4),
      outputRange: Array.from({ length: 4 * steps + 1 }, (_, i) => [0, 0.72, 1, 0.72][i % 4]),
      extrapolate: 'clamp',
    });
  const layer = (
    <View
      ref={layerRef}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={target ? StyleSheet.absoluteFill : styles.layer}
      testID="move-motion"
    >
      {motion.taken.map(({ at, piece }, i) => {
        const exit = motion.exits[i];
        const translateX = Animated.multiply(exit, target ? target.x - at.x : captureExit(at.x, p.width, size));
        const arc = target ? -size * 0.22 : at.y < size / 2 ? size * 0.4 : -size * 0.4;
        const dy = target ? target.y - at.y : arc * 0.6;
        const translateY = exit.interpolate({
          inputRange: [0, 0.25, 0.5, 0.75, 1],
          outputRange: [0, dy * 0.25 + arc * 0.75, dy * 0.5 + arc, dy * 0.75 + arc * 0.75, dy],
        });
        const scale = exit.interpolate({
          inputRange: [0, 0.2, 0.55, 1],
          outputRange: [1, 1.03, target ? 0.68 : 0.88, target ? 0.27 : 0.72],
        });
        const opacity = target ? exit.interpolate({ inputRange: [0, 0.96, 1], outputRange: [1, 1, 0] }) : 1;
        return (
          <Animated.View
            key={i}
            style={[styles.cell, box, { left: at.x, top: at.y, opacity, transform: [{ translateX }, { translateY }, { scale }] }]}
          >
            {target && (
              <Animated.View
                style={[
                  styles.backing,
                  { borderRadius: size, opacity: exit.interpolate({ inputRange: [0, 0.65, 0.88, 1], outputRange: [0, 0, 0.75, 0.75] }) },
                ]}
              />
            )}
            {p.draw(piece)}
          </Animated.View>
        );
      })}
      {steps > 0 && (
        <>
          {companion && (
            <Animated.View
              style={[
                styles.cell,
                box,
                {
                  transform: [
                    { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [companion.from.x, companion.to.x] }) },
                    { translateY: companion.from.y },
                  ],
                },
              ]}
            >
              {p.draw(companion.piece)}
            </Animated.View>
          )}
          <Animated.View style={[styles.cell, box, { transform: [{ translateX: along('x') }, { translateY: along('y') }] }]}>
            {lift ? (
              <>
                <Animated.View testID="move-jump" style={[styles.shadow, { opacity: lift, borderRadius: size }]} />
                <Animated.View
                  style={[
                    styles.cell,
                    box,
                    {
                      transform: [
                        { translateY: Animated.multiply(lift, -size * 0.14) },
                        { scale: Animated.add(1, Animated.multiply(lift, 0.05)) },
                      ],
                    },
                  ]}
                >
                  {p.draw(motion.mover)}
                </Animated.View>
              </>
            ) : (
              p.draw(motion.mover)
            )}
          </Animated.View>
        </>
      )}
    </View>
  );
  const hidden = steps ? [motion.landing] : [];
  if (companion) hidden.push(companion.landing);
  return { hidden, layer, still, progress };
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  backing: { ...StyleSheet.absoluteFill, backgroundColor: '#FFE0A6' },
  shadow: { position: 'absolute', top: '48%', width: '66%', height: '39%', backgroundColor: 'rgba(38, 17, 4, 0.22)' },
  cell: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
