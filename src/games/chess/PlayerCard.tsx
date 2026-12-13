import { SeatCard } from '../../ui/SeatCard';
import { PieceView } from './PieceView';
import { BLACK, KING, type Color } from './rules/rules';

/**
 * A player's name with their king, or their animal and a small king beside the name, and how many
 * of the other player's pieces they have taken. A ring around the disc marks the player to move.
 */
export function PlayerCard({
  color,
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
}) {
  return (
    <SeatCard
      {...card}
      tally
      testID={`chess-player-${color}`}
      piece={(size) => <PieceView piece={KING | (color === 'black' ? BLACK : 0)} size={size === 'large' ? 30 : 18} />}
    />
  );
}
