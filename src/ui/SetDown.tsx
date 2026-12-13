import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';

/** A piece settles on its first appearance. Moving the last-move mark mustn't restart the drop. */
export function SetDown({ play, size, children }: { play: boolean; size: number; children: ReactNode }) {
  const [progress] = useState(() => (play ? new Animated.Value(0) : null));
  useEffect(() => {
    if (!progress) return;
    const move = Animated.timing(progress, { toValue: 1, duration: 205, easing: Easing.linear, useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [progress]);
  if (!progress || !play) return children;
  const opacity = progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1] });
  const translateY = progress.interpolate({ inputRange: [0, 0.67, 1], outputRange: [-size * 0.21, 0, 0] });
  const scale = progress.interpolate({ inputRange: [0, 0.4, 0.7, 1], outputRange: [1.18, 1.12, 0.96, 1] });
  return (
    <Animated.View style={[styles.center, { width: size, height: size, opacity, transform: [{ translateY }, { scale }] }]}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({ center: { alignItems: 'center', justifyContent: 'center' } });
