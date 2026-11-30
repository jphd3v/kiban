#!/usr/bin/env node
// Draws the app icons into assets/: `npm run icons`. Kiban's, for any two-player board game: a board
// sketched in ink on torn paper, with three pieces, on a warm table. Go's shortcut and the
// favicon: a black and a white stone on a corner of the wooden board, in the app's own colours
// (src/ui/theme.ts, src/ui/Stone.tsx).
// The Dev and Local builds get a badge, so the builds can be told apart on a phone.
// Change the drawing here, run the script, look at the PNGs, and commit both.
import { Resvg } from '@resvg/resvg-js';
import { writeFileSync } from 'node:fs';

const FONT = 'node_modules/@expo-google-fonts/inter/800ExtraBold/Inter_800ExtraBold.ttf';
const MINCHO = 'node_modules/@expo-google-fonts/shippori-mincho/800ExtraBold/ShipporiMincho_800ExtraBold.ttf';
const wood = { light: '#E8BC7C', dark: '#C38D4C', grid: '#4A3117', accent: '#F2A93B', ink: '#1C1306' };

// Everything is drawn on a 108-unit canvas, the size of an Android adaptive icon in dp.
// Launchers crop it to a shape inside the middle 72 units, so the stones stay in there.
const VIEW = 108;
const C = VIEW / 2;
const STEP = 26;
const lines = [-3, -2, -1, 0, 1, 2].map((k) => C - STEP / 2 + k * STEP);

const svg = (body, size) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${VIEW} ${VIEW}">${body}</svg>`;

const board = () => `
  <defs>
    <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${wood.light}"/>
      <stop offset="1" stop-color="${wood.dark}"/>
    </linearGradient>
  </defs>
  <rect width="${VIEW}" height="${VIEW}" fill="url(#wood)"/>
  ${lines.map((p) => `<line x1="${p}" y1="0" x2="${p}" y2="${VIEW}" stroke="${wood.grid}" stroke-width="1.4" stroke-opacity="0.85"/>`).join('')}
  ${lines.map((p) => `<line x1="0" y1="${p}" x2="${VIEW}" y2="${p}" stroke="${wood.grid}" stroke-width="1.4" stroke-opacity="0.85"/>`).join('')}`;

/** One stone, shaded like the in-game Stone component. */
const stone = (color, x, y, r) => {
  const id = `g-${color}`;
  const stops =
    color === 'black'
      ? '<stop offset="0" stop-color="#6B6B6B"/><stop offset="0.35" stop-color="#262626"/><stop offset="1" stop-color="#040404"/>'
      : '<stop offset="0" stop-color="#FFFFFF"/><stop offset="0.55" stop-color="#EFEBE3"/><stop offset="1" stop-color="#BDB4A6"/>';
  return `
  <defs>
    <radialGradient id="${id}" cx="36%" cy="30%" r="${color === 'black' ? 70 : 75}%">${stops}</radialGradient>
    <radialGradient id="shadow-${color}" cx="50%" cy="50%" r="50%">
      <stop offset="0.6" stop-color="#000" stop-opacity="0.45"/><stop offset="1" stop-color="#000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <circle cx="${x + r * 0.1}" cy="${y + r * 0.16}" r="${r * 1.06}" fill="url(#shadow-${color})"/>
  <circle cx="${x}" cy="${y}" r="${r}" fill="url(#${id})"/>`;
};

// Two stones on neighbouring diagonal points: the first moves of a game.
const R = 12.4;
const black = [lines[3], lines[4]];
const white = [lines[4], lines[3]];
const stones = () => stone('black', ...black, R) + stone('white', ...white, R);

// Kiban: a game board sketched in ink on a torn scrap of paper, with a wash of amber, a black, a white and a
// red piece: the style of the game pictures on its splash and Games screen (src/ui/sketch.tsx), on the app's
// scrap lying on a warm table. The table is the whole background, so whatever shape a launcher crops the icon
// to, no dark edge shows. Seeded, so every run draws the same wobble.
const table = () => `
  <defs>
    <radialGradient id="table" cx="50%" cy="45%" r="75%">
      <stop offset="0" stop-color="#EBC389"/><stop offset="1" stop-color="#CB9656"/>
    </radialGradient>
  </defs>
  <rect width="${VIEW}" height="${VIEW}" fill="url(#table)"/>`;
const sketch = { ink: '#2A2119', paper: '#F4EAD5', seal: '#B4372A', wash: '#E7B66A' };
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// `scale` shrinks the scrap about the middle: the adaptive icon's launcher circle (radius 36) must hold its corners.
const mark = (scale = 1) => {
  const random = seeded(7);
  const spread = (by) => (random() * 2 - 1) * by;
  const f = (v) => v.toFixed(2);
  // A closed smooth outline around a centre, each point pushed in or out by up to `rough` of the radius and
  // turned by up to `turn` radians; a piece turns its points little, so it stays round.
  const blob = (cx, cy, rx, ry, points = 9, rough = 0.12, turn = 0.25) => {
    const pts = Array.from({ length: points }, (_, i) => {
      const a = (i / points) * 2 * Math.PI + spread(turn);
      const k = 1 + spread(rough);
      return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
    });
    let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
    for (let i = 0; i < points; i++) {
      const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((k) => pts[(i + k + points) % points]);
      d += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
    }
    return `${d}Z`;
  };
  // A square with torn edges.
  const deckle = (x, y, w, h, step = 3) => {
    const corners = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
    const pts = [];
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % 4];
      const n = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / step);
      for (let k = 0; k < n; k++)
        pts.push([from[0] + ((to[0] - from[0]) * k) / n + spread(0.7), from[1] + ((to[1] - from[1]) * k) / n + spread(0.7)]);
    });
    return `M${pts.map((p) => `${f(p[0])} ${f(p[1])}`).join(' L')}Z`;
  };
  const line = (x1, y1, x2, y2) =>
    `<path d="M${f(x1 + spread(0.5))} ${f(y1 + spread(0.5))} Q${f((x1 + x2) / 2 + spread(0.9))} ${f((y1 + y2) / 2 + spread(0.9))} ${f(x2 + spread(0.5))} ${f(y2 + spread(0.5))}" stroke="${sketch.ink}" stroke-width="1.1" fill="none" stroke-linecap="round"/>`;
  const piece = (cx, cy, fill) =>
    `<path d="${blob(cx, cy, 5.4, 5.4, 12, 0.03, 0.04)}" fill="${fill}" stroke="${sketch.ink}" stroke-width="1.2"/>`;
  const scrap = deckle(22, 22, 64, 64);
  const body =
    `<path d="${scrap}" fill="#3A2410" fill-opacity="0.25" transform="translate(0.8 1.4)"/>` +
    `<path d="${scrap}" fill="${sketch.paper}"/>` +
    `<path d="${blob(C + 4, C + 2, 22, 18)}" fill="${sketch.wash}" fill-opacity="0.55"/>` +
    [0, 1, 2, 3, 4].map((i) => line(30 + i * 12, 30, 30 + i * 12, 78) + line(30, 30 + i * 12, 78, 30 + i * 12)).join('') +
    piece(42, 54, sketch.ink) +
    piece(54, 42, sketch.paper) +
    piece(66, 66, sketch.seal);
  return `<g transform="translate(${C} ${C}) scale(${scale}) translate(${-C} ${-C})">${body}</g>`;
};

const badge = (text) => {
  const w = 8 + text.length * 5.6;
  return `
  <rect x="${C - w / 2}" y="70" width="${w}" height="11" rx="5.5" fill="${wood.accent}" stroke="${wood.ink}" stroke-width="0.8"/>
  <text x="${C}" y="78.4" text-anchor="middle" font-family="Inter" font-weight="800" font-size="7.6" letter-spacing="0.5" fill="${wood.ink}">${text}</text>`;
};

/** The monochrome layer Android tints for themed icons: shapes only. */
const mono = () => `
  <circle cx="${black[0]}" cy="${black[1]}" r="${R}" fill="#fff"/>
  <circle cx="${white[0]}" cy="${white[1]}" r="${R - 1}" fill="none" stroke="#fff" stroke-width="2"/>`;

function png(file, body, size) {
  const out = new Resvg(svg(body, size), {
    fitTo: { mode: 'width', value: size },
    font: { fontFiles: [FONT, MINCHO], loadSystemFonts: false, defaultFontFamily: 'Inter' },
  });
  writeFileSync(file, out.render().asPng());
  console.log(`wrote ${file}`);
}

for (const [suffix, label] of [
  ['', null],
  ['-dev', 'DEV'],
  ['-local', 'LOCAL'],
]) {
  const extra = label ? badge(label) : '';
  png(`assets/android-icon-foreground-kiban${suffix}.png`, mark(0.74) + extra, 432);
  png(`assets/icon-kiban${suffix}.png`, table() + mark(0.9) + extra, 1024);
}
png('assets/android-icon-background-kiban.png', table(), 432);
png('assets/android-icon-monochrome.png', mono(), 432);
png('assets/favicon.png', board() + stones(), 48);
// Go's launcher shortcut: the icon's board and stones as one full-bleed picture, without a badge.
png('assets/shortcut-go.png', board() + stones(), 432);

// The other games' launcher shortcuts: each a close-up of the board at the moment its goal is met, in the
// game's own colours, with two or three large shapes so it reads at launcher size. A launcher may crop the
// picture to a circle of radius 36 at the middle, so whatever tells the story stays inside that circle.
const SEAL = '#C8321E';
const DANGER = '#F06E5B';
const square = { light: '#E8BC7C', dark: '#C38D4C' };
const woodBoard = () => `<rect width="${VIEW}" height="${VIEW}" fill="${square.light}"/>`;
/** Lines `step` apart through the middle, across the whole picture. */
const grid = (step, w = 1.4) => {
  const ps = [];
  for (let p = C - Math.floor(C / step) * step; p <= VIEW; p += step) ps.push(p);
  return (
    ps.map((p) => `<line x1="${p}" y1="0" x2="${p}" y2="${VIEW}" stroke="${wood.grid}" stroke-width="${w}"/>`).join('') +
    ps.map((p) => `<line x1="0" y1="${p}" x2="${VIEW}" y2="${p}" stroke="${wood.grid}" stroke-width="${w}"/>`).join('')
  );
};
/** Squares `s` wide, with the middle square centred; `dark(i, j)` picks the dark ones, counted from the middle. */
const checkered = (s, dark) => {
  const out = [`<rect width="${VIEW}" height="${VIEW}" fill="${square.light}"/>`];
  const n = Math.ceil(C / s);
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++)
      if (dark(i, j))
        out.push(`<rect x="${C - s / 2 + i * s}" y="${C - s / 2 + j * s}" width="${s}" height="${s}" fill="${square.dark}"/>`);
  return out.join('');
};
const nested = (xml, x, y, size) => xml.replace('<svg ', `<svg x="${x}" y="${y}" width="${size}" height="${size}" `);
const checkRing = (x, y, r) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${DANGER}" fill-opacity="0.35" stroke="${DANGER}" stroke-width="2"/>`;

// Gomoku: five black stones in a row on the diagonal, struck through in red, with White's stones beside them.
const gomoku = () => {
  const step = 15;
  const at = (k) => C + k * step;
  const row = [-2, -1, 0, 1, 2].map((k) => [at(k), at(-k)]);
  return (
    woodBoard() +
    grid(step, 1.2) +
    stone('white', at(-1), at(-1), 6.4) +
    stone('white', at(1), at(1), 6.4) +
    row.map(([x, y]) => stone('black', x, y, 6.6)).join('') +
    `<line x1="${at(-2) - 3}" y1="${at(2) + 3}" x2="${at(2) + 3}" y2="${at(-2) - 3}" stroke="${SEAL}" stroke-width="2.6" stroke-linecap="round"/>`
  );
};

// Nine Men's Morris: White's mill closed along the top of the middle square, its line in red. The board sits
// low, so the mill, whose points are two steps apart, stays inside the launcher's circle.
const mill = () => {
  const step = 11;
  const x = (k) => C + k * step;
  const y = (k) => C + 6 + k * step;
  const line = (a, b, c, d, color = wood.grid, w = 1.8) =>
    `<line x1="${x(a)}" y1="${y(b)}" x2="${x(c)}" y2="${y(d)}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
  const rings = [3, 2, 1].map((k) => line(-k, -k, k, -k) + line(k, -k, k, k) + line(k, k, -k, k) + line(-k, k, -k, -k)).join('');
  const cross = line(0, -3, 0, -1) + line(0, 1, 0, 3) + line(-3, 0, -1, 0) + line(1, 0, 3, 0);
  const points = [3, 2, 1].flatMap((k) => [
    [-k, -k],
    [0, -k],
    [k, -k],
    [k, 0],
    [k, k],
    [0, k],
    [-k, k],
    [-k, 0],
  ]);
  return (
    woodBoard() +
    rings +
    cross +
    points.map(([a, b]) => `<circle cx="${x(a)}" cy="${y(b)}" r="2" fill="${wood.grid}"/>`).join('') +
    line(-2, -2, 2, -2, SEAL, 3.2) +
    [-2, 0, 2].map((k) => stone('white', x(k), y(-2), 6.2)).join('') +
    stone('black', x(-2), y(0), 6.2) +
    stone('black', x(1), y(1), 6.2)
  );
};

// Chess: the black king in check, ringed in red, from a white rook down the file.
const { PIECE_SVG } = await import('../src/games/chess/pieces.ts');
const chess = () => {
  const s = 22;
  return (
    checkered(s, (i, j) => (i + j) % 2 !== 0) +
    checkRing(C, C - s, s * 0.47) +
    `<line x1="${C}" y1="${C + s - 4}" x2="${C}" y2="${C - s + 10}" stroke="${DANGER}" stroke-width="1.8" stroke-dasharray="2.5 2.5" stroke-linecap="round"/>` +
    nested(PIECE_SVG.bK, C - s / 2, C - 1.5 * s, s) +
    nested(PIECE_SVG.wR, C - s / 2, C + s / 2, s)
  );
};

// Xiangqi: the black general in his palace, checked by a red chariot down the file.
const xiangqiInk = { red: '#B3261E', black: '#1F1A17' };
const xiangqiPiece = (color, char, x, y, r) => `
  <circle cx="${x + 0.5}" cy="${y + 1}" r="${r}" fill="#000" fill-opacity="0.35"/>
  <circle cx="${x}" cy="${y}" r="${r}" fill="#F4E4C1" stroke="${xiangqiInk[color]}" stroke-width="${r * 0.08}"/>
  <circle cx="${x}" cy="${y}" r="${r * 0.82}" fill="none" stroke="${xiangqiInk[color]}" stroke-width="${r * 0.04}"/>
  <text x="${x}" y="${y + r * 0.42}" text-anchor="middle" font-family="Shippori Mincho" font-weight="800" font-size="${r * 1.2}" fill="${xiangqiInk[color]}">${char}</text>`;
const xiangqi = () => {
  const step = 20;
  const at = (k) => C + k * step;
  const diagonal = (a, b, c, d) =>
    `<line x1="${at(a)}" y1="${at(b)}" x2="${at(c)}" y2="${at(d)}" stroke="${wood.grid}" stroke-width="1.4"/>`;
  // The palace's lower corners sit on the middle row, so its diagonals cross at the general's point above.
  return (
    woodBoard() +
    grid(step) +
    diagonal(-1, -2, 1, 0) +
    diagonal(1, -2, -1, 0) +
    checkRing(at(0), at(-1), 12.5) +
    xiangqiPiece('black', '將', at(0), at(-1), 9.5) +
    xiangqiPiece('red', '俥', at(0), at(1), 9.5)
  );
};

// Checkers: a black piece jumps a white one, from where its faint ghost stands to its new square.
const checker = (x, y, r, face, rim, opacity = 1) => `
  <g opacity="${opacity}">
    <circle cx="${x + 0.5}" cy="${y + 1.2}" r="${r}" fill="#000" fill-opacity="0.4"/>
    <circle cx="${x}" cy="${y}" r="${r}" fill="${rim}"/>
    <circle cx="${x}" cy="${y}" r="${r * 0.86}" fill="${face}"/>
    <circle cx="${x}" cy="${y}" r="${r * 0.58}" fill="none" stroke="${rim}" stroke-width="${r * 0.09}"/>
  </g>`;
const checkers = () => {
  const s = 20;
  const r = 8.5;
  const [from, to] = [
    [C - s, C + s],
    [C + s, C - s],
  ];
  // A curve from straight up out of the start to straight right into the end, around the taken piece.
  const [x0, y0, x1, y1] = [from[0], from[1] - r - 2, to[0] - r - 7, to[1]];
  return (
    checkered(s, (i, j) => (i + j) % 2 === 0) +
    `<circle cx="${from[0]}" cy="${from[1]}" r="${r}" fill="#2E2A27" fill-opacity="0.28"/>` +
    checker(C, C, r, '#F4EAD3', '#B5A27C') +
    `<path d="M ${x0} ${y0} Q ${x0} ${y1} ${x1} ${y1}" fill="none" stroke="${wood.ink}" stroke-width="2.8" stroke-linecap="round"/>
     <path d="M ${x1 + 5} ${y1} L ${x1 - 1} ${y1 - 4.2} L ${x1 - 1} ${y1 + 4.2} Z" fill="${wood.ink}" stroke="${wood.ink}" stroke-width="1" stroke-linejoin="round"/>` +
    checker(...to, r, '#2E2A27', '#121010')
  );
};

// Reversi: a white disc caught between two black ones, which turns it black.
const reversi = () => {
  const s = 22;
  const green = '#2F7A4B';
  const lineColor = '#1C4F2F';
  const lines = [-1.5, -0.5, 0.5, 1.5, -2.5, 2.5]
    .map((k) => C + k * s)
    .map(
      (p) =>
        `<line x1="${p}" y1="0" x2="${p}" y2="${VIEW}" stroke="${lineColor}" stroke-width="1.4"/><line x1="0" y1="${p}" x2="${VIEW}" y2="${p}" stroke="${lineColor}" stroke-width="1.4"/>`,
    )
    .join('');
  const disc = (x, face, rim) => `
    <circle cx="${x + 0.5}" cy="${C + 1.2}" r="9" fill="#000" fill-opacity="0.4"/>
    <circle cx="${x}" cy="${C}" r="9" fill="${rim}"/>
    <circle cx="${x}" cy="${C}" r="8.2" fill="${face}"/>`;
  return (
    `<rect width="${VIEW}" height="${VIEW}" fill="${green}"/>` +
    lines +
    disc(C - s, '#26221F', '#0E0C0B') +
    disc(C, '#F6F1E6', '#A39A88') +
    disc(C + s, '#26221F', '#0E0C0B')
  );
};

for (const [id, body] of Object.entries({ gomoku, mill, chess, xiangqi, checkers, reversi })) png(`assets/shortcut-${id}.png`, body(), 432);
