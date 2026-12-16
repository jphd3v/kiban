import { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Line, RadialGradient, Rect, Stop } from 'react-native-svg';
import { phrase, t, type Language } from '../../ui/i18n';
import { SetDown } from '../../ui/SetDown';
import { DiscView } from './DiscView';
import { EMPTY, SQUARES, colOf, colorOf, rowOf, squareName, type Color, type Disc } from './rules/rules';

/** What the board marks besides the discs. */
export interface BoardMarks {
  /** The squares the player to move may play on, dotted in their colour. */
  legal: readonly number[];
  /** Whose dots they are. */
  toPlay: Color;
  /** The square of the last disc played. */
  last: number | null;
}

const LINE = '#15452F';
/** A disc turning over: it narrows to an edge, changes colour there, and widens again. */
export const FLIP_MS = 220;
/** A flipped disc one square further from the disc played starts turning this much later. */
const RIPPLE_MS = 52;

export const flipDelay = (last: number, s: number) =>
  100 + (Math.max(Math.abs(rowOf(s) - rowOf(last)), Math.abs(colOf(s) - colOf(last))) - 1) * RIPPLE_MS;

const DISC_NAMES = { black: phrase('black disc'), white: phrase('white disc') };

/**
 * A square's disc. When its colour changes it turns over, starting `delay` after the change, so the
 * discs a move flips turn one after another outward from it; the placed disc lands first. The turn is
 * one animation from start to end, the old and new colours stacked and swapped at the edge, so
 * nothing re-renders partway; and only a turn still running is stopped, because `stop` stops every
 * animation on the value.
 */
function SquareDisc({ color, size, delay, still, placed }: { color: Color; size: number; delay: number; still: boolean; placed: boolean }) {
  const [from, setFrom] = useState(color);
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (from === color) return;
    if (still) {
      setFrom(color);
      return;
    }
    let running = true;
    turn.setValue(0);
    const animation = Animated.timing(turn, { toValue: 1, duration: FLIP_MS, delay, easing: Easing.linear, useNativeDriver: true });
    animation.start(({ finished }) => {
      running = false;
      if (finished) setFrom(color);
    });
    return () => {
      if (running) turn.stopAnimation();
    };
  }, [color, from, delay, still, turn]);
  if (from === color || still) {
    const disc = <DiscView color={color} size={size} marked={placed} />;
    return (
      <SetDown play={placed && !still} size={size}>
        {disc}
      </SetDown>
    );
  }
  const width = turn.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [1, 0.76, 0.09, 0.76, 1] });
  const lift = turn.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -size * 0.09, 0] });
  const before = turn.interpolate({ inputRange: [0, 0.5, 0.501, 1], outputRange: [1, 1, 0, 0] });
  const after = turn.interpolate({ inputRange: [0, 0.5, 0.501, 1], outputRange: [0, 0, 1, 1] });
  return (
    <Animated.View style={{ transform: [{ translateY: lift }, { scaleX: width }] }}>
      <Animated.View style={{ opacity: before }}>
        <DiscView color={from} size={size} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: after }]}>
        <DiscView color={color} size={size} />
      </Animated.View>
    </Animated.View>
  );
}

/**
 * The board, a1 at the top left as game records have it, for both players. It is the only touch
 * responder; a tap goes to the square under the finger where it lifts, found from page coordinates,
 * because on Android `locationX/Y` is relative to whichever view is under the finger. The per-square
 * views exist for screen readers and tests.
 */
export const Board = memo(function Board({
  board,
  width,
  marks,
  enabled,
  still,
  onTap,
}: {
  board: readonly Disc[];
  width: number;
  marks: BoardMarks;
  /** Whether a tap does anything: the player is to move. */
  enabled: boolean;
  /** No turning discs: the phone asks for less motion. */
  still: boolean;
  /** The language the squares are read in: the board is memoised, so a change must redraw it. */
  language: Language;
  onTap: (square: number) => void;
}) {
  const step = width / 8;

  const boardRef = useRef<View>(null);
  const page = useRef({ x: 0, y: 0 });
  const measure = () =>
    boardRef.current?.measure((_x, _y, _w, _h, px, py) => {
      page.current = { x: px, y: py };
    });
  const squareAt = (pageX: number, pageY: number): number | null => {
    const column = Math.floor((pageX - page.current.x) / step);
    const row = Math.floor((pageY - page.current.y) / step);
    return column < 0 || column > 7 || row < 0 || row > 7 ? null : row * 8 + column;
  };

  const legal = new Set(marks.legal);
  const squares = [...Array(SQUARES).keys()];
  const lines = [...Array(9).keys()];
  const delayOf = (s: number) => (marks.last === null || marks.last === s ? 0 : flipDelay(marks.last, s));
  const dot = marks.toPlay === 'black' ? styles.dotBlack : styles.dotWhite;

  return (
    <View
      ref={boardRef}
      testID="reversi-board"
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
      <Svg width={width} height={width} pointerEvents="none">
        <Defs>
          <RadialGradient id="felt" cx="42%" cy="34%" r="80%">
            <Stop offset="0" stopColor="#438F61" />
            <Stop offset="0.78" stopColor="#286B49" />
            <Stop offset="1" stopColor="#205537" />
          </RadialGradient>
        </Defs>
        <Rect width={width} height={width} fill="url(#felt)" />
        <Rect x={2} y={2} width={width - 4} height={width - 4} fill="none" stroke="#BADCA0" strokeOpacity={0.45} />
        {lines.map((i) => (
          <Line key={`h${i}`} x1={0} y1={i * step} x2={width} y2={i * step} stroke={LINE} strokeWidth={i % 8 === 0 ? 3 : 1.5} />
        ))}
        {lines.map((i) => (
          <Line key={`v${i}`} x1={i * step} y1={0} x2={i * step} y2={width} stroke={LINE} strokeWidth={i % 8 === 0 ? 3 : 1.5} />
        ))}
        {[2, 6].flatMap((x) => [2, 6].map((y) => <Circle key={`${x}${y}`} cx={x * step} cy={y * step} r={step * 0.07} fill={LINE} />))}
      </Svg>
      {squares.map((s) => {
        const disc = board[s];
        const color = colorOf(disc);
        const name = squareName(s);
        const notes = [
          disc === EMPTY ? t('empty') : t(DISC_NAMES[color!]),
          legal.has(s) ? t('can play here') : null,
          s === marks.last ? t('last move') : null,
        ].filter(Boolean);
        return (
          <View
            key={s}
            testID={`sq-${name}`}
            pointerEvents="none"
            accessible
            accessibilityLabel={[name, ...notes].join(', ')}
            accessibilityActions={[{ name: 'activate' }]}
            onAccessibilityAction={(e) => e.nativeEvent.actionName === 'activate' && enabled && onTap(s)}
            style={[styles.square, { left: colOf(s) * step, top: rowOf(s) * step, width: step, height: step }]}
          >
            {color && <SquareDisc color={color} size={step * 0.96} delay={delayOf(s)} still={still} placed={s === marks.last} />}
            {legal.has(s) && <View style={[dot, { width: step * 0.26, height: step * 0.26, borderRadius: step * 0.13 }]} />}
          </View>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  square: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  dotBlack: { position: 'absolute', backgroundColor: '#191715', borderWidth: 1.5, borderColor: '#FFF0CB' },
  dotWhite: { position: 'absolute', backgroundColor: '#FFF4D9', borderWidth: 1.5, borderColor: '#211C15' },
});
