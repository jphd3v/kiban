import { memo } from 'react';
import { stones } from '../../ui/coverGame';
import { gridSegments, InkStone, Pen, Scrap } from '../../ui/sketch';

/** Nine lines by nine from the middle of Lee Sedol against AlphaGo, game 4, the cover's game. */
const LEFT = 6;
const TOP = 4;
const SPAN = 9;
const STEP = 80 / SPAN;
const at = (i: number) => 10 + STEP * (i + 0.5);
const shown = stones.filter((s) => s.x >= LEFT && s.x < LEFT + SPAN && s.y >= TOP && s.y < TOP + SPAN);
const lines = gridSegments(at(0), at(0), SPAN, SPAN, STEP, STEP * 0.6);

/** Go, as a sketch: the stones of a famous game on a corner of the board. */
export const GoEmblem = memo(function GoEmblem({ size }: { size: number }) {
  return (
    <Scrap size={size} seed={19} tint="#3E6FA8">
      <Pen segments={lines} seed={7} />
      {shown.map((s) => (
        <InkStone
          key={`${s.x},${s.y}`}
          x={at(s.x - LEFT)}
          y={at(s.y - TOP)}
          r={STEP * 0.46}
          black={s.color === 'black'}
          seed={s.x * 31 + s.y}
        />
      ))}
    </Scrap>
  );
});
