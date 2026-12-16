import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Grain } from './Wood';
import { colors } from './theme';

type Square = { column: number; row: number };

const darkSquares = Array.from({ length: 32 }, (_, i) => {
  const row = Math.floor(i / 4);
  const column = 2 * (i % 4) + (1 - (row % 2));
  return `M${column} ${row}h1v1h-1z`;
}).join(' ');

export function CheckeredBoard({ width, last, picked }: { width: number; last: readonly Square[]; picked: Square | null }) {
  const mark = ({ column, row }: Square, selected: boolean, key: number | string) => {
    const light = (column + row) % 2 === 0;
    const fill = selected ? (light ? colors.pickedLight : colors.pickedDark) : light ? colors.lastLight : colors.lastDark;
    return <Rect key={key} x={column} y={row} width={1} height={1} fill={fill} />;
  };
  return (
    <Svg width={width} height={width} viewBox="0 0 8 8" pointerEvents="none" accessible={false}>
      <Defs>
        <LinearGradient id="maple" x2="100%" y2="70%">
          <Stop offset="0" stopColor="#F8E1B7" />
          <Stop offset="1" stopColor="#E4B77F" />
        </LinearGradient>
        <LinearGradient id="walnut" x2="100%" y2="70%">
          <Stop offset="0" stopColor="#B98459" />
          <Stop offset="1" stopColor="#935D3A" />
        </LinearGradient>
      </Defs>
      <Rect width={8} height={8} fill="url(#maple)" />
      <Path d={darkSquares} fill="url(#walnut)" />
      {last.map((square, i) => mark(square, false, i))}
      {picked && mark(picked, true, 'picked')}
      <Grain width={8} height={8} />
      {picked && (
        <Path
          transform={`translate(${picked.column} ${picked.row})`}
          d="M.05 .31V.05H.31 M.69 .05H.95V.31 M.95 .69V.95H.69 M.31 .95H.05V.69"
          stroke="#173D2B"
          strokeWidth={0.065}
          fill="none"
        />
      )}
      <Path d="M0 8V0H8" stroke="#FFF1C7" strokeOpacity={0.5} strokeWidth={0.07} fill="none" />
      <Path d="M0 8H8V0" stroke="#50260C" strokeOpacity={0.42} strokeWidth={0.1} fill="none" />
    </Svg>
  );
}
