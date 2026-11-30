/**
 * Looking back through a game's moves without changing it: an online game while it is played, or a
 * finished game opened from Stats. Local to the phone: nothing of it is sent. Go has its own, in its
 * shown game (`src/games/go/shownGame.ts`).
 */
import 'expo-sqlite/localStorage/install';
import { useEffect, useState } from 'react';

/** How long the other player's last move takes to play again when the game comes on screen. */
export const REPLAY_MS = 900;

const SEEN_KEY = 'app.seenMoves';

/** How many moves of each online game the player has seen, by game id. */
function seen(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function saveSeen(id: string, moves: number) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify({ ...seen(), [id]: moves }));
  } catch {
    // Not kept: the last move may play again the next time the game opens.
  }
}

export interface LookBack {
  /** The moves shown, when an earlier position is: null shows the latest. */
  n: number | null;
  /** The moves the board shows. */
  shown: number;
  total: number;
  /** The other player's last move is playing again: the board steps to it by itself. */
  replaying: boolean;
  /** A move came in while an earlier position was shown. */
  arrived: boolean;
  back: boolean;
  forward: boolean;
  toBack: () => void;
  toForward: () => void;
  toStart: () => void;
  toLatest: () => void;
}

/**
 * `id` names the game looked through, `total` its moves. With `replayLast`, the game opens one move
 * before the latest and steps to it, once per move: for the other player's move the player hasn't seen.
 * The position looked at stays put when a move arrives.
 */
export function useLookBack(id: string | null, total: number, replayLast = false): LookBack {
  const [look, setLook] = useState<{ id: string; n: number | null; replay: boolean; seenTotal: number } | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  if (id !== opened) {
    setOpened(id);
    const unseen = !!id && replayLast && total > 0 && (seen()[id] ?? 0) < total;
    setLook(id ? { id, n: unseen ? total - 1 : null, replay: unseen, seenTotal: total } : null);
  }
  const mine = look && look.id === id ? look : null;
  const n = mine && mine.n !== null && mine.n < total ? mine.n : null;
  const replaying = !!mine?.replay && n !== null;

  useEffect(() => {
    if (!replaying) return;
    const timer = setTimeout(() => setLook((l) => l && { ...l, n: null, replay: false }), REPLAY_MS);
    return () => clearTimeout(timer);
  }, [replaying]);
  useEffect(() => {
    if (id && n === null && total > 0) saveSeen(id, total);
  }, [id, n, total]);

  const shown = n ?? total;
  const goTo = (to: number | null) => id && setLook({ id, n: to !== null && to < total ? to : null, replay: false, seenTotal: total });
  return {
    n,
    shown,
    total,
    replaying,
    arrived: n !== null && !replaying && !!mine && total > mine.seenTotal,
    back: !!id && !replaying && shown > 0,
    forward: n !== null && !replaying,
    toBack: () => goTo(Math.max(0, shown - 1)),
    toForward: () => goTo(shown + 1),
    toStart: () => goTo(0),
    toLatest: () => goTo(null),
  };
}
