/**
 * The game's sound effects (assets/sounds, made by scripts/make-sounds.mjs) and the
 * player's on/off choice, which is remembered on the phone. Sounds mix with other audio
 * and never take audio focus.
 */
import 'expo-sqlite/localStorage/install';
import { createAudioPlayer, preload, setAudioModeAsync } from 'expo-audio';
import capture from '../../assets/sounds/capture.wav';
import captureMany from '../../assets/sounds/captureMany.wav';
import check from '../../assets/sounds/check.wav';
import counter from '../../assets/sounds/counter.wav';
import crown from '../../assets/sounds/crown.wav';
import disc from '../../assets/sounds/disc.wav';
import end from '../../assets/sounds/end.wav';
import flip from '../../assets/sounds/flip.wav';
import flipPair from '../../assets/sounds/flipPair.wav';
import flips from '../../assets/sounds/flips.wav';
import illegal from '../../assets/sounds/illegal.wav';
import pass from '../../assets/sounds/pass.wav';
import piece from '../../assets/sounds/piece.wav';
import slide from '../../assets/sounds/slide.wav';
import stone from '../../assets/sounds/stone.wav';
import take from '../../assets/sounds/take.wav';
import tick from '../../assets/sounds/tick.wav';
import tile from '../../assets/sounds/tile.wav';
import turn from '../../assets/sounds/turn.wav';
import undo from '../../assets/sounds/undo.wav';
import win from '../../assets/sounds/win.wav';

const SOURCES = {
  stone,
  capture,
  captureMany,
  check,
  counter,
  crown,
  disc,
  flip,
  flipPair,
  flips,
  illegal,
  pass,
  piece,
  slide,
  take,
  tile,
  turn,
  tick,
  win,
  end,
  undo,
} satisfies Record<string, number>;

export type SoundName = keyof typeof SOURCES;
export type SoundCue = { name: SoundName; delay: number };
export const cue = (name: SoundName, delay = 0): SoundCue => ({ name, delay });

const KEY = 'go.sound';
let enabled = readEnabled();
const players = new Map<SoundName, ReturnType<typeof createAudioPlayer>>();

function readEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Preload the small WAVs, not a native player and media session for every sound in every game. */
export function loadSounds() {
  // Like other Android games, sound follows the media volume and ignores vibrate or silent ringer modes;
  // the speaker button in the app turns it off.
  void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' }).catch(() => {});
  for (const source of Object.values(SOURCES)) {
    try {
      void preload(source).catch(() => {});
    } catch {
      // A phone without audio output still plays the game.
    }
  }
}

export function play(name: SoundName) {
  if (!enabled) return;
  try {
    let player = players.get(name);
    if (player) void player.seekTo(0).catch(() => {});
    else {
      player = createAudioPlayer(SOURCES[name]);
      players.set(name, player);
    }
    player.play();
  } catch {
    // Sound is decoration: never let it interrupt the game.
  }
}

export function releaseSounds() {
  for (const player of players.values()) {
    try {
      player.remove();
    } catch {
      // A failed player must not keep the others alive.
    }
  }
  players.clear();
}

export const soundOn = () => enabled;

export function setSoundOn(on: boolean) {
  enabled = on;
  if (!on) releaseSounds();
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Not remembered, but still applies for this session.
  }
}
