import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { fonts } from '../../ui/theme';
import { CHARACTERS, INK, disc, pictureSvg } from './pieces';
import type { PieceStyle } from './prefs';
import { colorOf, kindOf, type Piece } from './rules/rules';

/**
 * One piece, drawn to fill a disc of `size`; `turned` shows it upside down for a player across the
 * table. The characters use the app's bundled serif font, so they look the same on every phone.
 */
export const PieceView = memo(function PieceView({
  piece,
  size,
  look,
  turned = false,
}: {
  piece: Piece;
  size: number;
  look: PieceStyle;
  turned?: boolean;
}) {
  const color = colorOf(piece) ?? 'red';
  return (
    <View pointerEvents="none" style={[{ width: size, height: size }, turned && styles.turned]}>
      <View
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: size / 2, backgroundColor: 'rgba(56, 22, 4, 0.32)', top: size * 0.06, bottom: -size * 0.04 },
        ]}
      />
      {look === 'pictures' ? (
        <SvgXml xml={pictureSvg(kindOf(piece), color)} width={size} height={size} />
      ) : (
        <>
          <SvgXml xml={disc(color)} width={size} height={size} />
          <View style={StyleSheet.absoluteFill}>
            <Text allowFontScaling={false} style={[styles.character, { color: INK[color], fontSize: size * 0.5, lineHeight: size }]}>
              {CHARACTERS[color][kindOf(piece)]}
            </Text>
          </View>
        </>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  turned: { transform: [{ rotate: '180deg' }] },
  character: { fontFamily: fonts.title, textAlign: 'center', includeFontPadding: false, textAlignVertical: 'center' },
});
