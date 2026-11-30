import goShortcut from '../../assets/shortcut-go.png';
import gomokuShortcut from '../../assets/shortcut-gomoku.png';
import millShortcut from '../../assets/shortcut-mill.png';
import chessShortcut from '../../assets/shortcut-chess.png';
import xiangqiShortcut from '../../assets/shortcut-xiangqi.png';
import checkersShortcut from '../../assets/shortcut-checkers.png';
import reversiShortcut from '../../assets/shortcut-reversi.png';
import { build } from '../config';
import { phrase } from '../ui/i18n';
import { goSummary } from './go/summary';
import { goFamily, goStats } from './go/stats';
import { ownFit } from './go/ownBot';
import { GoScreen } from './go/GoScreen';
import { GoStatsHeader, GoStatsList } from './go/Profile';
import { goOnline } from './go/online/goOnline';
import { GoAskOptions } from './go/AskOptions';
import { markStartPending, takeStartPending } from './go/prefs';
import { goHistory } from './go/historySync';
import { gomokuEntry } from './gomoku/game';
import { GoEmblem } from './go/Emblem';
import { GomokuEmblem } from './gomoku/Emblem';
import { millEntry } from './mill/game';
import { MillEmblem } from './mill/Emblem';
import { chessEntry } from './chess/game';
import { ChessEmblem } from './chess/Emblem';
import { xiangqiEntry } from './xiangqi/game';
import { XiangqiEmblem } from './xiangqi/Emblem';
import { checkersEntry } from './checkers/game';
import { CheckersEmblem } from './checkers/Emblem';
import { reversiEntry } from './reversi/game';
import { ReversiEmblem } from './reversi/Emblem';
import type { GameEntry, GameId, LaunchDestination } from './types';

/** Every game the code holds, one per id in `ids.json`. A build holds the ones `build.games` lists. */
export const ALL_GAMES: readonly GameEntry[] = [
  {
    id: 'go',
    name: phrase('Go'),
    Screen: GoScreen,
    Emblem: GoEmblem,
    icon: goShortcut,
    StatsHeader: GoStatsHeader,
    StatsList: GoStatsList,
    summary: goSummary,
    stats: goStats,
    ownFit,
    family: goFamily,
    history: goHistory,
    onReturning: (returning) => (returning ? markStartPending() : void takeStartPending()),
    online: goOnline,
    sides: { labels: [phrase('You play Black'), phrase('You play White')], first: phrase('Black plays first.') },
    AskOptions: GoAskOptions,
  },
  {
    id: 'gomoku',
    name: phrase('Gomoku'),
    Emblem: GomokuEmblem,
    icon: gomokuShortcut,
    ...gomokuEntry,
    sides: { labels: [phrase('You play Black'), phrase('You play White')], first: phrase('Black plays first.') },
  },
  {
    id: 'mill',
    name: phrase('Nine Men’s Morris'),
    Emblem: MillEmblem,
    icon: millShortcut,
    ...millEntry,
    sides: { labels: [phrase('You play White'), phrase('You play Black')], first: phrase('White plays first.') },
  },
  {
    id: 'chess',
    name: phrase('Chess'),
    Emblem: ChessEmblem,
    icon: chessShortcut,
    ...chessEntry,
    sides: { labels: [phrase('You play White'), phrase('You play Black')], first: phrase('White plays first.') },
  },
  {
    id: 'xiangqi',
    name: phrase('Chinese chess'),
    Emblem: XiangqiEmblem,
    icon: xiangqiShortcut,
    ...xiangqiEntry,
    sides: { labels: [phrase('You play Red'), phrase('You play Black')], first: phrase('Red plays first.') },
  },
  {
    id: 'checkers',
    name: phrase('Checkers'),
    Emblem: CheckersEmblem,
    icon: checkersShortcut,
    ...checkersEntry,
    sides: { labels: [phrase('You play Black'), phrase('You play White')], first: phrase('Black plays first.') },
  },
  {
    id: 'reversi',
    name: phrase('Reversi'),
    Emblem: ReversiEmblem,
    icon: reversiShortcut,
    ...reversiEntry,
    sides: { labels: [phrase('You play Black'), phrase('You play White')], first: phrase('Black plays first.') },
  },
];

/** The entries of `ids`, in that order. */
export function chooseGames(all: readonly GameEntry[], ids: readonly GameId[]): GameEntry[] {
  const chosen = ids.map((id) => all.find((g) => g.id === id)).filter((g): g is GameEntry => !!g);
  if (!chosen.length) throw new Error(`No game of this build is known: ${ids.join(', ')}`);
  return chosen;
}

/** The registry: the one place that imports the games. */
export const GAMES: readonly GameEntry[] = chooseGames(ALL_GAMES, build.games);

/** The build's games with online play, for the shell's family to load. */
export const ONLINE_GAMES = GAMES.flatMap((g) => (g.online ? [[g.id, g.online] as const] : []));

export const gameEntry = (id: GameId): GameEntry | undefined => GAMES.find((g) => g.id === id);

/** The destination a link or a notification names, or null when it names a game this build lacks. */
export function destinationOf(outside: { game: GameId; id?: string }): LaunchDestination | null {
  if (!gameEntry(outside.game)) return null;
  return outside.id ? { to: 'match', game: outside.game, id: outside.id } : { to: 'game', game: outside.game };
}
