import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../../ui/Buttons';
import { phrase, t } from '../../ui/i18n';
import { Sheet } from '../../ui/Sheet';
import { colors, fonts } from '../../ui/theme';
import { QUIET_LIMIT } from './rules/rules';

const STEPS: readonly { icon: ComponentProps<typeof Ionicons>['name']; title: string; body: string }[] = [
  {
    icon: 'add-circle-outline',
    title: phrase('Place your pieces'),
    body: phrase('White starts. Each player in turn puts one of their nine pieces on any empty point.'),
  },
  {
    icon: 'remove-circle-outline',
    title: phrase('Make a mill'),
    body: phrase(
      'Three of your pieces in a row along a line make a mill. Each time you make one, take one of the other player’s pieces. Pieces in a mill are safe, unless all of them are.',
    ),
  },
  {
    icon: 'swap-horizontal-outline',
    title: phrase('Move'),
    body: phrase(
      'When all pieces are placed, move one piece in turn along a line to an empty point next to it. Moving a piece out of a mill and back makes the mill again.',
    ),
  },
  {
    icon: 'paper-plane-outline',
    title: phrase('Fly'),
    body: phrase('With only three pieces left, you may move a piece to any empty point.'),
  },
  {
    icon: 'trophy-outline',
    title: phrase('Win'),
    body: phrase('You win when the other player has only two pieces left, or none of their pieces can move.'),
  },
  {
    icon: 'hourglass-outline',
    title: phrase('A draw'),
    body: phrase('If {n} moves pass without a mill after all pieces are placed, the game is a draw.'),
  },
];

export function RulesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} title={t('Rules')} onClose={onClose} testID="mill-help">
      {STEPS.map((step, i) => (
        <View key={step.title} style={styles.step}>
          <Ionicons name={step.icon} size={30} color={colors.accent} />
          <View style={styles.text}>
            <Text style={styles.title}>{`${i + 1}. ${t(step.title)}`}</Text>
            <Text style={styles.body}>{t(step.body, { n: QUIET_LIMIT })}</Text>
          </View>
        </View>
      ))}
      <Button label={t('Got it')} testID="mill-close-help" variant="primary" onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', marginBottom: 16 },
  text: { flex: 1, gap: 4 },
  title: { fontFamily: fonts.bold, fontSize: 17, color: colors.text },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: colors.textMuted },
});
