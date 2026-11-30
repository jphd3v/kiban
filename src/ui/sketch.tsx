import { memo, ReactNode, useMemo } from 'react';
import { View } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';

/**
 * Drawing a game as a quick ink sketch on a torn scrap of paper with a wash of colour: the pictures that
 * stand for the games on Kiban's splash and its Games screen. Everything is drawn in units of 0 to 100
 * across the scrap and seeded, so a picture comes out the same every time.
 */

export const INK = '#2A2119';
export const PAPER = '#F4EAD5';
/** The red of a seal stamp, for the one thing in a picture that matters. */
export const SEAL = '#B4372A';

/** A small seeded generator. */
export function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Random = () => number;
const spread = (random: Random, by: number) => (random() * 2 - 1) * by;
const n = (v: number) => v.toFixed(2);

/** A closed smooth outline around a centre, each of its points pushed in or out by up to `rough` of the radius. */
export function blobPath(cx: number, cy: number, rx: number, ry: number, random: Random, points = 9, rough = 0.12): string {
  const pts = Array.from({ length: points }, (_, i) => {
    const a = (i / points) * 2 * Math.PI + spread(random, 0.25);
    const k = 1 + spread(random, rough);
    return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
  });
  // A closed Catmull-Rom curve through the points, as cubic Béziers.
  let d = `M${n(pts[0][0])} ${n(pts[0][1])}`;
  for (let i = 0; i < points; i++) {
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((k) => pts[(i + k + points) % points]);
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${n(c1[0])} ${n(c1[1])} ${n(c2[0])} ${n(c2[1])} ${n(p2[0])} ${n(p2[1])}`;
  }
  return `${d}Z`;
}

/** A rectangle with torn edges: straight runs between points that stray a little from the line. */
function deckle(x: number, y: number, w: number, h: number, random: Random, step = 4, tear = 0.8): string {
  const corners = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  const pts: number[][] = [];
  corners.forEach((from, i) => {
    const to = corners[(i + 1) % 4];
    const count = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / step);
    for (let k = 0; k < count; k++) {
      const f = k / count;
      pts.push([from[0] + (to[0] - from[0]) * f + spread(random, tear), from[1] + (to[1] - from[1]) * f + spread(random, tear)]);
    }
  });
  return `M${pts.map((p) => `${n(p[0])} ${n(p[1])}`).join('L')}Z`;
}

export type Segment = readonly [number, number, number, number];

/** A pen stroke that bows a little and runs on past its ends, as a quick sketch does. */
function strokePath([x1, y1, x2, y2]: Segment, random: Random, wobble: number, overrun: number): string {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len];
  const a = [x1 - ux * overrun * random(), y1 - uy * overrun * random()];
  const b = [x2 + ux * overrun * random(), y2 + uy * overrun * random()];
  const bow = spread(random, wobble);
  const m = [(a[0] + b[0]) / 2 - uy * bow, (a[1] + b[1]) / 2 + ux * bow];
  return `M${n(a[0])} ${n(a[1])}Q${n(m[0])} ${n(m[1])} ${n(b[0])} ${n(b[1])}`;
}

/** Lines drawn twice, a firm stroke and a fainter second pass beside it, the way a pen sketch goes over its lines. */
export function Pen({
  segments,
  seed,
  width = 0.7,
  color = INK,
  wobble = 0.5,
  overrun = 1.6,
}: {
  segments: readonly Segment[];
  seed: number;
  width?: number;
  color?: string;
  wobble?: number;
  overrun?: number;
}) {
  const [firm, faint] = useMemo(() => {
    const random = seeded(seed);
    return [0, 1].map((pass) => segments.map((s) => strokePath(s, random, wobble * (1 + pass), overrun * (1 + pass))).join(''));
  }, [segments, seed, wobble, overrun]);
  return (
    <G fill="none" stroke={color} strokeLinecap="round">
      <Path d={firm} strokeWidth={width} opacity={0.85} />
      <Path d={faint} strokeWidth={width * 0.55} opacity={0.4} />
    </G>
  );
}

/** The lines of a grid of `cols` × `rows` points spaced `step` apart from (x, y), as segments. */
export function gridSegments(x: number, y: number, cols: number, rows: number, step: number, reach = 0): Segment[] {
  const w = (cols - 1) * step;
  const h = (rows - 1) * step;
  return [
    ...Array.from({ length: cols }, (_, i): Segment => [x + i * step, y - reach, x + i * step, y + h + reach]),
    ...Array.from({ length: rows }, (_, j): Segment => [x - reach, y + j * step, x + w + reach, y + j * step]),
  ];
}

/** Three diagonal strokes across a square of side `s` at (x, y): a dark square, hatched. */
export function hatchSegments(x: number, y: number, s: number): Segment[] {
  return [0.25, 0.5, 0.75].map((f): Segment => [x + s * 0.12, y + s * (0.12 + f * 0.76), x + s * (0.12 + f * 0.76), y + s * 0.12]);
}

/** The outline of a square of side `s` at (x, y), as segments. */
export function boxSegments(x: number, y: number, w: number, h = w): Segment[] {
  return [
    [x, y, x + w, y],
    [x + w, y, x + w, y + h],
    [x + w, y + h, x, y + h],
    [x, y + h, x, y],
  ];
}

/** A round piece in ink: black is a brushed blot with a glint of paper, white is paper ringed in ink. */
export const InkStone = memo(function InkStone({
  x,
  y,
  r,
  black,
  seed,
}: {
  x: number;
  y: number;
  r: number;
  black: boolean;
  seed: number;
}) {
  const shapes = useMemo(() => {
    const random = seeded(seed);
    return {
      body: blobPath(x, y, r, r, random, 7, 0.07),
      ring: blobPath(x + spread(random, r * 0.08), y + spread(random, r * 0.08), r * 1.02, r * 1.02, random, 7, 0.09),
      glint: `M${n(x - r * 0.55)} ${n(y - r * 0.05)}Q${n(x - r * 0.5)} ${n(y - r * 0.55)} ${n(x - r * 0.05)} ${n(y - r * 0.6)}`,
    };
  }, [x, y, r, seed]);
  return black ? (
    <G>
      <Path d={shapes.body} fill={INK} opacity={0.92} />
      <Path d={shapes.glint} stroke={PAPER} strokeWidth={r * 0.16} strokeLinecap="round" fill="none" opacity={0.45} />
    </G>
  ) : (
    <G>
      <Path d={shapes.body} fill={PAPER} stroke={INK} strokeWidth={r * 0.13} opacity={0.95} />
      <Path d={shapes.ring} fill="none" stroke={INK} strokeWidth={r * 0.06} opacity={0.4} />
    </G>
  );
});

/** A ring of red brush around (x, y), not quite closed. */
export function SealRing({ x, y, r, seed }: { x: number; y: number; r: number; seed: number }) {
  const d = useMemo(() => {
    const random = seeded(seed);
    const start = random() * Math.PI * 2;
    const steps = 14;
    let path = '';
    for (let i = 0; i <= steps; i++) {
      const a = start + (i / steps) * Math.PI * 1.85;
      const k = r * (1 + spread(random, 0.05));
      path += `${i ? 'L' : 'M'}${n(x + Math.cos(a) * k)} ${n(y + Math.sin(a) * k)}`;
    }
    return path;
  }, [x, y, r, seed]);
  return <Path d={d} fill="none" stroke={SEAL} strokeWidth={r * 0.2} strokeLinecap="round" strokeLinejoin="round" opacity={0.85} />;
}

/**
 * A torn scrap of sketchbook paper with a wash of `tint`, and the drawing on it (`children`, in units of 0 to
 * 100 across). `over` lies on top of it in the scrap's own pixels: pieces drawn as pictures or characters.
 */
export function Scrap({
  size,
  seed,
  tint,
  children,
  over,
}: {
  size: number;
  seed: number;
  tint: string;
  children: ReactNode;
  over?: ReactNode;
}) {
  const shapes = useMemo(() => {
    const random = seeded(seed);
    const paper = deckle(5, 5, 90, 90, random);
    return {
      paper,
      washes: [
        blobPath(45, 53, 36, 31, random, 8, 0.2),
        blobPath(56, 45, 31, 36, random, 8, 0.2),
        blobPath(50, 50, 22, 24, random, 7, 0.28),
      ],
    };
  }, [seed]);
  return (
    <View style={{ width: size, height: size }} pointerEvents="none">
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <G transform="translate(1.6 2.4)">
          <Path d={shapes.paper} fill="#000" opacity={0.35} />
        </G>
        <Path d={shapes.paper} fill={PAPER} />
        {shapes.washes.map((d, i) => (
          <Path key={i} d={d} fill={tint} opacity={[0.24, 0.2, 0.16][i]} />
        ))}
        {children}
      </Svg>
      {over}
    </View>
  );
}
