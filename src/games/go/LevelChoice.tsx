import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Level, LEVELS } from '../../go/rating';
import { levelText } from './copy';
import { colors, fonts, radius } from '../../ui/theme';

/** The levels a player can describe themselves with, weakest first. */
export function LevelChoice(p: { level: Level | null; onChoose: (l: Level) => void; testID: string }) {
  return (
    <View style={styles.column} accessibilityRole="radiogroup">
      {LEVELS.map((l) => {
        const chosen = l === p.level;
        return (
          <Pressable
            key={l}
            testID={`${p.testID}-${l}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: chosen }}
            accessibilityLabel={levelText(l)}
            onPress={() => p.onChoose(l)}
            style={({ pressed }) => [styles.levelRow, chosen && styles.levelRowChosen, pressed && styles.pressed]}
          >
            <Ionicons name={chosen ? 'radio-button-on' : 'radio-button-off'} size={20} color={chosen ? colors.accent : colors.textMuted} />
            <Text style={[styles.levelText, chosen && styles.levelTextChosen]}>{levelText(l)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { gap: 14 },
  levelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
  },
  levelRowChosen: { backgroundColor: colors.accentSoft },
  levelText: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.textMuted },
  levelTextChosen: { fontFamily: fonts.bold, color: colors.text },
  pressed: { opacity: 0.7 },
});
