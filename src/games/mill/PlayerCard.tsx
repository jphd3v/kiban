import { SeatCard } from '../../ui/SeatCard';
import { Stone } from '../../ui/Stone';
import type { Color } from './rules/rules';

/**
 * A player's name with their piece, or their animal and a small piece beside the name, and how many
 * pieces they have to place or left on the board. A ring around the disc marks the player to move.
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
  /** Pieces to place, or pieces on the board. */
  detail: string;
}) {
  return <SeatCard {...card} testID={`mill-player-${color}`} piece={(size) => <Stone color={color} size={size === 'large' ? 28 : 16} />} />;
}
