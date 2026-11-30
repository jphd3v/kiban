import { StyleSheet, View } from 'react-native';

export function MoveTarget({ step, capture = false }: { step: number; capture?: boolean }) {
  const size = step * (capture ? 0.97 : 0.3);
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={[styles.rim, { width: size, height: size, borderRadius: size / 2 }, !capture && styles.dot]}
    >
      {capture && <View style={[styles.capture, { borderRadius: size / 2 }]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  rim: { position: 'absolute', borderWidth: 1.5, borderColor: '#FFF0CB' },
  dot: { backgroundColor: '#39482D' },
  capture: { flex: 1, borderWidth: 2.5, borderColor: '#39482D' },
});
