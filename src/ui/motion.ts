import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** An undone stone lifts off, or a redone one slides back in, in this long. */
export const SLIDE_MS = 300;

/** Whether the phone asks for less motion (Android: "Remove animations"). */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => alive && setReduce(v));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduce;
}
