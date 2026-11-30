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
      'The pieces stand on the dark squares and always move diagonally. Black moves first, then each player in turn moves one piece. Tap a piece to see where it can go.',
    ),
  },
  {
    icon: 'arrow-up-outline',
    title: phrase('Moving'),
    body: phrase('A piece moves one square diagonally forward, toward the other player’s side, onto an empty square.'),
  },
  {
    icon: 'remove-circle-outline',
    title: phrase('Jumping'),
    body: phrase(
      'When one of the other player’s pieces is diagonally next to yours, with an empty square right behind it, you can jump over it onto that square. The piece you jump over is taken off the board.',
    ),
  },
  {
    icon: 'alert-circle-outline',
    title: phrase('You must jump'),
    body: phrase(
      'If you can jump, you must, but when there are several jumps you may choose which one. The pieces that can jump have a ring around them.',
    ),
  },
  {
    icon: 'git-commit-outline',
    title: phrase('Jumping again'),
    body: phrase(
      'If the piece that jumped can jump again from where it landed, it must keep jumping in the same turn. Tap each square it lands on; when there is only one way on, it goes by itself. Tap the piece to start the turn again.',
    ),
  },
  {
    icon: 'ribbon-outline',
    title: phrase('Kings'),
    body: phrase(
      'A piece that reaches the far side becomes a king and gets a crown. A king moves and jumps diagonally backward as well as forward, still one square at a time. A piece that becomes a king while jumping stops there.',
    ),
  },
  {
    icon: 'trophy-outline',
    title: phrase('Winning'),
    body: phrase('You win when the other player has no pieces left, or none that can move.'),
  },
  {
    icon: 'hourglass-outline',
    title: phrase('A draw'),
    body: phrase(
      'The game is a draw when the same position comes a third time with the same player to move, or after 40 moves each with no jump and no piece other than a king moved.',
    ),
  },
];

export function RulesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} title={t('Rules')} onClose={onClose} testID="checkers-help">
      {STEPS.map((step, i) => (
        <View key={step.title} style={styles.step}>
          <Ionicons name={step.icon} size={30} color={colors.accent} />
          <View style={styles.text}>
            <Text style={styles.title}>{`${i + 1}. ${t(step.title)}`}</Text>
            <Text style={styles.body}>{t(step.body)}</Text>
          </View>
        </View>
      ))}
      <Button label={t('Got it')} testID="checkers-close-help" variant="primary" onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', marginBottom: 16 },
  text: { flex: 1, gap: 4 },
  title: { fontFamily: fonts.bold, fontSize: 17, color: colors.text },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: colors.textMuted },
});
