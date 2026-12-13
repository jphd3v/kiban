import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text } from 'react-native';
import { t } from './i18n';
import { colors, fonts } from './theme';

/** Coordinates stay beside the player who moved, even after the pieces have come to rest. */
export function LastMove({ id, text, replay }: { id: string; text: string; replay?: () => void }) {
  const label = `${replay ? t('Replay last move') : t('Last move')}, ${text}`;
  if (!replay)
    return (
      <Text
        testID={`${id}-last-move`}
        accessibilityLabel={label}
        accessibilityLiveRegion="polite"
        style={[styles.notation, styles.plain]}
        numberOfLines={1}
        ellipsizeMode="middle"
      >
        {text}
      </Text>
    );
  return (
    <Pressable
      testID={`${id}-last-move`}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      onPress={replay}
      style={({ pressed }) => [styles.move, styles.replay, pressed && styles.pressed]}
    >
      <Ionicons name="refresh" size={17} color={colors.accent} />
      <Text style={styles.notation} numberOfLines={1} ellipsizeMode="middle">
        {text}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  plain: { maxWidth: '40%', color: colors.textMuted },
  move: { maxWidth: '40%', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
  replay: { paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.surfaceRaised },
  notation: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.text, fontVariant: ['tabular-nums'] },
});
