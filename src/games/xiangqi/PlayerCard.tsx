import { SeatCard } from '../../ui/SeatCard';
import { PieceView } from './PieceView';
import type { PieceStyle } from './prefs';
import { BLACK, GENERAL, type Color } from './rules/rules';

/**
 * A player's name with their general, or their animal and a small general beside the name, and how many
 * of the other player's pieces they have taken. A ring around the disc marks the player to move.
 */
export function PlayerCard({
  color,
  look,
  ...card
}: {
  color: Color;
  name: string;
  avatar: string | null;
  active: boolean;
  thinking?: boolean;
  onPress?: () => void;
  /** The pieces taken. */
  detail: string;
  look: PieceStyle;
}) {
  return (
    <SeatCard
      {...card}
      tally
      testID={`xiangqi-player-${color}`}
      piece={(size) => <PieceView piece={GENERAL | (color === 'black' ? BLACK : 0)} size={size === 'large' ? 34 : 18} look={look} />}
    />
  );
}
