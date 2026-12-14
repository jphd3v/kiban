/**
 * What a seated game (two colours taking turns: Gomoku, Nine Men's Morris, chess, xiangqi, checkers,
 * Reversi) gives the shared screen: its rules, its wording, its board and how a move is entered.
 */
import type { ComponentType, ReactNode } from 'react';
import type { Api } from '../../net/api';
import type { GameOnline } from '../../net/onlineGames';
import type { SeatedApi, SeatedLoad, SeatedRow } from '../../net/seated';
import type { Match, MatchRules } from '../../net/useMatch';
import type { FamilyLoad } from '../../results/family';
import type { StatsLoad } from '../../results/stats';
import type { SoundCue } from '../../ui/sound';
import type { Learnable, OwnLearned } from '../../learn/own';
import type { StatsSource } from '../types';

/** A position, as far as the shared screen reads it. */
export interface SeatedState<C extends string> {
  moves: readonly { color: C; kind?: string }[];
  toPlay: C;
  result?: { winner: C | null; reason: string } | null;
}

/** Who the game on this phone is against: the bot, or a second player on the same phone. */
export type Opponent = 'bot' | 'human';

/** The game on this phone as it is stored. */
export interface Saved<C extends string, M = unknown> {
  opponent: Opponent;
  /** The player's colour against the bot; the first colour in a game face to face. */
  you: C;
  /** Picks among the bot's equal moves, so a game keeps its bot across a restart. */
  seed: number;
  moves: readonly M[];
  /** Given when the game starts, so its finished record is kept once; absent in older saves. */
  id?: string;
  /** When the first move was made. */
  startedAt?: string;
  /** A move was taken back during the game. */
  tookBack?: true;
  /** The bot's level, in a game whose bot has levels; absent in older saves, which are at the game's start level. */
  level?: number;
  /** The bot is the player's own, learned from their games; absent for the regular bot. */
  model?: 'own';
  /** The player's own bot plays the move they would most likely play, not a draw among good ones. */
  steady?: true;
  /** The player's own bot answers after about as long as the player takes. */
  paced?: boolean;
  /** What the player's own bot had learned from when the game began. */
  learned?: OwnLearned;
}

/** A game's backend: the family's seated games plus its own move. */
export type GameApi<C extends string, Row extends SeatedRow<C>, T> = SeatedApi<C, Row> & {
  play(id: string, n: number, turn: T): Promise<void>;
};

/** What the board needs to know about the game on screen. */
export interface BoardInput<C extends string, T, G> {
  /** The position shown: the latest, or an earlier one looked back at. */
  game: G | null;
  /** The player holding the phone may move now. */
  canAct: boolean;
  /** An online game is shown at an earlier move: a tap returns it to the latest. */
  looking: boolean;
  onLatest: () => void;
  /** A turn may have already sounded in part, at a mill or a fork in a jump. */
  commit: (turn: T, started?: T) => boolean;
  playSounds: (sounds: SoundCue[]) => void;
  still: boolean;
  /** The colour at the bottom of the screen. */
  you: C;
  /** Two players at one phone, across it from each other. */
  facing: boolean;
  /** Changes whenever the shown position does: a turn being entered belongs to one position. */
  turnKey: string;
}

/** A player's card as the shared screen fills it; the game adds what it counts. */
export interface CardProps<C extends string> {
  color: C;
  name: string;
  avatar: string | null;
  onPress?: () => void;
  active: boolean;
  thinking: boolean;
}

/** The game's part of the screen, from its `useBoard`. */
export interface BoardView<C extends string> {
  board: (width: number) => ReactNode;
  /** What the player to play does next, or the step of a turn in progress; shown while they may move. */
  hint: string | null;
  card: (props: CardProps<C>) => ReactNode;
  /** The game's own section in Settings, above sound. */
  settings?: ReactNode;
  /** A sheet a turn may open, a promotion's choice say. */
  sheet?: ReactNode;
}

/** Who a sentence about the game on screen speaks of. */
export type Players<C extends string, Row, G> =
  { mode: Opponent; you: C } | { mode: 'online'; match: Match<C, Row, G>; nameOf: (id: string | null) => string | undefined };

export interface SeatedGame<C extends string, T, G extends SeatedState<C>, Row extends SeatedRow<C>> {
  id: string;
  /** The colours, the one that moves first first. */
  colors: readonly [C, C];
  rules: {
    version: number;
    newGame: () => G;
    play: (game: G, turn: T) => { ok: true; state: G } | { ok: false };
    replay: (moves: readonly never[]) => G;
    resign: (game: G, loser: C) => G;
    /** The position as text, for the record and reports. */
    toText: (game: G) => string;
  };
  bot: (game: G, seed: number, level: number) => T;
  /** Present when the bot has levels: how many, and the one that plays as the bot always has (a game saved before levels keeps it; setup opens on level 1). */
  levels?: { count: number; start: number };
  /** How the player's own bot learns this game from their kept games; absent while it can't. */
  learn?: Learnable<T, G>;
  /** How long the bot seems to think before a move. */
  botDelay?: (game: G, before?: G) => number;
  /** The last move, in time order. The screen adds the result or online chime. */
  sounds: (before: G, after: G, still: boolean, started?: T) => SoundCue[];
  words: {
    title: () => string;
    /** The move in board coordinates. A resignation has no place on the board. */
    notation: (move: G['moves'][number]) => string | null;
    goal: () => string;
    firstHint: () => string;
    /** The ways to play's side choice: You play Black. */
    side: (c: C) => string;
    /** A colour's player face to face: Black. */
    player: (c: C) => string;
    /** Face to face, resigning for the colour to play. */
    resign: (c: C) => string;
    result: (local: { opponent: Opponent; you: C }, game: G, result: NonNullable<G['result']>) => string;
    /** An online game that is not being played: waiting to start, or over. */
    status: (match: Match<C, Row, G>, nameOf: (id: string | null) => string | undefined) => string;
    /** A line about the last move the cards don't show, a pass say. */
    note?: (game: G, players: Players<C, Row, G>) => string | null;
    /** The move number the menu shows. */
    moveNumber?: (game: G) => number;
  };
  /** The board's width on a screen this size, within the height left by the players and controls. */
  boardWidth: (width: number, height: number, room: number) => number;
  useBoard: (input: BoardInput<C, T, G>) => BoardView<C>;
  RulesSheet: ComponentType<{ visible: boolean; onClose: () => void }>;
  load: () => { saved: Saved<C>; game: G } | null;
  save: (saved: Saved<C>) => void;
  api: (connection: Api) => GameApi<C, Row, T>;
  /** Its online play, for the shell; the screen reads its last load through it. */
  online: GameOnline<SeatedLoad<Row>>;
  matchRules: MatchRules<G>;
  stats: (source: StatsSource) => Promise<StatsLoad>;
  family: (source: StatsSource) => Promise<FamilyLoad>;
}
