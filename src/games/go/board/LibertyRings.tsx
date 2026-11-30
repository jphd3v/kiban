import { Circle, G, Path } from 'react-native-svg';
import type { Liberty } from '../../../go/guide';
import { colors } from '../../../ui/theme';

const COLORS = ['black', 'white'] as const;
const RING = { black: '#141414', white: '#FFFFFF' } as const;
// A rim in the opposite tone keeps a ring visible on the wood and on a territory square of its own colour.
const RIM = { black: '#F3E7D0', white: '#514532' } as const;

/** A shared liberty keeps each colour's half, including its own last-liberty warning. */
export function LibertyRings({ liberties, n, cell, origin }: { liberties: readonly Liberty[]; n: number; cell: number; origin: number }) {
  const r = cell * 0.1275;
  const width = Math.max(1.1, cell * 0.0413);
  return liberties.map((l) => {
    const x = origin + (l.point % n) * cell;
    const y = origin + Math.floor(l.point / n) * cell;
    const shared = l.black && l.white;
    const arc = (radius: number, left: boolean) => `M${x} ${y - radius}a${radius} ${radius} 0 0 ${left ? 0 : 1} 0 ${2 * radius}`;
    const ring = (testID: string, color: 'black' | 'white', radius: number, stroke: string, strokeWidth: number) =>
      shared ? (
        <Path testID={testID} d={arc(radius, color === 'black')} fill="none" stroke={stroke} strokeWidth={strokeWidth} />
      ) : (
        <Circle testID={testID} cx={x} cy={y} r={radius} fill="none" stroke={stroke} strokeWidth={strokeWidth} />
      );
    const drawn = COLORS.filter((color) => l[color]);
    return (
      <G key={l.point}>
        {/* Both rims first, so neither half's rim covers the other half's ring. */}
        {drawn.map((color) => (
          <G key={`${color}-rim`}>{ring(`liberty-${l.point}-${color}-rim`, color, r, RIM[color], width + 1.6)}</G>
        ))}
        {drawn.map((color) => {
          const testID = `liberty-${l.point}-${color}`;
          return (
            <G key={color}>
              {ring(testID, color, r, RING[color], width)}
              {l.last[color] && ring(`${testID}-last`, color, r + width + 0.75, colors.danger, width)}
            </G>
          );
        })}
      </G>
    );
  });
}
