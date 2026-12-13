import { SeatCard } from '../../ui/SeatCard';
import { PieceView } from './PieceView';
import { MAN, WHITE, type Color } from './rules/rules';

/**
 * A player's name with one of their pieces, or their animal and a small piece beside the name, and how many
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
      testID={`checkers-player-${color}`}
      piece={(size) => <PieceView piece={MAN | (color === 'white' ? WHITE : 0)} size={size === 'large' ? 34 : 18} />}
    />
  );
}
