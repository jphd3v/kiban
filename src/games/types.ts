import type { ComponentType, ReactNode } from 'react';
import type { ImageSourcePropType } from 'react-native';
import type { Account, Api } from '../net/api';
import type { AskOptionsProps, GameOnline } from '../net/onlineGames';
import type { PushPermission } from '../account/push';
import type { IdentityState } from '../screens/useIdentity';
import type { FamilyLoad } from '../results/family';
import type { OwnFit } from '../learn/own';
import type { StatsLoad } from '../results/stats';

export type GameId = string;

export type { PushPermission };

/** The phone's notifications, which the shell keeps; a game asks for them when its first online game starts. */
export interface PushControl {
  permission: PushPermission | null;
  /** Asks the player to allow notifications, unless they answered for good, and sends the phone's address. */
  ask: () => Promise<void>;
  /** Asks, or opens the phone's settings when the player refused for good. */
  turnOn: () => Promise<void>;
}

/**
 * Where a launch from outside a game (a link, a notification, a shortcut) leads. A launch names its
 * destination, so it never falls back to whichever game opens by default.
 */
export type LaunchDestination =
  /** A game, at its setup or its saved game. */
  | { to: 'game'; game: GameId }
  /** A particular online game. */
  | { to: 'match'; game: GameId; id: string }
  /** The game in progress, as the game's own Continue opens it. */
  | { to: 'resume'; game: GameId }
  /** A finished game kept on the phone, shown at its result, as Stats opens it. */
  | { to: 'review'; game: GameId; id: string };

/** What the shell hands the screen of the game a launch names. */
export interface GameScreenProps {
  Emblem?: GameEntry['Emblem'];
  account: Account | null;
  /** The account's connection to the backend, or null when signed out or without a server. */
  connection: Api | null;
  /** The build has a server to play on, whether or not the player is signed in. */
  hasBackend: boolean;
  /** The phone's notifications. */
  push: PushControl;
  /** Who the player is, for every game, with their family. */
  identity: IdentityState;
  /** A launch for this game, to be acted on once and then reported through `onLaunched`. */
  launch: LaunchDestination | null;
  onLaunched: () => void;
  /** A page of the shell (the welcome, the splash) is over the game: the game opens none of its own menus meanwhile. */
  covered?: boolean;
  /** The shell's part of the Settings page, which the game shows after its own sections. */
  settings?: ReactNode;
  /** Leads back to the Games screen. */
  onGames: () => void;
  /** Opens Stats at this game. */
  onStats?: () => void;
  /** Opens the player's profile, where they change their name and animal. */
  onProfile?: () => void;
  /** Opens the Online page at this game, where its online games are listed and asked for; the shell leads an invitation to its inbox through `onGames`. */
  onOnline?: () => void;
}

/** What the shell may know of a game without opening it: enough for the Games screen. */
export interface GameSummary {
  /** The game has a saved game to continue. */
  inProgress: boolean;
  opponent?: 'human' | 'bot' | 'online';
}

/** A game's part of the shared profile, loaded without mounting its screen. */
export interface GameProfileProps {
  account: Account | null;
  connection: Api | null;
  canJoin: boolean;
  identity: IdentityState;
}

/** What a game needs to load its results for Stats, without its screen mounted. */
export interface StatsSource {
  account: Account | null;
  connection: Api | null;
  /** The player's id in the family, once they joined one. */
  me: string | null;
  /** Everyone in the family, by id. */
  members: readonly string[];
}

/** One game of the registry: everything the shell knows about it. */
export interface GameEntry {
  id: GameId;
  /** The game's name as the Games screen shows it, a key for `t()`. */
  name: string;
  Screen: ComponentType<GameScreenProps>;
  /** The game's launcher shortcut picture, full-bleed at 432 px; without it the shortcut shows the app's icon. */
  icon?: ImageSourcePropType;
  /** The game as a small sketch, square at `size`: on the app's splash and beside its name on the Games screen. */
  Emblem?: ComponentType<{ size: number }>;
  /**
   * The player signed in as someone who has played before (true): the game's own data (Go's level) comes from
   * the account. False when that account turned out to have no profile after all, and the player starts as new.
   */
  onReturning?: (returning: boolean) => void;
  /** Read from the game's own saved data, so it is true while the game's screen is not mounted. */
  summary: (account: Account | null) => GameSummary;
  /**
   * A game that keeps its own records rather than the shared ones (Go): their sync, which the shell runs with
   * the shared one, at start, on return to the app and on joining the family, whether the game is open or not.
   */
  history?: (connection: Api, account: string) => { sync(): Promise<void> };
  /** The game's results, for Stats. */
  stats?: (source: StatsSource) => Promise<StatsLoad>;
  /** How well the player's own bot knows them, tried on their latest games; null while there are too few. Absent for a game with no such bot. */
  ownFit?: () => Promise<OwnFit | null>;
  /** The family's finished online games of this game, for Stats' Family tab; rejects when they can't be read. */
  family?: (source: StatsSource) => Promise<FamilyLoad>;
  /** What only this game shows at the top of its Stats, such as Go's level and rank. */
  StatsHeader?: ComponentType<GameProfileProps>;
  /** The game's own list of finished games in Stats, in place of the shared one; `onOpen` shows one on the board. */
  StatsList?: ComponentType<GameProfileProps & { onOpen: (id: string) => void }>;
  /** The game's online play: the shell's family loads its online games with each refresh. */
  online?: GameOnline;
  /** The sides to choose between when asking someone to play online, the one that moves first first, and the line that says who starts; keys for `t()`. */
  sides?: { labels: readonly [string, string]; first: string };
  /** The game's own choices when asking someone to play, under the side: Go's board size and handicap. */
  AskOptions?: ComponentType<AskOptionsProps>;
}
