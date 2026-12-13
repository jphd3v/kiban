import { memo } from 'react';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { colors } from '../../ui/theme';
import type { Color } from './rules/rules';

const LOOK = {
  black: { fill: '#26221F', rim: '#0E0C0B', shine: '#57524C' },
  white: { fill: '#EBE4D6', rim: '#A39A88', shine: '#FFFFFF' },
};

/** One disc, drawn to fill a square of `size`: a flat disc with a rim and a soft highlight. */
export const DiscView = memo(function DiscView({ color, size, marked }: { color: Color; size: number; marked?: boolean }) {
  const look = LOOK[color];
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" pointerEvents="none">
      <Defs>
        <LinearGradient id="disc" x2="50%" y2="100%">
          <Stop offset="0" stopColor={look.shine} />
          <Stop offset="1" stopColor={look.fill} />
        </LinearGradient>
      </Defs>
      <Circle cx={52} cy={56} r={41} fill="#071C0C" fillOpacity={0.35} />
      <Circle cx={50} cy={53} r={40} fill={look.rim} />
      <Circle cx={50} cy={49} r={40} fill="url(#disc)" stroke={look.rim} strokeWidth={2.5} />
      <Circle cx={50} cy={49} r={37} fill="none" stroke="#FFFFFF" strokeOpacity={0.16} strokeWidth={2} />
      {marked && <Circle cx={50} cy={49} r={10} fill={colors.danger} stroke="#742910" strokeWidth={2} />}
    </Svg>
  );
});
