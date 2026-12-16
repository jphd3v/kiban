#!/usr/bin/env node
// Synthesises the game's sound effects into assets/sounds/*.wav: `npm run sounds`.
// Everything is computed from fixed seeds, so the files are identical on every run;
// scripts/tests/sounds.test.mjs checks that the committed files match this script.
// Change a sound here, run the script, listen, and commit both.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const RATE = 22050;

/** Seeded noise in [-1, 1], so "random" textures never change between runs. */
function noise(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

const samples = (seconds) => new Float64Array(Math.round(seconds * RATE));

/** Adds a decaying sine "bell" partial starting at `at` seconds. */
function tone(out, { at = 0, freq, decay, gain, attack = 0.004 }) {
  const start = Math.round(at * RATE);
  for (let i = 0; start + i < out.length; i++) {
    const t = i / RATE;
    const env = Math.min(1, t / attack) * Math.exp(-t / decay);
    if (env < 1e-4 && t > attack) break;
    out[start + i] += gain * env * Math.sin(2 * Math.PI * freq * t);
  }
}

/**
 * Adds a short knock: noise through a resonant band-pass (the wood) plus a low thump
 * (the board). `bright` sets the resonance, `decay` how long it rings.
 */
function knock(out, { at = 0, bright, decay, gain, seed, thump = 0.5 }) {
  const rnd = noise(seed);
  const start = Math.round(at * RATE);
  const w = (2 * Math.PI * bright) / RATE;
  const q = 9;
  const alpha = Math.sin(w) / (2 * q);
  const [b0, b2, a0, a1, a2] = [alpha, -alpha, 1 + alpha, -2 * Math.cos(w), 1 - alpha];
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; start + i < out.length; i++) {
    const t = i / RATE;
    const env = Math.exp(-t / decay);
    if (env < 1e-4) break;
    const x = rnd() * Math.exp(-t / 0.004);
    const y = (b0 * x + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    const low = thump * Math.sin(2 * Math.PI * 140 * t) * Math.exp(-t / 0.025);
    out[start + i] += gain * (y * 6 * env + low);
  }
}

function normalise(out, peak) {
  let max = 0;
  for (const v of out) max = Math.max(max, Math.abs(v));
  // Short fade at the end so playback never clicks.
  const fade = Math.min(out.length, Math.round(0.01 * RATE));
  for (let i = 0; i < out.length; i++) {
    out[i] = (out[i] / max) * peak;
    if (i >= out.length - fade) out[i] *= (out.length - i) / fade;
  }
  return out;
}

/** The board resonates below the piece. Its rim touches first, then the flat of the base. */
function landing({ body, rim, bright, seed, bounce, peak }) {
  const out = samples(0.19);
  knock(out, { bright, decay: 0.012, gain: 0.72, seed, thump: 0 });
  knock(out, { at: bounce, bright: bright * 0.71, decay: 0.009, gain: 0.36, seed: seed + 1, thump: 0 });
  tone(out, { freq: rim, gain: 0.33, decay: 0.011, attack: 0.0005 });
  tone(out, { at: bounce, freq: body, gain: 0.54, decay: 0.021, attack: 0.001 });
  tone(out, { at: bounce, freq: body * 1.63, gain: 0.22, decay: 0.014, attack: 0.001 });
  tone(out, { at: bounce, freq: 183, gain: 0.29, decay: 0.027, attack: 0.002 });
  return normalise(out, peak);
}

/** A soft mallet: the higher partials die away well before the note does. */
function bell(out, at, freq, decay, gain = 1) {
  tone(out, { at, freq, decay, gain, attack: 0.008 });
  tone(out, { at, freq: freq * 2.003, decay: decay * 0.43, gain: gain * 0.22 });
  tone(out, { at, freq: freq * 3.98, decay: decay * 0.14, gain: gain * 0.075, attack: 0.002 });
}

/** A disc tips onto its edge and settles. A handful turn in a short ripple, never a long roll. */
function flips(count) {
  const out = samples(0.11 + (count - 1) * 0.052);
  for (let i = 0; i < count; i++) {
    const at = i * 0.052;
    const gain = 1 - i * 0.13;
    knock(out, { at, bright: 3150 - i * 170, decay: 0.009, gain: gain * 0.45, seed: 90 + i, thump: 0 });
    knock(out, { at: at + 0.026, bright: 1870 + i * 110, decay: 0.011, gain, seed: 95 + i, thump: 0.12 });
    tone(out, { at: at + 0.026, freq: 740 - i * 32, gain: gain * 0.4, decay: 0.01, attack: 0.001 });
  }
  return normalise(out, 0.45);
}

export const SOUNDS = {
  /** A stone placed on the board: a short, bright clack. */
  stone() {
    const out = samples(0.16);
    knock(out, { bright: 2600, decay: 0.03, gain: 1, seed: 1, thump: 0.6 });
    knock(out, { at: 0.004, bright: 4200, decay: 0.012, gain: 0.35, seed: 2, thump: 0 });
    tone(out, { freq: 486, decay: 0.019, gain: 0.26, attack: 0.001 });
    return normalise(out, 0.74);
  },
  /** Felt under a chess piece, a lacquered xiangqi tile, a wooden counter and a Reversi disc. */
  piece: () => landing({ body: 328, rim: 845, bright: 1550, seed: 60, bounce: 0.006, peak: 0.68 }),
  tile: () => landing({ body: 440, rim: 1210, bright: 2410, seed: 62, bounce: 0.003, peak: 0.69 }),
  counter: () => landing({ body: 532, rim: 1420, bright: 1940, seed: 64, bounce: 0.007, peak: 0.64 }),
  disc: () => landing({ body: 615, rim: 1770, bright: 2880, seed: 66, bounce: 0.002, peak: 0.55 }),
  flip: () => flips(1),
  flipPair: () => flips(2),
  flips: () => flips(3),
  /** A light brush across the grain as the piece starts moving. */
  slide() {
    const out = samples(0.23);
    const rnd = noise(70);
    let grain = 0;
    let low = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / RATE;
      grain += 0.27 * (rnd() - grain);
      low += 0.09 * (grain - low);
      out[i] = (grain - low) * Math.min(1, t / 0.012) * Math.exp(-t / 0.051);
    }
    return normalise(out, 0.22);
  },
  /** Two wooden rims meet, then the captured piece comes away. */
  take() {
    const out = samples(0.15);
    knock(out, { bright: 2350, decay: 0.015, gain: 1, seed: 72, thump: 0.12 });
    knock(out, { at: 0.032, bright: 1620, decay: 0.018, gain: 0.65, seed: 73, thump: 0.19 });
    tone(out, { freq: 975, gain: 0.4, decay: 0.017, attack: 0.001 });
    return normalise(out, 0.58);
  },
  check() {
    const out = samples(0.38);
    bell(out, 0, 880, 0.09);
    bell(out, 0.008, 659, 0.08, 0.45);
    return normalise(out, 0.26);
  },
  /** A small rising third for a crown or promotion. */
  crown() {
    const out = samples(0.43);
    bell(out, 0, 659, 0.085);
    bell(out, 0.084, 784, 0.105);
    return normalise(out, 0.28);
  },
  /** A few stones lifted off: light clicks close together. */
  capture() {
    const out = samples(0.3);
    [0, 0.055, 0.12].forEach((at, i) =>
      knock(out, { at, bright: 3400 + i * 400, decay: 0.018, gain: 0.7 - i * 0.12, seed: 10 + i, thump: 0.1 }),
    );
    return normalise(out, 0.7);
  },
  /** Many stones lifted off: a longer rattle. */
  captureMany() {
    const out = samples(0.55);
    for (let i = 0; i < 8; i++) {
      knock(out, {
        at: i * 0.045 + (i % 3) * 0.008,
        bright: 3000 + (i % 4) * 450,
        decay: 0.016,
        gain: 0.8 - i * 0.06,
        seed: 20 + i,
        thump: 0.08,
      });
    }
    return normalise(out, 0.75);
  },
  /** A refused move: a soft, low two-note "nope". */
  illegal() {
    const out = samples(0.3);
    tone(out, { freq: 330, decay: 0.07, gain: 0.6 });
    tone(out, { at: 0.11, freq: 247, decay: 0.09, gain: 0.6 });
    return normalise(out, 0.32);
  },
  /** A pass: one soft, low tone that fades in, quieter than the other sounds. */
  pass() {
    const out = samples(0.5);
    tone(out, { freq: 330, decay: 0.14, gain: 1, attack: 0.03 });
    tone(out, { freq: 660, decay: 0.07, gain: 0.12, attack: 0.03 });
    return normalise(out, 0.24);
  },
  /** A move taken back: a soft, low tap, quieter than placing a stone. */
  undo() {
    const out = samples(0.12);
    knock(out, { bright: 1500, decay: 0.022, gain: 1, seed: 50, thump: 0.4 });
    return normalise(out, 0.3);
  },
  /** A hollow wooden note for the other player's move. */
  turn() {
    const out = samples(0.39);
    knock(out, { bright: 1780, decay: 0.016, gain: 0.21, seed: 407, thump: 0.15 });
    tone(out, { freq: 587.33, decay: 0.084, gain: 1, attack: 0.004 });
    tone(out, { freq: 587.33 * 2.01, decay: 0.03, gain: 0.19, attack: 0.002 });
    tone(out, { freq: 587.33 * 3.93, decay: 0.017, gain: 0.1, attack: 0.002 });
    return normalise(out, 0.27);
  },
  /** One point of territory counted. */
  tick() {
    const out = samples(0.04);
    tone(out, { freq: 2093, decay: 0.008, gain: 1, attack: 0.001 });
    return normalise(out, 0.3);
  },
  /** A win: a rising arpeggio. */
  win() {
    const out = samples(1.3);
    [523, 659, 784, 1047].forEach((freq, i) => bell(out, i * 0.11, freq, 0.23, 1 - i * 0.06));
    bell(out, 0.33, 392, 0.28, 0.6);
    return normalise(out, 0.46);
  },
  /** The game ended otherwise: calm, falling bells. */
  end() {
    const out = samples(1);
    bell(out, 0, 659, 0.18);
    bell(out, 0.16, 523, 0.25);
    return normalise(out, 0.31);
  },
};

/** 16-bit mono PCM WAV. */
export function wav(data) {
  const buf = Buffer.alloc(44 + data.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + data.length * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(data.length * 2, 40);
  data.forEach((v, i) => buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return buf;
}

export function writeSounds(dir) {
  mkdirSync(dir, { recursive: true });
  for (const [name, make] of Object.entries(SOUNDS)) writeFileSync(join(dir, `${name}.wav`), wav(make()));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  writeSounds('assets/sounds');
  console.log(`Wrote ${Object.keys(SOUNDS).length} sounds to assets/sounds/.`);
}
