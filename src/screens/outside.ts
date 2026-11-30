import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { Linking } from 'react-native';
import { build } from '../config';

/** A game to open, named from outside the app: a link, a launcher shortcut, and the tap on a notification. */
export interface OutsideGame {
  game: string;
  /** The online game; a shortcut names only the game. */
  id?: string;
}

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const GAME = /^[a-z][a-z0-9-]*$/;
const GAME_ID = new RegExp(`^${ID}$`, 'i');

/**
 * The game a `<scheme>://<game>/<id>` link or a `<scheme>://<game>` shortcut names, or null for any other link.
 * The shell knows which games exist.
 */
export function parseOutsideGame(url: string | null | undefined, scheme = build.scheme): OutsideGame | null {
  const m = url?.match(new RegExp(`^${scheme}://([a-z][a-z0-9-]*)(?:/(${ID}))?/?$`, 'i'));
  if (!m) return null;
  return m[2] ? { game: m[1].toLowerCase(), id: m[2].toLowerCase() } : { game: m[1].toLowerCase() };
}

/** The game a notification from `shoutan-push` names in its data, or null for any other. */
export function notifiedGame(data: unknown): OutsideGame | null {
  if (typeof data !== 'object' || data === null) return null;
  const { game, id } = data as Record<string, unknown>;
  return typeof game === 'string' && GAME.test(game) && typeof id === 'string' && GAME_ID.test(id) ? { game, id: id.toLowerCase() } : null;
}

const tapped = (r: Notifications.NotificationResponse | null) => notifiedGame(r?.notification.request.content.data);

/**
 * Calls `onGame` with the game a link or a notification's tap opened the app with, and with each one
 * that brings it back.
 */
export function useOutsideGame(onGame: (g: OutsideGame) => void) {
  const latest = useRef(onGame);
  latest.current = onGame;
  useEffect(() => {
    let live = true;
    const take = (g: OutsideGame | null) => {
      if (g && live) latest.current(g);
    };
    void Linking.getInitialURL()
      .then((url) => take(parseOutsideGame(url)))
      .catch(() => {});
    const links = Linking.addEventListener('url', ({ url }) => take(parseOutsideGame(url)));
    // The tap that started the app stays the last response: it is taken once, then cleared.
    void Notifications.getLastNotificationResponseAsync()
      .then(async (r) => {
        take(tapped(r));
        if (r) await Notifications.clearLastNotificationResponseAsync();
      })
      .catch(() => {});
    const taps = Notifications.addNotificationResponseReceivedListener((r) => take(tapped(r)));
    return () => {
      live = false;
      links.remove();
      taps.remove();
    };
  }, []);
}
