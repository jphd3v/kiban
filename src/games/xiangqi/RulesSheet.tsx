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
      'Pieces stand on the points where lines cross, not in squares. A river runs across the middle, and each side has a palace: the square of nine points with the cross in it. Red moves first, then each player in turn moves one piece. Tap a piece to see where it can go.',
    ),
  },
  {
    icon: 'shield-outline',
    title: phrase('The general and the advisors'),
    body: phrase(
      'The general (a crown) moves one point along a line, and the advisors (shields) one point diagonally. All three stay inside their palace. The two generals may never face each other on the same line with nothing between them.',
    ),
  },
  {
    icon: 'leaf-outline',
    title: phrase('The elephants'),
    body: phrase(
      'An elephant moves exactly two points diagonally. It cannot jump over a piece in the middle, and it never crosses the river.',
    ),
  },
  {
    icon: 'move-outline',
    title: phrase('The horses'),
    body: phrase(
      'A horse moves one point along a line, then one point diagonally outward. A piece on the point next to it, in the direction it is going, blocks that move.',
    ),
  },
  {
    icon: 'car-outline',
    title: phrase('The chariots and the cannons'),
    body: phrase(
      'A chariot moves along a line as far as the points are free. A cannon moves the same way, but to take a piece it must jump over exactly one piece, of either side, on the way.',
    ),
  },
  {
    icon: 'arrow-up-outline',
    title: phrase('The soldiers'),
    body: phrase(
      'A soldier moves one point straight ahead. Once it has crossed the river, it may also move one point sideways. It never moves back.',
    ),
  },
  {
    icon: 'remove-circle-outline',
    title: phrase('Taking'),
    body: phrase('Move onto one of the other player’s pieces to take it off the board.'),
  },
  {
    icon: 'warning-outline',
    title: phrase('Check and winning'),
    body: phrase(
      'A general that could be taken is in check, and its player must save it at once. The board lets you make only moves that leave your general safe. You win when the other player has no move left, in check or not.',
    ),
  },
  {
    icon: 'repeat-outline',
    title: phrase('Repeating'),
    body: phrase(
      'When the same position comes a third time, a player who gave check with every move since it first came loses. Otherwise the game is a draw.',
    ),
  },
  {
    icon: 'hourglass-outline',
    title: phrase('A draw'),
    body: phrase(
      'The game is also a draw after 60 moves each with no piece taken, or when neither side has a chariot, horse, cannon or soldier left.',
    ),
  },
  {
    icon: 'language-outline',
    title: phrase('Pictures or characters'),
    body: phrase('In Settings, you can show the traditional Chinese characters on the pieces instead of pictures.'),
  },
];

export function RulesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} title={t('Rules')} onClose={onClose} testID="xiangqi-help">
      {STEPS.map((step, i) => (
        <View key={step.title} style={styles.step}>
          <Ionicons name={step.icon} size={30} color={colors.accent} />
          <View style={styles.text}>
            <Text style={styles.title}>{`${i + 1}. ${t(step.title)}`}</Text>
            <Text style={styles.body}>{t(step.body)}</Text>
          </View>
        </View>
      ))}
      <Button label={t('Got it')} testID="xiangqi-close-help" variant="primary" onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', marginBottom: 16 },
  text: { flex: 1, gap: 4 },
  title: { fontFamily: fonts.bold, fontSize: 17, color: colors.text },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: colors.textMuted },
});
