import { SeatCard } from '../../ui/SeatCard';
import { DiscView } from './DiscView';
import type { Color } from './rules/rules';

/**
 * A player's name with one of their discs, or their animal and a small disc beside the name, and how many
 * discs of theirs are on the board. A ring around the disc marks the player to move.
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
  /** The discs on the board. */
  detail: string;
}) {
  return (
    <SeatCard {...card} testID={`reversi-player-${color}`} piece={(size) => <DiscView color={color} size={size === 'large' ? 34 : 18} />} />
  );
}
