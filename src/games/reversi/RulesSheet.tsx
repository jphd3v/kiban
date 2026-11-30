import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../../ui/Buttons';
import { phrase, t } from '../../ui/i18n';
import { Sheet } from '../../ui/Sheet';
import { colors, fonts } from '../../ui/theme';

const STEPS: readonly { icon: ComponentProps<typeof Ionicons>['name']; title: string; body: string }[] = [
  {
    icon: 'grid-outline',
    title: phrase('The board'),
    body: phrase(
      'The game starts with four discs in the middle, two black and two white. Black moves first, then each player in turn puts one disc of their colour on an empty square.',
    ),
  },
  {
    icon: 'swap-horizontal-outline',
    title: phrase('Turning discs over'),
    body: phrase(
      'Your disc must close in a straight row of the other player’s discs, with one of your discs at the other end: across, up and down, or diagonally. Every disc you close in turns over to your colour, in every row at once. The squares where you can play have a dot.',
    ),
  },
  {
    icon: 'play-skip-forward-outline',
    title: phrase('Passing'),
    body: phrase(
      'If you have no square to play on, you pass and the other player moves again. The app passes for you, and only when you have no move.',
    ),
  },
  {
    icon: 'trophy-outline',
    title: phrase('Winning'),
    body: phrase(
      'The game ends when neither player can move, usually when the board is full. Whoever has more discs wins, and any empty squares count for the winner. The same number of discs is a draw.',
    ),
  },
];

export function RulesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} title={t('Rules')} onClose={onClose} testID="reversi-help">
      {STEPS.map((step, i) => (
        <View key={step.title} style={styles.step}>
          <Ionicons name={step.icon} size={30} color={colors.accent} />
          <View style={styles.text}>
            <Text style={styles.title}>{`${i + 1}. ${t(step.title)}`}</Text>
            <Text style={styles.body}>{t(step.body)}</Text>
          </View>
        </View>
      ))}
      <Button label={t('Got it')} testID="reversi-close-help" variant="primary" onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', marginBottom: 16 },
  text: { flex: 1, gap: 4 },
  title: { fontFamily: fonts.bold, fontSize: 17, color: colors.text },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: colors.textMuted },
});
