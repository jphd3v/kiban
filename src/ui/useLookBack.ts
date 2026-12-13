/**
 * Looking back through a game's moves without changing it: an online game while it is played, or a
 * finished game opened from Stats. Local to the phone: nothing of it is sent. Go has its own, in its
 * shown game (`src/games/go/shownGame.ts`).
 */
import 'expo-sqlite/localStorage/install';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** How long the other player's last move takes to play again when the game comes on screen. */
export const REPLAY_MS = 900;

const SEEN_KEY = 'app.seenMoves';

export function useForeground() {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}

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
  /** The last move is playing again: the board steps to it by itself. */
  replaying: boolean;
  /** A move came in while an earlier position was shown. */
  arrived: boolean;
  back: boolean;
  forward: boolean;
  toBack: () => void;
  toForward: () => void;
  toStart: () => void;
  toLatest: () => void;
  replay: () => void;
}

/**
 * `id` names the game looked through, `total` its moves. With `replayLast`, the game opens one move
 * before the latest and steps to it, once per move: for the other player's move the player hasn't seen.
 * The position looked at stays put when a move arrives.
 */
export function useLookBack(id: string | null, total: number, replayLast = false, visible = true): LookBack {
  const [look, setLook] = useState<{ id: string; n: number | null; replay: boolean; seenTotal: number } | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const mine = look && look.id === id ? look : null;
  const watching = visible ? id : null;
  if (watching !== opened) {
    setOpened(watching);
    // Covering the board must neither consume a move nor lose the position being studied.
    if (watching && (mine?.n == null || mine.replay)) {
      const unseen = replayLast && total > 0 && (seen()[watching] ?? 0) < total;
      setLook({ id: watching, n: unseen ? total - 1 : null, replay: unseen, seenTotal: total });
    }
  } else if (watching && mine?.replay && total > mine.seenTotal) {
    // A reply during replay needs the position immediately before that reply.
    setLook({ ...mine, n: total - 1, seenTotal: total });
  }
  const n = mine && mine.n !== null && mine.n < total ? mine.n : null;
  const replaying = !!mine?.replay && n !== null;

  useEffect(() => {
    if (!watching || !replaying) return;
    const timer = setTimeout(() => setLook((l) => l && { ...l, n: null, replay: false }), REPLAY_MS);
    return () => clearTimeout(timer);
  }, [watching, replaying, total]);
  useEffect(() => {
    if (watching && n === null && total > 0) saveSeen(watching, total);
  }, [watching, n, total]);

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
    replay: () => id && total > 0 && setLook({ id, n: total - 1, replay: true, seenTotal: total }),
  };
}
