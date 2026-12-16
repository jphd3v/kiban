import { cue } from '../../ui/sound';
import { CAPTURE_AT, glideDuration } from '../../ui/useMoveMotion';

/** Chess and xiangqi: the captured piece starts to leave just before the mover lands. */
export function glideSounds(
  piece: 'piece' | 'tile',
  { from, to }: { from: number; to: number },
  { still, taken, enPassant, accent }: { still: boolean; taken: boolean; enPassant?: boolean; accent?: 'check' | 'crown' },
) {
  const width = piece === 'piece' ? 8 : 9;
  const distance = Math.hypot((to % width) - (from % width), Math.floor(to / width) - Math.floor(from / width));
  const land = still ? (taken ? 85 : 0) : glideDuration(distance);
  const sounds = still ? [] : [cue('slide')];
  if (taken) sounds.push(cue('take', still ? 0 : enPassant ? land : land * CAPTURE_AT));
  sounds.push(cue(piece, land));
  if (accent) sounds.push(cue(accent, land + 115));
  return sounds;
}
