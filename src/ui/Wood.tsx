import { memo } from 'react';
import { Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { colors } from './theme';

// Tapered lines in one path keep the grain quiet and the number of drawing nodes independent of board size.
const grain = Array.from({ length: 92 }, (_, i) => {
  const x = Math.round(4 + 4.3 * i + 2.8 * Math.sin(i * 2.53) + 4 * Math.sin(i * 0.44));
  const sway = Math.round(7 * Math.sin(i * 0.19) + 3 * Math.sin(i * 0.65));
  const width = i % 7 === 0 ? 3 : 1;
  const start = ((i * 193) % 310) - 210;
  return `M${x} ${start} q${sway} 190 0 530 q${sway + width} -340 0 -530`;
}).join(' ');

export const Grain = memo(function Grain({ width, height }: { width: number; height: number }) {
  return (
    <G transform={`scale(${width / 400} ${height / 400})`}>
      <Path d={grain} fill="#763906" fillOpacity={0.042} />
      <Path d={grain} transform="translate(1.4 0)" fill="#FFF6C8" fillOpacity={0.055} />
    </G>
  );
});

export const Wood = memo(function Wood({ width, height = width, radius = 8 }: { width: number; height?: number; radius?: number }) {
  return (
    <>
      <Defs>
        <LinearGradient id="wood" x2="95%" y2="80%">
          <Stop offset="0" stopColor="#F4D59F" />
          <Stop offset="0.46" stopColor={colors.woodLight} />
          <Stop offset="1" stopColor={colors.woodDark} />
        </LinearGradient>
        <LinearGradient id="bevel" x2="20%" y2="100%">
          <Stop offset="0" stopColor="#FFF3CA" />
          <Stop offset="0.5" stopColor="#DAA05D" />
          <Stop offset="1" stopColor={colors.woodEdge} />
        </LinearGradient>
      </Defs>
      <Rect width={width} height={height} rx={radius} fill="url(#wood)" />
      <Grain width={width} height={height} />
      <Rect
        x={1}
        y={1}
        width={width - 2}
        height={height - 2}
        rx={radius - 1}
        fill="none"
        stroke="url(#bevel)"
        strokeWidth={2}
        strokeOpacity={0.75}
      />
    </>
  );
});
