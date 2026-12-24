import { useEffect, useRef } from "react";

const FONT_SIZE = 12;
const FONT_FAMILY = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
const FRAME_MS = 1000 / 30;
const SEED = 1738;
const TREE_X = 0.7; // where the trunk stands, as a fraction of the width
const TREE_SCALE = 0.85;
// The tree keeps its shape and is scaled evenly so its height follows the width like
// CSS clamp(MIN, width * VW, MAX), then TREE_SCALE.
const TREE_MIN = 420; // px
const TREE_VW = 0.67; // fraction of the hero's width
const TREE_MAX = 820; // px
const TREE_ASPECT = 0.445; // narrowest the canopy may get: half-width as a fraction of its height

const BACKGROUND = "#08070b";
// blossom pinks: near-white on the lit side -> deep rose in shadow
const LEAF_COLORS = ["#fff5f8", "#ffd9e6", "#ffb3cc", "#f28aad", "#d9658f"];
// trunk shades: lit side (facing the top-left light) -> shadowed side
const TRUNK_COLORS = ["#7a5a52", "#5a4039", "#3d2b27"];
const BRANCH_COLOR = "#6e4f47";
const STAR_COLOR = "#fff6e0";
const GLINT_COLOR = "#fffdf3";
const GROUND_COLORS = ["#5a4a4e", "#7a6066", "#f2a7c3"];

// characters grouped from light to dense; each cell flickers within its group
const CANOPY_BUCKETS = [".,'`:-", "vcrixn;~", "soaeucvxyz", "aeoyYsXVk", "8%#@$YVX0"];
const STAR_CHARS = "..,''+*";
const FALLING_CHARS = "**oo'`,.c"; // petals
const GROUND_CHARS = "~-_/\\:.'~-";
const LETTER_CHARS = "**oo'`,c"; // fallen petals on the ground

type Segment = { x1: number; y1: number; x2: number; y2: number; w: number; trunk: boolean };
type Star = { col: number; row: number; phase: number; speed: number; ch: string; bright: boolean };
type GroundCell = { col: number; row: number; ch: string; color: string; alpha: number };
type FallingLeaf = {
  x: number;
  y: number;
  vy: number;
  sway: number;
  phase: number;
  ch: string;
  color: string;
  alpha: number;
};
type SettledLeaf = { col: number; row: number; ch: string; color: string };
type Glint = { idx: number; born: number; life: number; ch: string };

type Scene = {
  width: number;
  height: number;
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  groundRow: number;
  canopy: Float32Array;
  hue: Uint8Array;
  phase: Float32Array;
  speed: Float32Array;
  bark: string[];
  barkIsTrunk: Uint8Array;
  barkShade: Uint8Array;
  peek: Uint8Array;
  lit: Float32Array;
  stars: Star[];
  ground: GroundCell[];
  canopyBottom: (x: number) => number;
  canopyLeft: number;
  canopyRight: number;
  shineCells: number[];
  glow: { x: number; y: number; r: number };
  crown: { x: number; y: number; r: number };
};

// Small seeded random generator, so the tree looks the same on every load.
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Integer hash -> [0, 1), used to pick flickering characters without storing them.
function hash(n: number) {
  let h = n | 0;
  h = (h ^ 61) ^ (h >>> 16);
  h = h + (h << 3);
  h = h ^ (h >>> 4);
  h = Math.imul(h, 0x27d4eb2d);
  h = h ^ (h >>> 15);
  return (h >>> 0) / 4294967296;
}

// Smooth 2D value noise, for clumpy leaves and ragged edges.
function makeNoise(rand: () => number) {
  const grid = new Float32Array(64 * 64);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const at = (i: number, j: number) => grid[(j & 63) * 64 + (i & 63)];
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const top = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * u;
    const bottom = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * u;
    return top + (bottom - top) * v;
  };
}

function pick(chars: string, r: number) {
  return chars[Math.floor(r * chars.length)];
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function windAt(t: number) {
  return Math.sin(t * 0.4) * 0.6 + Math.sin(t * 0.13 + 1.7) * 0.4;
}

function buildScene(width: number, height: number, cellW: number, cellH: number): Scene {
  const rand = mulberry32(SEED);
  const noise = makeNoise(rand);
  const cols = Math.ceil(width / cellW);
  const rows = Math.ceil(height / cellH);
  const total = cols * rows;
  const groundRow = Math.max(rows - 5, 1);
  const groundY = groundRow * cellH;

  // Canopy outline: a wide, slightly peaked dome with a ragged, drooping underside.
  // The shape is worked out first (same proportions as always), then the whole tree is
  // scaled evenly so its height follows the width like CSS clamp(). It never grows taller
  // than the space above the ground, and it's measured up from the ground so it stays planted.
  const shapeAt = (f: number) => groundY - (groundY - height * f) * TREE_SCALE;
  const baseHeight = groundY - shapeAt(0.08);
  // Same width as always, but never skinnier than TREE_ASPECT, so narrow screens get a
  // smaller tree instead of a tall, thin one.
  const baseHalfWidth = Math.max(Math.min(width * 0.3, height * 0.6) * TREE_SCALE, baseHeight * TREE_ASPECT);
  const targetHeight = Math.min(clamp(width * TREE_VW, TREE_MIN, TREE_MAX) * TREE_SCALE, groundY * 0.92);
  const k = Math.min(targetHeight / baseHeight, (width * 0.45) / baseHalfWidth);
  const fromGround = (y: number) => groundY - (groundY - y) * k;
  const treeH = height * TREE_SCALE * k;
  const halfWidth = baseHalfWidth * k;
  const domeTop = fromGround(shapeAt(0.08));
  const domeSide = fromGround(shapeAt(0.42));
  const domeBottom = fromGround(shapeAt(0.64));
  const edge = treeH * 0.045;
  // Right of centre, but nudged back in if the canopy would run off either edge.
  const cx = clamp(width * TREE_X, halfWidth * 1.15, width - halfWidth * 1.0);

  // Slightly lopsided: the peak sits a little left of the trunk, the left side reaches
  // a bit further and rounds off sooner, and the right side droops a little lower.
  const peakX = cx - halfWidth * 0.06;
  const leftW = halfWidth * 1.03;
  const rightW = halfWidth * 0.97;
  const toNx = (x: number) => (x < peakX ? (x - peakX) / leftW : (x - peakX) / rightW);
  const topAt = (nx: number) =>
    domeTop +
    (domeSide - domeTop) * Math.pow(Math.abs(nx), nx < 0 ? 1.6 : 1.85) +
    (noise(nx * 7 + 11, 0.5) - 0.5) * treeH * 0.07;
  const bottomAt = (nx: number) =>
    domeBottom + nx * nx * treeH * 0.04 + nx * treeH * 0.025 + (noise(nx * 11 + 31, 2.5) - 0.5) * treeH * 0.09;
  const canopyBottom = (x: number) => bottomAt(toNx(x));

  // 0 outside the canopy, 1 well inside it, soft in between.
  const insideness = (x: number, y: number) => {
    const nx = toNx(x);
    if (Math.abs(nx) > 1.08) return 0;
    const d = Math.min(y - topAt(nx), bottomAt(nx) - y, (1.02 - Math.abs(nx)) * halfWidth * 0.5);
    return clamp(d / edge + 0.5, 0, 1);
  };

  // 1. Leaf density: the dome shape times clumpy noise.
  const canopy = new Float32Array(total);
  for (let row = 0; row < groundRow; row++) {
    for (let col = 0; col < cols; col++) {
      const x = (col + 0.5) * cellW;
      const y = (row + 0.5) * cellH;
      const m = insideness(x, y);
      if (m <= 0) continue;
      const clumps = 0.6 * noise(x / 55, y / 38) + 0.4 * noise(x / 18 + 50, y / 14 + 50);
      // blossoms grow in clusters, so leaf density follows the clumps more strongly
      let v = m * (0.4 + 1.0 * Math.pow(clumps, 1.4));
      if (m < 0.4 && rand() < 0.35) v = 0; // sparse, broken edges
      canopy[row * cols + col] = clamp(v, 0, 1);
    }
  }

  // 2. Branches: a tall trunk that fans out into near-vertical limbs inside the canopy.
  const segments: Segment[] = [];
  const trunkTop = domeBottom - treeH * 0.06;
  const trunkWidth = Math.max(cellW * 8, halfWidth * 0.2);
  // The trunk leans a little and wanders side to side as it rises, so it isn't a straight column.
  const trunkLean = (rand() < 0.5 ? -1 : 1) * trunkWidth * (0.3 + rand() * 0.3);
  const trunkCenter = (y: number) => {
    const t = clamp((groundY - y) / (groundY - trunkTop), 0, 1); // 0 at the ground, 1 at the top
    return cx + trunkLean * t * t + (noise(t * 2.5 + 40, 0.5) - 0.5) * trunkWidth * 0.6;
  };
  const topX = trunkCenter(trunkTop);

  const reach = (x: number, y: number, angle: number) => {
    // distance along `angle` until we're nearly out of the canopy
    let d = 0;
    const step = cellH;
    while (d < height) {
      const px = x + Math.sin(angle) * (d + step);
      const py = y - Math.cos(angle) * (d + step);
      if (insideness(px, py) < 0.6) break;
      d += step;
    }
    return d;
  };

  const limbs = 7;
  for (let i = 0; i < limbs; i++) {
    const angle = -1.15 + (2.3 * i) / (limbs - 1) + (rand() - 0.5) * 0.15;
    const length = reach(topX, trunkTop, angle) * (0.75 + rand() * 0.15);
    const x2 = topX + Math.sin(angle) * length;
    const y2 = trunkTop - Math.cos(angle) * length;
    segments.push({ x1: topX, y1: trunkTop, x2, y2, w: trunkWidth * 0.18, trunk: false });

    // a few twigs coming off each limb
    const twigs = 2 + Math.floor(rand() * 2);
    for (let j = 0; j < twigs; j++) {
      const along = 0.35 + rand() * 0.45;
      const bx = topX + (x2 - topX) * along;
      const by = trunkTop + (y2 - trunkTop) * along;
      const twigAngle = clamp(angle + (rand() < 0.5 ? -1 : 1) * (0.25 + rand() * 0.35), -1.4, 1.4);
      const twigLength = reach(bx, by, twigAngle) * (0.5 + rand() * 0.3);
      segments.push({
        x1: bx,
        y1: by,
        x2: bx + Math.sin(twigAngle) * twigLength,
        y2: by - Math.cos(twigAngle) * twigLength,
        w: cellW,
        trunk: false,
      });
    }
  }

  // 3. Rasterise branches. They don't touch the leaves: the leaves are drawn over them,
  //    so branches only peek out at thin edges and below the canopy.
  const bark: string[] = new Array<string>(total).fill("");
  const barkIsTrunk = new Uint8Array(total);
  const barkShade = new Uint8Array(total); // trunk only: 0 lit, 1 mid, 2 shadow
  const setBark = (px: number, py: number, ch: string, trunk: boolean, shade = 1) => {
    const col = Math.floor(px / cellW);
    const row = Math.floor(py / cellH);
    if (col < 0 || col >= cols || row < 0 || row >= groundRow) return;
    const idx = row * cols + col;
    bark[idx] = ch;
    barkIsTrunk[idx] = trunk ? 1 : 0;
    barkShade[idx] = shade;
  };
  for (const seg of segments) {
    const angle = Math.atan2(seg.x2 - seg.x1, seg.y1 - seg.y2);
    const lean = Math.abs(angle);
    const branchCh = lean < 0.3 ? "|" : lean > 1.25 ? "_" : angle > 0 ? "/" : "\\";
    const length = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
    const steps = Math.max(2, Math.ceil(length / (cellH * 0.4)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = seg.x1 + (seg.x2 - seg.x1) * t;
      const py = seg.y1 + (seg.y2 - seg.y1) * t;
      const half = Math.max(seg.w * (1 - 0.45 * t), cellW * 0.6) / 2;
      for (let ox = -half; ox <= half + 0.01; ox += cellW) {
        setBark(px + ox, py, branchCh, false);
      }
    }
  }

  // 3a. The trunk, row by row: it tapers as it rises, bulges unevenly on each side,
  //     flares out more on one side at the base, and has vertical bark grain inside.
  //     The side facing the top-left light is lighter; the far side is in shadow.
  const firstTrunkRow = Math.floor(trunkTop / cellH);
  const flareLeft = 0.6 + rand() * 0.6;
  const flareRight = 0.3 + rand() * 0.4;
  let leftEdge = cx;
  let rightEdge = cx;
  for (let row = firstTrunkRow; row < groundRow; row++) {
    const y = (row + 0.5) * cellH;
    const t = clamp((groundY - y) / (groundY - trunkTop), 0, 1);
    const center = trunkCenter(y);
    const base = trunkWidth * (1 - 0.35 * t);
    const flare = Math.pow(Math.max(0, 0.25 - t) / 0.25, 2) * trunkWidth;
    leftEdge = center - base / 2 - (noise(row * 0.22 + 3, 1.5) - 0.5) * cellW * 2.5 - flare * flareLeft;
    rightEdge = center + base / 2 + (noise(row * 0.22 + 9, 4.5) - 0.5) * cellW * 2.5 + flare * flareRight;
    const c0 = Math.floor(leftEdge / cellW);
    const c1 = Math.floor(rightEdge / cellW);
    const centerCol = Math.floor(center / cellW);
    for (let col = c0; col <= c1; col++) {
      const across = (col - c0) / Math.max(c1 - c0, 1); // 0 left edge -> 1 right edge
      const shade = across < 0.35 ? 0 : across < 0.7 ? 1 : 2;
      let ch: string;
      if (col === c0) ch = flare > cellW * 1.5 ? "/" : pick("(|/", noise(row * 0.5, 11));
      else if (col === c1) ch = flare > cellW * 1.5 ? "\\" : pick(")|\\", noise(row * 0.5, 23));
      else {
        // grain lines run vertically, so pick by column (with a slow drift down the trunk)
        const grain = noise((col - centerCol) * 0.9 + 20, row * 0.07);
        ch = grain > 0.68 ? "|" : grain > 0.5 ? "l" : grain > 0.36 ? "!" : ":";
        if (rand() < 0.012) ch = "o"; // the odd knot
      }
      setBark((col + 0.5) * cellW, y, ch, true, shade);
    }
  }
  // roots creeping out along the ground, longer on the side that flares more
  const rootRow = groundY - cellH * 0.5;
  const leftRoots = 2 + Math.round(flareLeft * 4);
  const rightRoots = 1 + Math.round(flareRight * 4);
  for (let i = 1; i <= leftRoots; i++) setBark(leftEdge - i * cellW, rootRow, i <= 2 ? "/" : "_", true, 1);
  for (let i = 1; i <= rightRoots; i++) setBark(rightEdge + i * cellW, rootRow, i <= 1 ? "\\" : "_", true, 2);

  // 3b. Let short stretches of branch poke through the leaves, wherever a noise
  //     pattern says so, thinning the leaves right around them.
  const peek = new Uint8Array(total);
  for (let idx = 0; idx < total; idx++) {
    if (!bark[idx] || canopy[idx] <= 0.03) continue;
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    if (noise(col * 0.18 + 7, row * 0.3 + 7) < 0.55) continue;
    peek[idx] = 1;
    if (col > 0) canopy[idx - 1] *= 0.5;
    if (col < cols - 1) canopy[idx + 1] *= 0.5;
  }

  // 4. Lighting from the top left: each leaf cell gets a brightness (lit) from how much
  //    it faces the light, which picks its colour. White specks are sprinkled everywhere,
  //    more of them on the lit side, and glints can sparkle anywhere, weighted the same way.
  const canopyMidY = (domeTop + domeBottom) / 2;
  const canopyHalfH = (domeBottom - domeTop) / 2;
  const hue = new Uint8Array(total);
  const lit = new Float32Array(total);
  const phase = new Float32Array(total);
  const speed = new Float32Array(total);
  const shineCells: number[] = [];
  for (let idx = 0; idx < total; idx++) {
    phase[idx] = rand() * Math.PI * 2;
    speed[idx] = 0.3 + rand() * 1.1;
    if (canopy[idx] <= 0) continue;
    const x = ((idx % cols) + 0.5) * cellW;
    const y = (Math.floor(idx / cols) + 0.5) * cellH;
    const nx = (x - cx) / halfWidth;
    const ny = (y - canopyMidY) / canopyHalfH;
    const facing = -0.6 * nx - 0.8 * ny; // dot product with a light direction from the top left
    const l = clamp(0.5 + 0.45 * facing + (noise(x / 30 + 90, y / 22 + 90) - 0.5) * 0.5, 0, 1);
    lit[idx] = l;
    let shade = Math.floor((1 - l) * 4.4 + (rand() - 0.5) * 1.4);
    if (rand() < 0.04 + 0.12 * l) shade = rand() < 0.5 ? 0 : 1; // scattered white specks
    hue[idx] = clamp(shade, 0, LEAF_COLORS.length - 1);
    if (canopy[idx] > 0.4 && rand() < 0.15 + 0.85 * l) shineCells.push(idx);
  }

  // 5. Stars wherever the sky is empty.
  const stars: Star[] = [];
  for (let row = 0; row < groundRow; row++) {
    for (let col = 0; col < cols; col++) {
      const idx = row * cols + col;
      const x = (col + 0.5) * cellW;
      const y = (row + 0.5) * cellH;
      if (canopy[idx] > 0 || bark[idx] || y > canopyBottom(x) - edge || rand() > 0.015) continue;
      const bright = rand() < 0.06;
      stars.push({
        col,
        row,
        phase: rand() * Math.PI * 2,
        speed: 0.12 + rand() * 0.4,
        ch: bright ? "+" : pick(STAR_CHARS, rand()),
        bright,
      });
    }
  }

  // 6. Ground: a busy horizon of dashes, slashes and stray letters, densest under the tree.
  const ground: GroundCell[] = [];
  const groundRows = rows - groundRow;
  for (let r = 0; r < groundRows; r++) {
    const fill = [0.85, 0.55, 0.38, 0.26, 0.2][Math.min(r, 4)];
    for (let col = 0; col < cols; col++) {
      const near = 1 - Math.min(1, Math.abs((col + 0.5) * cellW - cx) / (halfWidth * 1.1));
      if (rand() > fill * (0.55 + 0.45 * near)) continue;
      const letter = rand() < 0.12 + 0.18 * near;
      const petal = letter || rand() < 0.25 * near;
      ground.push({
        col,
        row: groundRow + r,
        ch: letter ? pick(LETTER_CHARS, rand()) : pick(GROUND_CHARS, rand()),
        color: petal ? GROUND_COLORS[2] : GROUND_COLORS[rand() < 0.5 ? 0 : 1],
        alpha: 0.45 + rand() * 0.45 - r * 0.06,
      });
    }
  }

  return {
    width,
    height,
    cols,
    rows,
    cellW,
    cellH,
    groundRow,
    canopy,
    hue,
    phase,
    speed,
    bark,
    barkIsTrunk,
    barkShade,
    peek,
    lit,
    stars,
    ground,
    canopyBottom,
    canopyLeft: peakX - leftW * 0.95,
    canopyRight: peakX + rightW * 0.95,
    shineCells,
    glow: { x: cx, y: (domeTop + domeBottom) / 2, r: halfWidth * 1.1 },
    // the soft highlight sits on the side facing the light
    crown: { x: cx - halfWidth * 0.45, y: domeTop + treeH * 0.17, r: halfWidth * 0.8 },
  };
}

function spawnLeaf(scene: Scene, anywhere: boolean): FallingLeaf {
  const x = scene.canopyLeft + Math.random() * (scene.canopyRight - scene.canopyLeft);
  const startY = scene.canopyBottom(x) - scene.cellH;
  const groundY = scene.groundRow * scene.cellH;
  return {
    x,
    y: anywhere ? startY + Math.random() * (groundY - startY) : startY,
    vy: 3 + Math.random() * 6,
    sway: 2 + Math.random() * 5,
    phase: Math.random() * Math.PI * 2,
    ch: pick(FALLING_CHARS, Math.random()),
    color: LEAF_COLORS[1 + Math.floor(Math.random() * 4)],
    alpha: 0.55 + Math.random() * 0.45,
  };
}

export default function Hero({ className = "h-[85vh] min-h-120" }: { className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    // Glyphs are drawn on their own layer, then a blurred, downscaled copy is added on top for the glow.
    const glyphs = document.createElement("canvas");
    const g = glyphs.getContext("2d");
    const bloom = document.createElement("canvas");
    const b = bloom.getContext("2d");
    const halo = document.createElement("canvas");
    const h = halo.getContext("2d");
    if (!container || !canvas || !ctx || !g || !b || !h) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    let scene: Scene | null = null;
    let leaves: FallingLeaf[] = [];
    let settled: SettledLeaf[] = [];
    let glints: Glint[] = [];
    let frameId = 0;
    let lastFrame = start;

    const drawGlyphs = (s: Scene, t: number) => {
      const { cols, cellW, cellH, groundRow } = s;
      g.clearRect(0, 0, s.width, s.height);

      let style = "";
      const setStyle = (next: string) => {
        if (next !== style) {
          g.fillStyle = next;
          style = next;
        }
      };

      // Stars
      setStyle(STAR_COLOR);
      for (const star of s.stars) {
        const twinkle = 0.5 + 0.5 * Math.sin(t * star.speed + star.phase);
        g.globalAlpha = star.bright ? 0.65 + 0.25 * twinkle : 0.25 + 0.55 * twinkle;
        g.fillText(twinkle > 0.985 && !star.bright ? "*" : star.ch, star.col * cellW, star.row * cellH);
      }

      // Canopy and branches
      const wind = windAt(t);
      for (let row = 0; row < groundRow; row++) {
        for (let col = 0; col < cols; col++) {
          const idx = row * cols + col;
          const barkCh = s.bark[idx];
          const density = s.canopy[idx];
          const shimmer = 0.8 + 0.2 * Math.sin(t * 1.8 + s.phase[idx] + col * 0.1 * wind);
          const v = clamp(density * shimmer, 0, 1);
          const trunk = s.barkIsTrunk[idx] === 1;
          // leaves cover the wood, except at thin edges and where a branch pokes through
          if (barkCh && (density <= 0.03 || v < 0.2 || s.peek[idx] === 1)) {
            setStyle(trunk ? TRUNK_COLORS[s.barkShade[idx]] : BRANCH_COLOR);
            g.globalAlpha = trunk ? 0.9 : 0.65;
            g.fillText(barkCh, col * cellW, row * cellH);
            continue;
          }
          if (density <= 0.03) continue;
          const bucket = CANOPY_BUCKETS[Math.min(CANOPY_BUCKETS.length - 1, Math.floor(v * CANOPY_BUCKETS.length))];
          const tick = Math.floor(t * s.speed[idx] + s.phase[idx]);
          const ch = bucket[Math.floor(hash(idx * 7919 + tick * 104729) * bucket.length)];
          setStyle(LEAF_COLORS[s.hue[idx]]);
          g.globalAlpha = (0.32 + 0.58 * v) * (0.7 + 0.3 * s.lit[idx]);
          g.fillText(ch, col * cellW, row * cellH);
        }
      }

      // Glints: bright sparkles that fade in and out across the upper canopy
      setStyle(GLINT_COLOR);
      for (const glint of glints) {
        const age = (t - glint.born) / glint.life;
        if (age < 0 || age > 1) continue;
        g.globalAlpha = Math.sin(Math.PI * age);
        g.fillText(glint.ch, (glint.idx % cols) * cellW, Math.floor(glint.idx / cols) * cellH);
      }

      // Ground, landed leaves, falling leaves
      for (const cell of s.ground) {
        setStyle(cell.color);
        g.globalAlpha = Math.max(0.15, cell.alpha);
        g.fillText(cell.ch, cell.col * cellW, cell.row * cellH);
      }
      // falling and landed leaves are drawn smaller than the rest of the scene
      g.font = `${Math.round(FONT_SIZE * 0.7)}px ${FONT_FAMILY}`;
      g.globalAlpha = 0.7;
      for (const leaf of settled) {
        setStyle(leaf.color);
        g.fillText(leaf.ch, leaf.col * cellW, leaf.row * cellH);
      }
      for (const leaf of leaves) {
        setStyle(leaf.color);
        g.globalAlpha = leaf.alpha * 0.85;
        g.fillText(leaf.ch, leaf.x, leaf.y);
      }
      g.font = `${FONT_SIZE}px ${FONT_FAMILY}`;
      g.globalAlpha = 1;
    };

    const draw = (t: number) => {
      const s = scene;
      if (!s) return;
      drawGlyphs(s, t);

      // background + soft light behind the canopy
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.fillStyle = BACKGROUND;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const dpr = canvas.width / s.width;
      const light = ctx.createRadialGradient(
        s.glow.x * dpr, s.glow.y * dpr, 0,
        s.glow.x * dpr, s.glow.y * dpr, s.glow.r * dpr,
      );
      light.addColorStop(0, "rgba(255, 170, 205, 0.09)");
      light.addColorStop(1, "rgba(255, 170, 205, 0)");
      ctx.fillStyle = light;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // whiter highlight on the crown of the tree
      const crown = ctx.createRadialGradient(
        s.crown.x * dpr, s.crown.y * dpr, 0,
        s.crown.x * dpr, s.crown.y * dpr, s.crown.r * dpr,
      );
      crown.addColorStop(0, "rgba(255, 238, 245, 0.1)");
      crown.addColorStop(1, "rgba(255, 238, 245, 0)");
      ctx.fillStyle = crown;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // glow: a tight blurred copy of the glyphs, plus a wider, softer halo
      b.clearRect(0, 0, bloom.width, bloom.height);
      b.filter = "blur(3px)";
      b.drawImage(glyphs, 0, 0, bloom.width, bloom.height);
      b.filter = "none";
      h.clearRect(0, 0, halo.width, halo.height);
      h.filter = "blur(6px)";
      h.drawImage(glyphs, 0, 0, halo.width, halo.height);
      h.filter = "none";
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.8;
      ctx.drawImage(bloom, 0, 0, canvas.width, canvas.height);
      ctx.globalAlpha = 0.55;
      ctx.drawImage(halo, 0, 0, canvas.width, canvas.height);

      // the sharp glyphs themselves
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.drawImage(glyphs, 0, 0);
    };

    const update = (dt: number, t: number) => {
      const s = scene;
      if (!s) return;
      const groundY = s.groundRow * s.cellH;
      const wind = windAt(t);

      // keep a steady number of glints sparkling
      glints = glints.filter((glint) => t - glint.born < glint.life);
      const target = Math.round(s.cols * 0.18);
      while (glints.length < target && s.shineCells.length > 0) {
        glints.push({
          idx: s.shineCells[Math.floor(Math.random() * s.shineCells.length)],
          born: t + Math.random() * 0.8,
          life: 0.4 + Math.random() * 0.6,
          ch: Math.random() < 0.6 ? "+" : "*",
        });
      }

      leaves = leaves.map((leaf) => {
        const y = leaf.y + leaf.vy * dt;
        const x = leaf.x + (wind * 5 + Math.sin(t * 0.9 + leaf.phase) * leaf.sway) * dt;
        if (y >= groundY) {
          const col = Math.floor(x / s.cellW);
          if (col >= 0 && col < s.cols) {
            settled.push({ col, row: s.groundRow + (Math.random() < 0.6 ? 0 : 1), ch: leaf.ch, color: leaf.color });
            if (settled.length > s.cols) settled.shift();
          }
          return spawnLeaf(s, false);
        }
        if (x < -s.cellW || x > s.width + s.cellW) return spawnLeaf(s, false);
        return { ...leaf, x, y };
      });
    };

    const resize = () => {
      const { width, height } = container.getBoundingClientRect();
      if (width === 0 || height === 0) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      glyphs.width = canvas.width;
      glyphs.height = canvas.height;
      bloom.width = Math.max(1, Math.round(width / 3));
      bloom.height = Math.max(1, Math.round(height / 3));
      halo.width = Math.max(1, Math.round(width / 6));
      halo.height = Math.max(1, Math.round(height / 6));
      // Resizing a canvas resets its context, so set these afterwards.
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.font = `${FONT_SIZE}px ${FONT_FAMILY}`;
      g.textBaseline = "top";
      const cellW = g.measureText("M").width;
      const cellH = Math.round(FONT_SIZE * 1.2);
      const s = buildScene(width, height, cellW, cellH);
      scene = s;
      const count = reduceMotion ? 0 : Math.max(20, Math.round(s.cols * 0.5));
      leaves = Array.from({ length: count }, () => spawnLeaf(s, true));
      settled = [];
      glints = [];
      draw((performance.now() - start) / 1000);
    };

    const loop = (now: number) => {
      frameId = requestAnimationFrame(loop);
      if (now - lastFrame < FRAME_MS) return;
      const dt = Math.min((now - lastFrame) / 1000, 0.1);
      lastFrame = now;
      const t = (now - start) / 1000;
      update(dt, t);
      draw(t);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    if (!reduceMotion) frameId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
    };
  }, []);

  return (
    <div ref={containerRef} className={`relative w-full overflow-hidden ${className}`}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Animated ASCII art of a glowing cherry blossom tree under a starry night sky"
        className="absolute inset-0 h-full w-full"
      />
    </div>
  );
}
