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
    title: phrase('The pieces'),
    body: phrase(
      'White moves first, then each player in turn moves one piece. Each has a king, a queen, two rooks, two bishops, two knights and eight pawns. Tap a piece to see where it can go.',
    ),
  },
  {
    icon: 'move-outline',
    title: phrase('How they move'),
    body: phrase(
      'A rook moves along rows and columns, a bishop along diagonals, and a queen both ways, as far as the squares are free. A knight jumps in an L, two squares one way and one to the side. A king moves one square any way.',
    ),
  },
  {
    icon: 'remove-circle-outline',
    title: phrase('Taking'),
    body: phrase('Move onto one of the other player’s pieces to take it off the board.'),
  },
  {
    icon: 'arrow-up-outline',
    title: phrase('Pawns'),
    body: phrase(
      'A pawn moves one square straight ahead, or two from where it starts, and takes one square diagonally ahead. A pawn that reaches the far row becomes a queen, rook, bishop or knight: you choose.',
    ),
  },
  {
    icon: 'warning-outline',
    title: phrase('Check and checkmate'),
    body: phrase(
      'A king that could be taken is in check, and its player must save it at once. The board lets you make only moves that leave your king safe. Checkmate is check with no way out, and wins the game.',
    ),
  },
  {
    icon: 'swap-horizontal-outline',
    title: phrase('Castling'),
    body: phrase(
      'Once a game, the king may move two squares toward a rook, and the rook jumps over it. Neither may have moved before, the squares between must be empty, and the king may not be in check or cross a square that is attacked.',
    ),
  },
  {
    icon: 'return-down-forward-outline',
    title: phrase('En passant'),
    body: phrase(
      'When a pawn moves two squares and lands beside one of your pawns, your pawn may take it as if it had moved only one. Only on the very next move.',
    ),
  },
  {
    icon: 'hourglass-outline',
    title: phrase('A draw'),
    body: phrase(
      'The game is a draw when the player to move has no move but is not in check, when neither side has enough pieces left to checkmate, when the same position comes a third time, or after 50 moves each with no piece taken and no pawn moved.',
    ),
  },
];

export function RulesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} title={t('Rules')} onClose={onClose} testID="chess-help">
      {STEPS.map((step, i) => (
        <View key={step.title} style={styles.step}>
          <Ionicons name={step.icon} size={30} color={colors.accent} />
          <View style={styles.text}>
            <Text style={styles.title}>{`${i + 1}. ${t(step.title)}`}</Text>
            <Text style={styles.body}>{t(step.body)}</Text>
          </View>
        </View>
      ))}
      <Button label={t('Got it')} testID="chess-close-help" variant="primary" onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', marginBottom: 16 },
  text: { flex: 1, gap: 4 },
  title: { fontFamily: fonts.bold, fontSize: 17, color: colors.text },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: colors.textMuted },
});
