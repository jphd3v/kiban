import { memo } from 'react';
import { boxSegments, hatchSegments, InkStone, Pen, Scrap, SEAL, type Segment } from '../../ui/sketch';
import { colOf, colorOf, fromFen, kindOf, KING, rowOf, SQUARES } from './rules/rules';

/** A moment of a game the bot played against itself: Black has just jumped from 6 to 15, over White's man on 10. */
const { board } = fromFen('W:W20,21,23,24,25,27,29,31,32:B1,2,3,4,7,11,12,13,15');
const JUMP = [5, 14];
const STEP = 10;
const at = (i: number) => 10 + STEP * i;
const centre = (s: number) => ({ x: at(colOf(s)) + STEP / 2, y: at(rowOf(s)) + STEP / 2 });
const squares = Array.from({ length: SQUARES }, (_, s) => s);
const lines: Segment[] = [
  ...boxSegments(at(0), at(0), STEP * 8),
  ...squares.flatMap((s) => hatchSegments(at(colOf(s)), at(rowOf(s)), STEP)),
];
const [from, to] = JUMP.map(centre);
const jump: Segment[] = [
  [from.x, from.y, to.x, to.y],
  [to.x, to.y, to.x - 3.4, to.y - 0.6],
  [to.x, to.y, to.x - 0.6, to.y - 3.4],
];

/** Checkers, as a sketch: the board's dark squares hatched, and a jump arrowed in red. */
export const CheckersEmblem = memo(function CheckersEmblem({ size }: { size: number }) {
  return (
    <Scrap size={size} seed={32} tint="#C98A2B">
      <Pen segments={lines} seed={17} width={0.55} />
      {squares.map((s) => {
        const color = colorOf(board[s]);
        if (!color) return null;
        const { x, y } = centre(s);
        return (
          <InkStone key={s} x={x} y={y} r={STEP * 0.4} black={color === 'black'} seed={s * 11 + (kindOf(board[s]) === KING ? 1 : 0)} />
        );
      })}
      <Pen segments={jump} seed={6} color={SEAL} width={1.6} wobble={1.4} overrun={0.3} />
    </Scrap>
  );
});
