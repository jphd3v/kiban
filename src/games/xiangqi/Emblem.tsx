import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { InkStone, Pen, Scrap, type Segment } from '../../ui/sketch';
import { fonts } from '../../ui/theme';
import { CHARACTERS, INK } from './pieces';
import { colorOf, kindOf, newGame, play, pointFromName } from './rules/rules';

/** Red's side after the opening most games begin with, the central cannon (炮二平五): files c to g, Red's first five ranks. */
const opened = play(newGame(), { from: pointFromName('h2'), to: pointFromName('e2') });
if (!opened.ok) throw new Error('The central cannon is a legal first move');
const { board } = opened.state;
const FILES = [2, 3, 4, 5, 6];
const SPAN = FILES.length;
const STEP = 80 / SPAN;
const at = (i: number) => 10 + STEP * (i + 0.5);
/** Rank 0, Red's back rank, at the bottom. */
const rowOf = (rank: number) => SPAN - 1 - rank;
const lines: Segment[] = [
  ...FILES.map((_, i): Segment => [at(i), at(0), at(i), at(SPAN - 1)]),
  ...FILES.map((_, j): Segment => [at(0) - STEP * 0.6, at(j), at(SPAN - 1) + STEP * 0.6, at(j)]),
  // The palace's diagonals, d0 to f2 and f0 to d2.
  [at(1), at(rowOf(0)), at(3), at(rowOf(2))],
  [at(3), at(rowOf(0)), at(1), at(rowOf(2))],
];
const pieces = FILES.flatMap((file, x) =>
  [0, 1, 2, 3, 4].flatMap((rank) => {
    const piece = board[rank * 9 + file];
    const color = colorOf(piece);
    return color ? [{ x, y: rowOf(rank), color, character: CHARACTERS[color][kindOf(piece)] }] : [];
  }),
);

/** Xiangqi, as a sketch: Red's palace and the central cannon, the characters brushed on paper discs. */
export const XiangqiEmblem = memo(function XiangqiEmblem({ size }: { size: number }) {
  const px = size / 100;
  const r = STEP * 0.42;
  return (
    <Scrap
      size={size}
      seed={90}
      tint="#C2412D"
      over={pieces.map((p) => (
        <View key={`${p.x},${p.y}`} style={[styles.piece, { left: (at(p.x) - r) * px, top: (at(p.y) - r) * px, width: 2 * r * px }]}>
          <Text
            allowFontScaling={false}
            style={[styles.character, { color: INK[p.color], fontSize: r * 1.15 * px, lineHeight: 2 * r * px }]}
          >
            {p.character}
          </Text>
        </View>
      ))}
    >
      <Pen segments={lines} seed={13} />
      {pieces.map((p) => (
        <InkStone key={`${p.x},${p.y}`} x={at(p.x)} y={at(p.y)} r={r} black={false} seed={p.x * 7 + p.y * 3} />
      ))}
    </Scrap>
  );
});

const styles = StyleSheet.create({
  piece: { position: 'absolute', alignItems: 'center' },
  character: { fontFamily: fonts.title, textAlign: 'center', includeFontPadding: false, textAlignVertical: 'center' },
});
