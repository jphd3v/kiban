import { memo, useEffect, useRef, useState } from 'react';
import { GestureResponderEvent, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { Wood } from '../../ui/Wood';
import { haptic } from '../../ui/haptics';
import { t, type Language } from '../../ui/i18n';
import { useReduceMotion } from '../../ui/motion';
import { SetDown } from '../../ui/SetDown';
import { Stone } from '../../ui/Stone';
import { colors } from '../../ui/theme';
import { BLACK, EMPTY, SIZE, pointName, type Color, type GameState } from './rules/rules';

/** Distance from the outer grid line to the board's edge, in cells. */
const MARGIN = 0.7;
/** Without dragging, how long a finger rests before the stone it would place shows. */
const AIM_REST_MS = 180;
const STAR_LINES = [3, 7, 11];

/**
 * The board. It is the only touch responder, and a stone goes where the finger lifts; a finger that
 * slides or rests shows the stone first. Positions come from page coordinates, because on Android
 * `locationX/Y` is relative to whichever view is under the finger. The per-point views exist for
 * screen readers (the `activate` action) and tests, and take no touches.
 */
export const Board = memo(function Board({
  game,
  width,
  aimColor,
  looking,
  onTap,
}: {
  game: GameState;
  width: number;
  /** The colour a tap places, or null while the player can't place one. */
  aimColor: Color | null;
  looking: boolean;
  /** The language the point labels are read in: the board is memoised, so a change must redraw it. */
  language: Language;
  onTap: (point: number) => void;
}) {
  const still = useReduceMotion();
  const cell = width / (SIZE - 1 + 2 * MARGIN);
  const at = (i: number) => cell * (MARGIN + i);
  const stoneSize = cell * 0.94;

  const boardRef = useRef<View>(null);
  const page = useRef({ x: 0, y: 0 });
  const measure = (then?: () => void) =>
    boardRef.current?.measure((_x, _y, _w, _h, px, py) => {
      page.current = { x: px, y: py };
      then?.();
    });
  const pointAt = (e: GestureResponderEvent): number | null => {
    const fx = (e.nativeEvent.pageX - page.current.x) / cell - MARGIN;
    const fy = (e.nativeEvent.pageY - page.current.y) / cell - MARGIN;
    const c = Math.round(fx);
    const r = Math.round(fy);
    if (c < 0 || r < 0 || c >= SIZE || r >= SIZE || Math.abs(fx - c) > 0.6 || Math.abs(fy - r) > 0.6) return null;
    return r * SIZE + c;
  };

  const [aim, setAim] = useState<number | null>(null);
  const finger = useRef<{ start: number | null; at: number | null; aiming: boolean }>({ start: null, at: null, aiming: false });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const aimAt = (p: number | null) => {
    setAim(p);
    if (p !== null && game.board[p] === EMPTY) void haptic('tick');
  };
  const follow = (p: number | null) => {
    const f = finger.current;
    if (p === f.at) return;
    f.at = p;
    if (!f.aiming && p !== f.start) {
      clearTimeout(timer.current);
      f.aiming = true;
    }
    if (f.aiming) aimAt(p);
  };
  const stop = () => {
    clearTimeout(timer.current);
    finger.current = { start: null, at: null, aiming: false };
    setAim(null);
  };

  const last = game.moves.at(-1);
  const lastPoint = last?.kind === 'play' ? last.point : null;
  const five = game.five;
  const start = five && Math.min(...five);
  const end = five && Math.max(...five);
  const shownAim = aimColor && aim !== null && game.board[aim] === EMPTY ? aim : null;

  return (
    <View
      ref={boardRef}
      testID="gomoku-board"
      style={{ width, height: width }}
      onLayout={() => measure()}
      onStartShouldSetResponder={() => looking || !!aimColor}
      onResponderGrant={(e) => {
        const { pageX, pageY } = e.nativeEvent;
        const landed = pointAt(e);
        finger.current = { start: landed, at: landed, aiming: false };
        timer.current = setTimeout(() => {
          finger.current.aiming = true;
          if (aimColor) aimAt(finger.current.at);
        }, AIM_REST_MS);
        // The layout may have moved since it was measured.
        measure(() => {
          const p = pointAt({ nativeEvent: { pageX, pageY } } as GestureResponderEvent);
          finger.current.start = finger.current.at = p;
        });
      }}
      onResponderMove={(e) => aimColor && follow(pointAt(e))}
      onResponderTerminationRequest={() => !finger.current.aiming}
      onResponderRelease={(e) => {
        const p = pointAt(e) ?? aim;
        stop();
        if (p !== null && (looking || aimColor)) onTap(p);
      }}
      onResponderTerminate={stop}
    >
      <Svg width={width} height={width} pointerEvents="none">
        <Wood width={width} height={width} />
        {Array.from({ length: SIZE }, (_, i) => (
          <Line key={`h${i}`} x1={at(0)} y1={at(i)} x2={at(SIZE - 1)} y2={at(i)} stroke={colors.grid} strokeWidth={1} />
        ))}
        {Array.from({ length: SIZE }, (_, i) => (
          <Line key={`v${i}`} x1={at(i)} y1={at(0)} x2={at(i)} y2={at(SIZE - 1)} stroke={colors.grid} strokeWidth={1} />
        ))}
        {STAR_LINES.flatMap((r) =>
          STAR_LINES.map((c) => <Circle key={`s${r}-${c}`} cx={at(c)} cy={at(r)} r={cell * 0.1} fill={colors.grid} />),
        )}
      </Svg>
      {game.board.map((cellValue, p) => {
        const x = at(p % SIZE) - cell / 2;
        const y = at(Math.floor(p / SIZE)) - cell / 2;
        const color = cellValue === EMPTY ? null : cellValue === BLACK ? 'black' : 'white';
        const name = pointName(p);
        return (
          <View
            key={p}
            testID={`pt-${name}`}
            pointerEvents="none"
            accessible
            accessibilityLabel={[
              name,
              color === 'black' ? t('black stone') : color === 'white' ? t('white stone') : t('empty'),
              p === lastPoint ? t('last move') : null,
              five?.includes(p) ? t('winning five') : null,
            ]
              .filter(Boolean)
              .join(', ')}
            accessibilityActions={[{ name: 'activate' }]}
            onAccessibilityAction={(e) => e.nativeEvent.actionName === 'activate' && (looking || aimColor) && onTap(p)}
            style={[styles.point, { left: x, top: y, width: cell, height: cell }]}
          >
            {color && (
              <SetDown play={p === lastPoint && !still} size={stoneSize}>
                <Stone color={color} size={stoneSize} marked={p === lastPoint && !five} />
              </SetDown>
            )}
            {!color && p === shownAim && <Stone color={aimColor!} size={stoneSize} faded />}
          </View>
        );
      })}
      {start !== undefined && end !== undefined && (
        <Svg width={width} height={width} style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
          <Line
            x1={at(start % SIZE)}
            y1={at(Math.floor(start / SIZE))}
            x2={at(end % SIZE)}
            y2={at(Math.floor(end / SIZE))}
            stroke={game.board[start] === BLACK ? colors.accent : colors.woodEdge}
            strokeWidth={cell * 0.12}
            strokeLinecap="round"
          />
        </Svg>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  point: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
