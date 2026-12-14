import { cue } from '../../ui/sound';
import { glideDuration } from '../../ui/useMoveMotion';

/** Chess and xiangqi: the captured piece starts to leave just before the mover lands. */
export function glideSounds(
  piece: 'piece' | 'tile',
  { from, to }: { from: number; to: number },
  { still, taken, castle, accent }: { still: boolean; taken: boolean; castle?: boolean; accent?: 'check' | 'crown' },
) {
  const width = piece === 'piece' ? 8 : 9;
  const distance = Math.hypot((to % width) - (from % width), Math.floor(to / width) - Math.floor(from / width));
  const land = still ? (taken ? 85 : 0) : glideDuration(distance);
  const sounds = still ? [] : [cue('slide')];
  if (taken) sounds.push(cue('take', still ? 0 : land * 0.7));
  sounds.push(cue(piece, land));
  if (castle) sounds.push(cue(piece, land + 125));
  if (accent) sounds.push(cue(accent, sounds.at(-1)!.delay + 115));
  return sounds;
}
