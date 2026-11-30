import { memo } from 'react';
import { gridSegments, InkStone, Pen, Scrap, SealRing } from '../../ui/sketch';
import { colOf, colorOf, fromTranscript, rowOf, squareFromName } from './rules/rules';

/** Forty moves of a game the bot played against itself, the last on d7. */
const { board } = fromTranscript('c4e3f5e6f6g6f3c5d3f4d6c6g4b3b5g3h3a5g5h5a2c2c3d2a6a7e1a3h6h4b2b4e2b6a4a1b1g2c7d7');
const LAST = squareFromName('d7');
const STEP = 10;
const at = (i: number) => 10 + STEP * i;
const lines = gridSegments(at(0), at(0), 9, 9, STEP, 1.2);
const centre = (s: number) => ({ x: at(colOf(s)) + STEP / 2, y: at(rowOf(s)) + STEP / 2 });

/** Reversi, as a sketch: a game in the middle, its last disc ringed in red. */
export const ReversiEmblem = memo(function ReversiEmblem({ size }: { size: number }) {
  const last = centre(LAST);
  return (
    <Scrap size={size} seed={64} tint="#3C8D4F">
      <Pen segments={lines} seed={21} />
      {board.map((d, s) => {
        const color = colorOf(d);
        if (!color) return null;
        const { x, y } = centre(s);
        return <InkStone key={s} x={x} y={y} r={STEP * 0.4} black={color === 'black'} seed={s * 7 + 2} />;
      })}
      <SealRing x={last.x} y={last.y} r={STEP * 0.55} seed={3} />
    </Scrap>
  );
});
