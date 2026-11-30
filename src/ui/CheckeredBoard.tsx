import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { colors } from './theme';

type Square = { column: number; row: number };

const darkSquares = Array.from({ length: 32 }, (_, i) => {
  const row = Math.floor(i / 4);
  const column = 2 * (i % 4) + (1 - (row % 2));
  return `M${column} ${row}h1v1h-1z`;
}).join(' ');

export function CheckeredBoard({ width, last, picked }: { width: number; last: readonly Square[]; picked: Square | null }) {
  const [from, next] = last;
  const mark = ({ column, row }: Square, selected: boolean, key: number | string) => {
    const light = (column + row) % 2 === 0;
    const fill = selected ? (light ? colors.pickedLight : colors.pickedDark) : light ? colors.lastLight : colors.lastDark;
    return <Rect key={key} x={column} y={row} width={1} height={1} fill={fill} />;
  };
  return (
    <Svg width={width} height={width} viewBox="0 0 8 8" pointerEvents="none" accessible={false}>
      <Defs>
        <LinearGradient id="maple" x2="100%" y2="70%">
          <Stop offset="0" stopColor="#F5D8A4" />
          <Stop offset="1" stopColor={colors.woodLight} />
        </LinearGradient>
        <LinearGradient id="walnut" x2="100%" y2="70%">
          <Stop offset="0" stopColor="#BC8B5F" />
          <Stop offset="1" stopColor="#A47047" />
        </LinearGradient>
      </Defs>
      <Rect width={8} height={8} fill="url(#maple)" />
      <Path d={darkSquares} fill="url(#walnut)" />
      {last.map((square, i) => mark(square, false, i))}
      {picked && mark(picked, true, 'picked')}
      {from && next && !picked && (
        <Path
          d="M-.19 0 H.17 M.04 -.13 L.17 0 L.04 .13"
          transform={`translate(${from.column + 0.5} ${from.row + 0.5}) rotate(${(Math.atan2(next.row - from.row, next.column - from.column) * 180) / Math.PI})`}
          fill="none"
          stroke={colors.grid}
          strokeWidth={0.065}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </Svg>
  );
}
