import { BotNet, Level } from '../../../go/rating';
import { Color } from '../../../go/rules';
import type { BoardSize, BotLevel, Opponent } from '../../../go/session';
import type { OwnLearned } from '../../../go/saved';
import type { LobbyState } from '../online/lobby';
import type { Profile } from '../prefs';

/** `humanColor`, `bot`, `botNet` and `botModel`: the player's colour, and the bot's level, network and kind, against the bot. */
export type GameChanges = {
  opponent: Opponent;
  size: BoardSize;
  handicap: number;
  humanColor: Color;
  bot?: BotLevel;
  botNet?: BotNet;
  /** The bot plays like the player; absent for the usual bot. */
  botModel?: 'own';
  /** With `botModel`: it plays the move the player would most likely make. */
  botSteady?: true;
  /** With `botModel`: what it had learned from when the game began. */
  botLearned?: OwnLearned;
};

/** The family lobby, for Play online's count of games waiting for the player's move. */
export interface HubOnline {
  state: LobbyState;
  onRefresh: () => Promise<void>;
}

export interface HubProps {
  /**
   * The unfinished game Keep playing returns to, or null when there is none. There is one game at a time: an online
   * one (`opponent` null) waits on the Online page when another starts, but a game on this phone is given up.
   */
  current: { size: number; opponent: Opponent | null; moves: number; against?: string } | null;
  /** The settings of the game on this phone, which setup starts from. */
  currentSetup: {
    opponent: Opponent;
    size: BoardSize;
    handicap: number;
    humanColor: Color;
    bot?: BotLevel;
    botNet?: BotNet;
    botModel?: 'own';
    botSteady?: true;
    botLearned?: OwnLearned;
  };
  profile: Profile;
  /** The player's Go rank, shown beside their level when ranks are on. */
  rank: string | null;
  confirmMoves: boolean;
  /** The stones the player's rating calls for against the bot on a board. */
  botHandicap: (size: BoardSize, level: BotLevel, net: BotNet) => number;
  /** The bot level that suits the player on a board. */
  botLevelFor: (size: BoardSize, net: BotNet) => BotLevel;
  /** The bot's rank at a level on a board, as the player's rank is shown. */
  botRank: (size: BoardSize, level: BotLevel, net: BotNet) => string;
  /** Whether this phone can run the human-like network, so the player may choose it; without it the bot plays KataGo. */
  humanBot: boolean;
  /** Whether the player's Go level is known: given on this phone, or on its way from their account. */
  levelAsked: boolean;
  /** The player gave their level, asked before their first game against the bot: it sets their rating and the choices they start with. */
  onLevel: (level: Level) => void;
  /** The player chose a level anew: their rating starts again from it, on every phone of their account. */
  onRestartRating: (level: Level) => void;
  /** Whether the Coach is on, which makes a game against the bot unrated. */
  coach: boolean;
  /** Whether this phone can run the bot's network; without it there is no bot. */
  netBot: boolean;
  /** Keep playing: back to the game under the choices; absent when there is none to go back to. */
  onResume?: () => void;
  /** Starts a game; `confirmMoves` sets tap twice to place, and `beginner` switches on the Coach and Territory. */
  onStartGame: (changes: GameChanges, extras: { confirmMoves: boolean; beginner?: boolean }) => void;
  /** Null when this build has no server for online play. */
  online: HubOnline | null;
}
