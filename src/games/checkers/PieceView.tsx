import { memo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { KING, colorOf, kindOf, type Piece } from './rules/rules';

const LOOK = {
  black: { light: '#5E5750', fill: '#1C1916', rim: '#121010', ring: '#57504A' },
  white: { light: '#FFFDF1', fill: '#E8D6AE', rim: '#9C8862', ring: '#D3C29C' },
};

/**
 * One piece, drawn to fill a square of `size`: a disc with a rim and a groove, and a gold crown on a
 * king. `turned` shows it upside down for a player across the table, so the crown faces them.
 */
export const PieceView = memo(function PieceView({
  piece,
  size,
  turned = false,
  dim = false,
}: {
  piece: Piece;
  size: number;
  turned?: boolean;
  /** Faded: a piece jumped in the turn being built, which leaves when the turn is made. */
  dim?: boolean;
}) {
  const look = LOOK[colorOf(piece) ?? 'white'];
  return (
    <View pointerEvents="none" style={dim ? { opacity: 0.35 } : undefined}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id="face" x2="45%" y2="100%">
            <Stop offset="0" stopColor={look.light} />
            <Stop offset="1" stopColor={look.fill} />
          </LinearGradient>
        </Defs>
        <Circle cx={52} cy={56} r={40} fill="#401D05" fillOpacity={0.36} />
        <Circle cx={50} cy={54} r={38} fill={look.rim} />
        <Circle cx={50} cy={49} r={38} fill="url(#face)" stroke={look.rim} strokeWidth={3} />
        <Circle cx={50} cy={49} r={35} stroke="#FFF9D9" strokeOpacity={0.32} strokeWidth={2} fill="none" />
        <Circle cx={50} cy={50} r={27} stroke={look.light} strokeWidth={4} fill="none" />
        <Circle cx={50} cy={48} r={27} fill="none" stroke={look.ring} strokeWidth={3} />
        {kindOf(piece) === KING && (
          <Path
            d="M30 62 L26 37 L39 48 L50 31 L61 48 L74 37 L70 62 Z"
            transform={turned ? 'rotate(180 50 49)' : undefined}
            fill="#E9B949"
            stroke="#7A5418"
            strokeWidth={3}
            strokeLinejoin="round"
          />
        )}
      </Svg>
    </View>
  );
});
