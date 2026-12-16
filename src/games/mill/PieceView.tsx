import { memo } from 'react';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import type { Color } from './rules/rules';

const WOOD = {
  black: { light: '#695345', face: '#382A22', shade: '#211916', edge: '#130E0C', groove: '#130D0A' },
  white: { light: '#FFFDF0', face: '#FFF0CC', shade: '#E4C594', edge: '#896239', groove: '#B89564' },
};

/** A turned wooden counter. The groove catches a band of brass when the piece forms a mill. */
export const PieceView = memo(function PieceView({
  color,
  size,
  mill,
  last,
}: {
  color: Color;
  size: number;
  mill?: boolean;
  last?: boolean;
}) {
  const wood = WOOD[color];
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" pointerEvents="none">
      <Defs>
        <LinearGradient id="face" x2="46%" y2="100%">
          <Stop offset="0" stopColor={wood.light} />
          <Stop offset="0.42" stopColor={wood.face} />
          <Stop offset="1" stopColor={wood.shade} />
        </LinearGradient>
        <LinearGradient id="brass" x2="80%" y2="100%">
          <Stop offset="0" stopColor="#FFF1AA" />
          <Stop offset="0.5" stopColor="#C88020" />
          <Stop offset="1" stopColor="#FFCF59" />
        </LinearGradient>
      </Defs>
      <Circle cx={53} cy={55} r={45} fill="#462304" fillOpacity={0.28} />
      <Circle cx={50} cy={52} r={44} fill={wood.edge} />
      <Circle cx={50} cy={47} r={43} fill="url(#face)" stroke={wood.edge} strokeWidth={2} />
      <Circle cx={50} cy={47} r={40} stroke="#FFF8D6" strokeOpacity={0.36} strokeWidth={2} fill="none" />
      <Circle cx={50} cy={49} r={31} stroke={wood.light} strokeWidth={4} fill="none" />
      <Circle cx={50} cy={46} r={31} stroke={mill ? '#73420F' : wood.groove} strokeWidth={mill ? 10 : 3} fill="none" />
      {mill && <Circle cx={50} cy={47} r={44} fill="none" stroke="#79430D" strokeWidth={4} />}
      {mill && <Circle cx={50} cy={47} r={41} fill="none" stroke="#FFE28B" strokeWidth={4} />}
      {mill && <Circle cx={50} cy={46} r={31} stroke="url(#brass)" strokeWidth={7} fill="none" />}
      {last && <Circle cx={50} cy={47} r={11} stroke={color === 'black' ? '#FFF1D4' : '#51351C'} strokeWidth={5} fill="none" />}
    </Svg>
  );
});
