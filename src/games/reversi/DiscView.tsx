import { memo } from 'react';
import Svg, { Circle } from 'react-native-svg';
import type { Color } from './rules/rules';

const LOOK = {
  black: { fill: '#26221F', rim: '#0E0C0B', shine: '#45403B' },
  white: { fill: '#F6F1E6', rim: '#A39A88', shine: '#FFFFFF' },
};

/** One disc, drawn to fill a square of `size`: a flat disc with a rim and a soft highlight. */
export const DiscView = memo(function DiscView({ color, size }: { color: Color; size: number }) {
  const look = LOOK[color];
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" pointerEvents="none">
      <Circle cx={50} cy={53} r={40} fill={look.rim} />
      <Circle cx={50} cy={49} r={40} fill={look.fill} stroke={look.rim} strokeWidth={2.5} />
      <Circle cx={43} cy={41} r={20} fill={look.shine} opacity={0.18} />
    </Svg>
  );
});
