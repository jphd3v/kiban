import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../../ui/Buttons';
import { phrase, t } from '../../ui/i18n';
import { Sheet } from '../../ui/Sheet';
import { colors, fonts } from '../../ui/theme';

const STEPS: readonly { icon: ComponentProps<typeof Ionicons>['name']; title: string; body: string }[] = [
  {
    icon: 'swap-horizontal-outline',
    title: phrase('Take turns'),
    body: phrase('Black plays first. Then each player in turn puts one stone on any empty point.'),
  },
  {
    icon: 'trophy-outline',
    title: phrase('Five in a row'),
    body: phrase('The first to make an unbroken line of five or more stones wins: across, down or diagonally.'),
  },
  {
    icon: 'hand-left-outline',
    title: phrase('Block the other player'),
    body: phrase('Watch the other player’s lines. A row of three or four with room at both ends needs blocking before it grows to five.'),
  },
  {
    icon: 'grid-outline',
    title: phrase('A full board'),
    body: phrase('If the board fills up and nobody has five, the game is a draw.'),
  },
];

export function RulesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} title={t('Rules')} onClose={onClose} testID="gomoku-help">
      {STEPS.map((step, i) => (
        <View key={step.title} style={styles.step}>
          <Ionicons name={step.icon} size={30} color={colors.accent} />
          <View style={styles.text}>
            <Text style={styles.title}>{`${i + 1}. ${t(step.title)}`}</Text>
            <Text style={styles.body}>{t(step.body)}</Text>
          </View>
        </View>
      ))}
      <Button label={t('Got it')} testID="gomoku-close-help" variant="primary" onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', marginBottom: 16 },
  text: { flex: 1, gap: 4 },
  title: { fontFamily: fonts.bold, fontSize: 17, color: colors.text },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: colors.textMuted },
});
