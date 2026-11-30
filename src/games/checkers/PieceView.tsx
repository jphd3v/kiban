import { memo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { KING, colorOf, kindOf, type Piece } from './rules/rules';

const LOOK = {
  black: { fill: '#2E2A27', rim: '#121010', ring: '#57504A' },
  white: { fill: '#F4EAD3', rim: '#9C8862', ring: '#D3C29C' },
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
    <View pointerEvents="none" style={[turned && { transform: [{ rotate: '180deg' }] }, dim && { opacity: 0.35 }]}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Circle cx={50} cy={53} r={38} fill={look.rim} />
        <Circle cx={50} cy={49} r={38} fill={look.fill} stroke={look.rim} strokeWidth={3} />
        <Circle cx={50} cy={49} r={27} fill="none" stroke={look.ring} strokeWidth={3} />
        {kindOf(piece) === KING && (
          <Path
            d="M30 62 L26 37 L39 48 L50 31 L61 48 L74 37 L70 62 Z"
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
