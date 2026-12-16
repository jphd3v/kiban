import { ComponentType, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { build, versionLabel } from '../config';
import { t } from '../ui/i18n';
import { useReduceMotion } from '../ui/motion';
import { seeded } from '../ui/sketch';
import { colors, fonts } from '../ui/theme';

/** How long the splash stays when the app opens, unless tapped away. */
export const INTRO_MS = 340;
/** The pictures' flight into the Games screen's rows, from the first leaving to the last landing. */
const FLY_MS = 480;
/** How much later each picture leaves than the one before, as a share of the flight. */
const STAGGER = 0.07;
/** How long to wait for the rows to report where they are before closing without a flight. */
const LOCATE_MS = 80;

/** A game as the splash shows it. */
export interface SplashGame {
  id: string;
  Emblem?: ComponentType<{ size: number }>;
}

/** A square on screen by its centre and side. */
interface Place {
  x: number;
  y: number;
  size: number;
}

/** Where each picture lies on the splash: two to a row, every other row shifted, each turned a little. */
export function scatter(count: number, width: number, top: number, bottom: number): (Place & { rotate: number })[] {
  const random = seeded(count * 101 + 7);
  const columns = count > 3 ? 2 : 1;
  const rows = Math.ceil(count / columns);
  const cellWidth = width / columns;
  const cellHeight = (bottom - top) / rows;
  const size = Math.max(40, Math.min(cellWidth * 0.96, cellHeight * 1.25, 240));
  // A turned scrap reaches past its square; keep it, corners and all, on the screen and below the title.
  const margin = size * 0.62;
  const reach = size * 0.55;
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / columns);
    const alone = count - row * columns === 1;
    const shift = (row % 2 ? 1 : -1) * cellWidth * 0.08;
    return {
      x: alone
        ? width / 2
        : Math.min(width - margin, Math.max(margin, cellWidth * ((i % columns) + 0.5) + shift + (random() - 0.5) * cellWidth * 0.1)),
      y: Math.max(top + reach, top + cellHeight * (row + 0.5) + (random() - 0.5) * cellHeight * 0.16),
      size,
      rotate: (random() - 0.5) * 26,
    };
  });
}

/** Where each of `views` is on screen, or null when any can't say in time. */
function locate(views: (View | null | undefined)[]): Promise<Place[] | null> {
  return new Promise((resolve) => {
    const found: Place[] = [];
    let left = views.length;
    const timer = setTimeout(() => resolve(null), LOCATE_MS);
    const done = (value: Place[] | null) => {
      clearTimeout(timer);
      resolve(value);
    };
    if (!left || views.some((v) => !v)) return done(null);
    views.forEach((v, i) =>
      v!.measureInWindow((x, y, width, height) => {
        if (!width) return done(null);
        found[i] = { x: x + width / 2, y: y + height / 2, size: width };
        if (--left === 0) done(found);
      }),
    );
  });
}

/**
 * The splash that opens the app: its name at the top, the licence line at the bottom, and each game as a sketch
 * scattered between. It leaves at a tap anywhere or after a moment, and the sketches fly into the Games screen's
 * rows (`slots`) while the splash fades, so the player sees which game is which.
 */
export function GamesSplash(p: {
  games: readonly SplashGame[];
  /** The rows' pictures to fly into, by game id; without them the splash simply closes. */
  slots?: ReadonlyMap<string, View | null>;
  onClose: () => void;
  testID: string;
}) {
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const [targets, setTargets] = useState<Place[] | null>(null);
  const flight = useRef(new Animated.Value(0)).current;
  const dismissed = useRef(false);
  const { games, slots, onClose } = p;
  // Just below the title, which takes 102 points from its top.
  const top = insets.top + 140;
  const bottom = screen.height - insets.bottom - 44;
  const places = useMemo(() => scatter(games.length, screen.width, top, bottom), [games.length, screen.width, top, bottom]);

  const dismiss = useCallback(() => {
    if (dismissed.current) return;
    dismissed.current = true;
    flight.stopAnimation();
    onClose();
  }, [flight, onClose]);

  const leave = useCallback(() => {
    if (dismissed.current) return;
    if (reduceMotion || !slots) return dismiss();
    void locate(games.map((g) => slots.get(g.id))).then((found) => {
      if (dismissed.current) return;
      if (!found) return dismiss();
      setTargets(found);
      Animated.timing(flight, { toValue: 1, duration: FLY_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start(
        ({ finished }) => {
          if (finished) dismiss();
        },
      );
    });
  }, [reduceMotion, slots, games, flight, dismiss]);

  useEffect(() => {
    const id = setTimeout(leave, INTRO_MS);
    return () => clearTimeout(id);
  }, [leave]);
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      dismiss();
      return true;
    });
    return () => listener.remove();
  }, [dismiss]);

  const fade = (end: number) => flight.interpolate({ inputRange: [0, end], outputRange: [1, 0], extrapolate: 'clamp' });
  const span = 1 - STAGGER * Math.max(0, games.length - 1);
  return (
    <Pressable
      style={StyleSheet.absoluteFill}
      onPress={dismiss}
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={t('Games')}
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.ground, { opacity: fade(0.6) }]} pointerEvents="none">
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id="splash-glow" cx="50%" cy="12%" r="75%">
              <Stop offset="0" stopColor={colors.accent} stopOpacity={0.16} />
              <Stop offset="1" stopColor={colors.accent} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#splash-glow)" />
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.title, { top: insets.top + 32, opacity: fade(0.3) }]} pointerEvents="none">
        <Text style={styles.name} accessibilityRole="header">
          {build.appName}
        </Text>
        <Text style={styles.mark}>{build.mark}</Text>
      </Animated.View>
      {games.map((g, i) => {
        const place = places[i];
        const target = targets?.[i];
        const start = i * STAGGER;
        const along = (to: number | string, from: number | string) =>
          flight.interpolate({ inputRange: [0, start, start + span, 1], outputRange: [from, from, to, to] as never });
        const transform = target
          ? [
              { translateX: along(target.x - place.x, 0) },
              { translateY: along(target.y - place.y, 0) },
              { rotate: along('0deg', `${place.rotate}deg`) },
              { scale: along(target.size / place.size, 1) },
            ]
          : [{ rotate: `${place.rotate}deg` }];
        return g.Emblem ? (
          <Animated.View
            key={g.id}
            testID={`${p.testID}-${g.id}`}
            pointerEvents="none"
            style={[styles.scrap, { left: place.x - place.size / 2, top: place.y - place.size / 2, transform }]}
          >
            <g.Emblem size={place.size} />
          </Animated.View>
        ) : null;
      })}
      <Animated.View style={[styles.footer, { bottom: insets.bottom + 8, opacity: fade(0.3) }]}>
        <Text style={styles.footerText} testID={`${p.testID}-about`} numberOfLines={1}>
          {`© 2026 JPH · ${versionLabel} · AGPLv3`}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  ground: { backgroundColor: colors.background },
  title: { position: 'absolute', alignSelf: 'center', alignItems: 'center' },
  name: { fontFamily: fonts.title, fontSize: 56, lineHeight: 68, color: colors.text, letterSpacing: 1 },
  mark: { fontFamily: fonts.title, fontSize: 24, lineHeight: 34, color: colors.accent, letterSpacing: 8 },
  scrap: { position: 'absolute' },
  footer: { position: 'absolute', alignSelf: 'center' },
  footerText: { textAlign: 'center', fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, color: colors.textMuted },
});
