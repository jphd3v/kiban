import { memo } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { PIECE_SVG } from './pieces';
import { KIND_LETTER, colorOf, kindOf, type Piece } from './rules/rules';

/** One piece, drawn to fill a square of `size`; `turned` shows it upside down for a player across the table. */
export const PieceView = memo(function PieceView({ piece, size, turned = false }: { piece: Piece; size: number; turned?: boolean }) {
  const xml = PIECE_SVG[`${colorOf(piece) === 'black' ? 'b' : 'w'}${KIND_LETTER[kindOf(piece)]}`];
  return (
    <View pointerEvents="none" style={turned ? { transform: [{ rotate: '180deg' }] } : undefined}>
      <View
        style={{
          position: 'absolute',
          left: size * 0.2,
          bottom: size * 0.06,
          width: size * 0.63,
          height: size * 0.14,
          borderRadius: size,
          backgroundColor: 'rgba(42, 18, 3, 0.15)',
        }}
      />
      <SvgXml xml={xml} width={size} height={size} />
    </View>
  );
});
