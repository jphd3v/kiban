import { useCallback, useEffect, useRef } from 'react';
import { play, releaseSounds, soundOn, type SoundCue } from './sound';

/** A landing or chime belongs to one move on one visible board. */
export function useSoundSequence(key: string | undefined, visible: boolean) {
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const cancel = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);
  useEffect(() => cancel, [key, visible, cancel]);
  useEffect(() => releaseSounds, []);
  return useCallback(
    (sounds: readonly SoundCue[]) => {
      cancel();
      if (!visible || !soundOn()) return;
      for (const { name, delay } of sounds) {
        if (delay === 0) play(name);
        else timers.current.push(setTimeout(() => play(name), delay));
      }
    },
    [visible, cancel],
  );
}
