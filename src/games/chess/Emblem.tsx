import { memo } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { boxSegments, hatchSegments, INK, PAPER, Pen, Scrap, SealRing, type Segment } from '../../ui/sketch';
import { PIECE_SVG } from './pieces';
import { KIND_LETTER, colorOf, fromFen, isLight, kindOf } from './rules/rules';

/** Morphy's Opera Game, Paris 1858: the final position, Rd8 mate, files c to h and ranks 3 to 8. */
const { board } = fromFen('1n1Rkb1r/p4ppp/4q3/4p1B1/4P3/8/PPP2PPP/2K5 b k - 1 17');
const FILES = [2, 3, 4, 5, 6, 7];
const RANKS = [7, 6, 5, 4, 3, 2];
const STEP = 80 / FILES.length;
const at = (i: number) => 10 + STEP * i;
const squares = RANKS.flatMap((rank, y) => FILES.map((file, x) => ({ x, y, square: rank * 8 + file })));
const lines: Segment[] = [
  ...boxSegments(at(0), at(0), STEP * FILES.length),
  ...squares.flatMap((s) => (isLight(s.square) ? [] : hatchSegments(at(s.x), at(s.y), STEP))),
];
const inked = (xml: string) => xml.replace(/#000\b/g, INK).replace(/#fff\b|#ececec/g, PAPER);
const pieces = squares.flatMap((s) => {
  const piece = board[s.square];
  return piece ? [{ ...s, xml: inked(PIECE_SVG[`${colorOf(piece) === 'black' ? 'b' : 'w'}${KIND_LETTER[kindOf(piece)]}`]) }] : [];
});
// The mated king, on e8.
const KING = { x: at(2) + STEP / 2, y: at(0) + STEP / 2 };

/** Chess, as a sketch: a famous mate drawn on hatched squares, the mated king ringed in red. */
export const ChessEmblem = memo(function ChessEmblem({ size }: { size: number }) {
  const px = size / 100;
  return (
    <Scrap
      size={size}
      seed={58}
      tint="#7A4FA0"
      over={pieces.map((p) => (
        <View key={p.square} style={{ position: 'absolute', left: at(p.x) * px, top: at(p.y) * px }}>
          <SvgXml xml={p.xml} width={STEP * px} height={STEP * px} />
        </View>
      ))}
    >
      <Pen segments={lines} seed={11} width={0.6} />
      <SealRing x={KING.x} y={KING.y} r={STEP * 0.62} seed={8} />
    </Scrap>
  );
});
