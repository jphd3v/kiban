/**
 * Where the player is in the app: the game open (or the Games screen), what it opens at, and the
 * pages laid over it. The shell renders from this alone, and every move goes through `navigate`.
 */
import { useEffect, useReducer, useRef } from 'react';
import { BackHandler } from 'react-native';

/** Where a game opens: the shell's `L`, which shared code knows only by its shape. */
export interface Launch {
  to: string;
  game: string;
}

export interface Nav<L extends Launch = Launch> {
  /** The game on screen; null for the Games screen. */
  game: L['game'] | null;
  /** Where the open game starts, until it has. */
  launch: L | null;
  /** The profile, over the game or in place of the Games screen. */
  profile: boolean;
  /** Stats over the game or the profile, at a game or all (null). */
  stats: { game: L['game'] | null } | null;
  /** The Online page over the game or the Games screen, at a game or all (null). */
  online: { game: L['game'] | null } | null;
  /** The splash, which shows once over the Games screen as the app opens, is over. */
  splashOver: boolean;
  /** The Games screen's own Settings or Feedback. */
  sheet: 'settings' | 'feedback' | null;
}

export type NavIntent<L extends Launch = Launch> =
  /** A game opens, at a destination or as it opens by itself, in place of every page over it. */
  | { type: 'open'; game: L['game']; launch?: L | null }
  /** A shortcut, link or notification names a game: only an online game skips the splash. */
  | { type: 'outside'; launch: L }
  | { type: 'games' }
  | { type: 'profile' }
  | { type: 'stats'; game: L['game'] | null }
  | { type: 'online'; game: L['game'] | null }
  | { type: 'sheet'; sheet: 'settings' | 'feedback' }
  | { type: 'close'; page: 'profile' | 'stats' | 'online' | 'sheet' }
  /** Stats' list of people leads to the Online page in its place. */
  | { type: 'people' }
  | { type: 'launched' }
  | { type: 'splashDone' };

export const startNav = <L extends Launch>(game: L['game'] | null, splashOver: boolean): Nav<L> => ({
  game,
  launch: null,
  profile: false,
  stats: null,
  online: null,
  splashOver,
  sheet: null,
});

const bare = <L extends Launch>(nav: Nav<L>): Nav<L> => ({ ...nav, profile: false, stats: null, online: null, sheet: null });

export function navigate<L extends Launch>(nav: Nav<L>, intent: NavIntent<L>): Nav<L> {
  switch (intent.type) {
    case 'open':
      return { ...bare(nav), splashOver: true, game: intent.game, launch: intent.launch ?? null };
    case 'outside':
      return {
        ...bare(nav),
        splashOver: nav.splashOver || intent.launch.to === 'match',
        game: intent.launch.game,
        launch: intent.launch,
      };
    case 'games':
      return { ...nav, profile: false, splashOver: true, game: null, launch: null };
    case 'profile':
      return { ...nav, profile: true, sheet: null };
    case 'stats':
      return { ...nav, stats: { game: intent.game } };
    case 'online':
      return { ...nav, online: { game: intent.game } };
    case 'sheet':
      return { ...nav, sheet: intent.sheet };
    case 'close':
      return { ...nav, [intent.page]: intent.page === 'profile' ? false : null };
    case 'people':
      return { ...nav, stats: null, online: { game: null } };
    case 'launched':
      return nav.launch ? { ...nav, launch: null } : nav;
    case 'splashDone':
      return nav.splashOver ? nav : { ...nav, splashOver: true };
  }
}

/** The page Android's back closes first: the one drawn on top. */
export function topPage(nav: Nav<Launch>): 'online' | 'stats' | 'profile' | null {
  return nav.online ? 'online' : nav.stats ? 'stats' : nav.profile ? 'profile' : null;
}

/**
 * The shell's navigation. Android's back closes the page on top; the profile's own `leave` may
 * first close something of its own.
 */
export function useNavigation<L extends Launch>(initial: () => Nav<L>) {
  const [nav, go] = useReducer(navigate<L>, undefined, initial);
  const leaveProfile = useRef<() => void>(() => go({ type: 'close', page: 'profile' }));
  const top = topPage(nav);
  useEffect(() => {
    if (!top) return;
    // Added as the top page changes, so it comes before the open game's own.
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (top === 'profile') leaveProfile.current();
      else go({ type: 'close', page: top });
      return true;
    });
    return () => listener.remove();
  }, [top]);
  return { nav, go, leaveProfile };
}
