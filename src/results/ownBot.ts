/**
 * The player's own bot, as the phone keeps it: a switch per game, and the lessons its games teach. Nothing
 * else is kept, since the bot is learned from the games when it is wanted (`src/learn/own.ts`). Turning it
 * off removes the switch and nothing of the player's games.
 */
import 'expo-sqlite/localStorage/install';
import type { Lesson } from '../learn/own';
import { loadFinished } from './finished';

const keyOf = (game: string) => `${game}.ownBot`;

/** What the player chose about their own bot, besides having one. */
export interface OwnOptions {
  /** It plays the move the player would most likely play, in place of drawing among good moves. */
  steady: boolean;
  /** It answers after about as long as the player takes over a move; off by default, since the move is the same either way. */
  paced: boolean;
}

const DEFAULTS: OwnOptions = { steady: false, paced: false };

/** The choices for the game's own bot, or null while it is off. */
export function ownBotOptions(game: string): OwnOptions | null {
  try {
    const v = localStorage.getItem(keyOf(game));
    if (v === null || !v.startsWith('on')) return null;
    const flags = v.slice(3).split(',');
    return { steady: flags.includes('steady'), paced: flags.includes('paced') };
  } catch {
    return null;
  }
}

export const ownBotOn = (game: string) => ownBotOptions(game) !== null;

/** Turning it on keeps a mark with the choices; turning it off removes every trace of it. */
export function setOwnBot(game: string, on: boolean, options: OwnOptions = DEFAULTS) {
  try {
    const flags = [...(options.steady ? ['steady'] : []), ...(options.paced ? ['paced'] : [])];
    if (on) localStorage.setItem(keyOf(game), flags.length ? `on:${flags.join(',')}` : 'on');
    else localStorage.removeItem(keyOf(game));
  } catch {
    // The switch stays as it was.
  }
}

/**
 * What the player's games against the bot teach, finished or left unfinished and under the rules now in
 * force: their own moves. Face to face games belong to no one player, so they are left out.
 */
export function lessonsOf(game: string, rules: number): Lesson[] {
  return loadFinished(game)
    .filter((r) => r.mode === 'bot' && r.you !== null && r.rules === rules && Array.isArray(r.moves))
    .map((r) => ({ you: r.you!, moves: r.moves, ...(r.moveTimes ? { moveTimes: r.moveTimes } : {}) }));
}
