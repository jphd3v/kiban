import { memo } from 'react';
import { gridSegments, InkStone, Pen, Scrap, SEAL, type Segment } from '../../ui/sketch';

/** The end of a game the bot played against itself, nine lines by nine: White's five runs down to the right. */
const ROWS = ['.........', '..X......', 'OOXO.....', 'XXOOOX...', 'OXXXXO...', 'OXXO..O..', 'OXXXXO.O.', 'XOX.O....', '..OX.....'];
const SPAN = ROWS.length;
const STEP = 80 / SPAN;
const at = (i: number) => 10 + STEP * (i + 0.5);
const stones = ROWS.flatMap((row, y) => [...row].flatMap((c, x) => (c === '.' ? [] : [{ x, y, black: c === 'X' }])));
const lines = gridSegments(at(0), at(0), SPAN, SPAN, STEP, STEP * 0.6);
const five: Segment[] = [[at(3) - 3, at(2) - 3, at(7) + 3, at(6) + 3]];

/** Gomoku, as a sketch: five in a row, struck through in red. */
export const GomokuEmblem = memo(function GomokuEmblem({ size }: { size: number }) {
  return (
    <Scrap size={size} seed={15} tint="#2F8F83">
      <Pen segments={lines} seed={5} />
      {stones.map((s) => (
        <InkStone key={`${s.x},${s.y}`} x={at(s.x)} y={at(s.y)} r={STEP * 0.46} black={s.black} seed={s.x * 17 + s.y * 5} />
      ))}
      <Pen segments={five} seed={3} color={SEAL} width={2.2} wobble={1.2} overrun={0.5} />
    </Scrap>
  );
});
