import { memo } from 'react';
import { InkStone, Pen, Scrap, SEAL, type Segment } from '../../ui/sketch';
import { BLACK, EMPTY, gridOf, WHITE, type Cell } from './rules/rules';

/** A moment of a game the bot played against itself: Black has just closed a mill on the right. */
const BOARD = [...'W..B...WWBWBB.WBB.WBBWW.'].map((c): Cell => (c === 'W' ? WHITE : c === 'B' ? BLACK : EMPTY));
const MILL = [3, 11, 19];
const STEP = 80 / 6;
const at = (i: number) => 10 + STEP * i;
const point = (p: number) => {
  const { column, row } = gridOf(p);
  return { x: at(column), y: at(row) };
};
const lines: Segment[] = [
  ...[0, 1, 2].flatMap((ring): Segment[] => {
    const [a, b] = [at(ring), at(6 - ring)];
    return [
      [a, a, b, a],
      [b, a, b, b],
      [b, b, a, b],
      [a, b, a, a],
    ];
  }),
  [at(3), at(0), at(3), at(2)],
  [at(3), at(4), at(3), at(6)],
  [at(0), at(3), at(2), at(3)],
  [at(4), at(3), at(6), at(3)],
];
const [first, last] = [point(MILL[0]), point(MILL[2])];
const mill: Segment[] = [[first.x + 4, first.y, last.x - 4, last.y]];

/** Nine Men's Morris, as a sketch: the whole board, with the mill just closed underlined in red. */
export const MillEmblem = memo(function MillEmblem({ size }: { size: number }) {
  return (
    <Scrap size={size} seed={24} tint="#7C8F3A">
      <Pen segments={lines} seed={9} width={0.9} />
      <Pen segments={mill} seed={4} color={SEAL} width={2.6} wobble={1} overrun={0.4} />
      {BOARD.map((c, p) => {
        const { x, y } = point(p);
        return c === EMPTY ? null : <InkStone key={p} x={x} y={y} r={4.6} black={c === BLACK} seed={p * 13 + 1} />;
      })}
    </Scrap>
  );
});
