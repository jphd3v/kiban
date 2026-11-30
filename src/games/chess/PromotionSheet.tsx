import { Pressable, StyleSheet, Text, View } from 'react-native';
import { phrase, t } from '../../ui/i18n';
import { Sheet } from '../../ui/Sheet';
import { colors, fonts, radius } from '../../ui/theme';
import { PieceView } from './PieceView';
import { BISHOP, BLACK, KNIGHT, QUEEN, ROOK, type Color, type Promotion } from './rules/rules';

const CHOICES: readonly { promotion: Promotion; kind: number; name: string }[] = [
  { promotion: 'q', kind: QUEEN, name: phrase('Queen') },
  { promotion: 'r', kind: ROOK, name: phrase('Rook') },
  { promotion: 'b', kind: BISHOP, name: phrase('Bishop') },
  { promotion: 'n', kind: KNIGHT, name: phrase('Knight') },
];

/** What a pawn on the far row becomes. Closing it takes the move back. */
export function PromotionSheet({
  color,
  onChoose,
  onClose,
}: {
  /** The player promoting, or null while no pawn waits. */
  color: Color | null;
  onChoose: (p: Promotion) => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible={color !== null} title={t('Your pawn becomes…')} onClose={onClose} testID="chess-promotion">
      <View style={styles.row}>
        {CHOICES.map((c) => (
          <Pressable
            key={c.promotion}
            style={styles.choice}
            accessibilityRole="button"
            accessibilityLabel={t(c.name)}
            testID={`chess-promote-${c.promotion}`}
            onPress={() => onChoose(c.promotion)}
          >
            <PieceView piece={c.kind | (color === 'black' ? BLACK : 0)} size={56} />
            <Text style={styles.name}>{t(c.name)}</Text>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginBottom: 16 },
  choice: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.woodLight,
  },
  name: { fontFamily: fonts.semibold, fontSize: 14, color: colors.accentInk },
});
