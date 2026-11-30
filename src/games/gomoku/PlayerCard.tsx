import { SeatCard } from '../../ui/SeatCard';
import { Stone } from '../../ui/Stone';
import type { Color } from './rules/rules';

/**
 * A player's name with their stone, or their animal and a small stone beside the name. A ring around the
 * disc marks the player to move, so the screen needs no turn line.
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
}) {
  return (
    <SeatCard {...card} testID={`gomoku-player-${color}`} piece={(size) => <Stone color={color} size={size === 'large' ? 28 : 16} />} />
  );
}
