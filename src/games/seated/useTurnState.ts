import { useCallback, useState } from 'react';

/**
 * State of a turn being entered (a picked piece, a step taken), which belongs to one position: it
 * reads as `initial` again once `key` changes, after any move, take-back or other game.
 */
export function useTurnState<T>(key: string, initial: T): [T, (value: T) => void] {
  const [state, setState] = useState<{ key: string; value: T }>({ key, value: initial });
  const set = useCallback((value: T) => setState({ key, value }), [key]);
  return [state.key === key ? state.value : initial, set];
}
