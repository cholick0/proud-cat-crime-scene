// Proud Cat, Obvious Crime Scene — one wordless picture, drawn in code.
// A smug orange tabby sits chin-up beside the flowerpot it definitely
// did not knock over. Node stdlib only, rendered at 2x and box-downsampled
// to a 1024x1024 PNG. No randomness, no clock: byte-identical every run.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const S = 2;
const W = 1024 * S;
const H = 1024 * S;
const img = new Uint8ClampedArray(W * H * 3);

type RGB = [number, number, number];
function hex(h: string): RGB {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16),
    parseInt(h.slice(5, 7), 16)];
}

// Paint render pixels in a 1024-space box where signed distance d < 0.
function paint(x0: number, y0: number, x1: number, y1: number,
  color: RGB, alpha: number, d: (x: number, y: number) => number): void {
  const px0 = Math.max(0, Math.floor(x0 * S));
  const py0 = Math.max(0, Math.floor(y0 * S));
  const px1 = Math.min(W - 1, Math.ceil(x1 * S));
  const py1 = Math.min(H - 1, Math.ceil(y1 * S));
  for (let py = py0; py <= py1; py++) {
    const y = (py + 0.5) / S;
    let o = (py * W + px0) * 3;
    for (let px = px0; px <= px1; px++, o += 3) {
      const x = (px + 0.5) / S;
      const cov = Math.max(0, Math.min(1, 0.5 - d(x, y) * S)) * alpha;
      if (cov <= 0) continue;
      img[o] += (color[0] - img[o]) * cov;
      img[o + 1] += (color[1] - img[o + 1]) * cov;
      img[o + 2] += (color[2] - img[o + 2]) * cov;
    }
  }
}

function circle(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  paint(cx - r - 2, cy - r - 2, cx + r + 2, cy + r + 2, c, a,
    (x, y) => Math.hypot(x - cx, y - cy) - r);
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB,
  rot = 0, a = 1): void {
  const cos = Math.cos(-rot), sin = Math.sin(-rot);
  const R = Math.max(rx, ry) + 2;
  paint(cx - R, cy - R, cx + R, cy + R, c, a, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const px = Math.abs(dx * cos - dy * sin);
    const py = Math.abs(dx * sin + dy * cos);
    const k1 = Math.hypot(px / rx, py / ry);
    const k2 = Math.hypot(px / (rx * rx), py / (ry * ry));
    return k2 === 0 ? -Math.min(rx, ry) : (k1 * (k1 - 1)) / k2;
  });
}

function capsule(x1: number, y1: number, x2: number, y2: number, w: number,
  c: RGB, a = 1): void {
  const vx = x2 - x1, vy = y2 - y1, len2 = vx * vx + vy * vy;
  paint(Math.min(x1, x2) - w - 2, Math.min(y1, y2) - w - 2,
    Math.max(x1, x2) + w + 2, Math.max(y1, y2) + w + 2, c, a, (x, y) => {
      let t = len2 === 0 ? 0 : ((x - x1) * vx + (y - y1) * vy) / len2;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(x - (x1 + vx * t), y - (y1 + vy * t)) - w;
    });
}

function rrect(cx: number, cy: number, hw: number, hh: number, r: number,
  c: RGB, rot = 0, a = 1): void {
  const cos = Math.cos(-rot), sin = Math.sin(-rot);
  const R = Math.hypot(hw, hh) + 2;
  paint(cx - R, cy - R, cx + R, cy + R, c, a, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const px = Math.abs(dx * cos - dy * sin) - (hw - r);
    const py = Math.abs(dx * sin + dy * cos) - (hh - r);
    const ax = Math.max(px, 0), ay = Math.max(py, 0);
    return Math.hypot(ax, ay) + Math.min(Math.max(px, py), 0) - r;
  });
}

function poly(pts: [number, number][], c: RGB, a = 1): void {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  paint(x0 - 2, y0 - 2, x1 + 2, y1 + 2, c, a, (x, y) => {
    let dist = 1e9, inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      const vx = xi - xj, vy = yi - yj, len2 = vx * vx + vy * vy;
      let t = len2 === 0 ? 0 : ((x - xj) * vx + (y - yj) * vy) / len2;
      t = Math.max(0, Math.min(1, t));
      dist = Math.min(dist, Math.hypot(x - (xj + vx * t), y - (yj + vy * t)));
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
        inside = !inside;
    }
    return inside ? -dist : dist;
  });
}

// Elliptical ring stroke, optionally only an arc a0..a1 (radians).
function ring(cx: number, cy: number, rx: number, ry: number, w: number,
  c: RGB, rot = 0, a = 1, a0 = -Math.PI, a1 = Math.PI): void {
  const cos = Math.cos(-rot), sin = Math.sin(-rot);
  const R = Math.max(rx, ry) + w + 2;
  paint(cx - R, cy - R, cx + R, cy + R, c, a, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const px = dx * cos - dy * sin, py = dx * sin + dy * cos;
    const ang = Math.atan2(py / ry, px / rx);
    if (ang < a0 || ang > a1) return 1e9;
    const k = Math.hypot(px / rx, py / ry);
    if (k === 0) return Math.min(rx, ry) - w;
    const grad = Math.hypot(px / (rx * rx * k), py / (ry * ry * k));
    return Math.abs(k - 1) / grad - w;
  });
}

function pawprint(cx: number, cy: number, s: number, rot: number,
  c: RGB, a: number): void {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const at = (lx: number, ly: number): [number, number] =>
    [cx + (lx * cos - ly * sin) * s, cy + (lx * sin + ly * cos) * s];
  const [px, py] = at(0, 10);
  ellipse(px, py, 16 * s, 13 * s, c, rot, a);
  for (const [lx, ly] of [[-24, -8], [-8, -20], [8, -20], [24, -8]] as const) {
    const [tx, ty] = at(lx, ly);
    ellipse(tx, ty, 6.5 * s, 9 * s, c, rot, a);
  }
}

// --- palette ---------------------------------------------------------------
const WALL = hex("#f3e3c2"), WALL_D = hex("#e8d0a4");
const FLOOR = hex("#a06a3c"), FLOOR_D = hex("#7d5027");
const RUG = hex("#3e7d74"), RUG_D = hex("#2f6159");
const FUR = hex("#e8913a"), FUR_D = hex("#c96f22"), FUR_L = hex("#f6b25e");
const CREAM = hex("#fff1d8"), INK = hex("#33200f"), PINK = hex("#e77a8b");
const TERRA = hex("#c65a35"), TERRA_D = hex("#9c3f21"), TERRA_L = hex("#dd7a4e");
const SOIL = hex("#4a2f1c"), SOIL_L = hex("#654325");
const LEAF = hex("#3f8f4f"), LEAF_D = hex("#2c6b3a");
const COFFEE = hex("#5b3520"), MUG = hex("#3a6ea5"), MUG_D = hex("#2b5480");

// --- room: sunlit wall, floorboards, rug -----------------------------------
paint(0, 0, 1024, 1024, WALL, 1, () => -1);
paint(0, 0, 1024, 720, WALL_D, 0.5, (_x, y) => (y - 300) / 800);
// window light patch + frame, upper left (where the pot used to live)
rrect(196, 218, 138, 168, 14, hex("#fdf6df"));
rrect(196, 218, 138, 168, 14, hex("#c9a86a"), 0, 0); // placeholder no-op
capsule(196, 54, 196, 382, 7, hex("#b98f52"));
capsule(62, 218, 330, 218, 7, hex("#b98f52"));
rrect(196, 392, 156, 13, 6, hex("#b98f52")); // sill, now empty
circle(120, 130, 34, hex("#ffd76a")); // sun
for (let i = 0; i < 8; i++) {
  const t = (i * Math.PI) / 4;
  capsule(120 + 46 * Math.cos(t), 130 + 46 * Math.sin(t),
    120 + 62 * Math.cos(t), 130 + 62 * Math.sin(t), 5, hex("#f2b33d"));
}
// picture frame hanging crooked on the wall — collateral damage
rrect(812, 196, 108, 82, 8, hex("#8a5a33"), 0.16);
rrect(812, 196, 92, 66, 5, hex("#dcead9"), 0.16);
circle(778, 176, 20, hex("#f2b33d"), 0.9);
poly([[736, 248], [792, 196], [838, 248]], LEAF, 0.85);
poly([[806, 248], [856, 206], [892, 248]], LEAF_D, 0.85);
// floor
poly([[0, 1024], [0, 700], [1024, 700], [1024, 1024]], FLOOR);
capsule(-10, 700, 1034, 700, 5, FLOOR_D);
for (let i = 0; i < 8; i++)
  capsule(-20, 736 + i * 40, 1044, 736 + i * 40, 2, FLOOR_D, 0.55);
for (let i = 0; i < 7; i++)
  capsule(70 + i * 155, 700, 10 + i * 170, 1024, 2, FLOOR_D, 0.4);
// rug under the scene of the crime
ellipse(520, 888, 452, 118, RUG);
ellipse(520, 888, 452, 118, RUG_D, 0, 0);
ring(520, 888, 420, 102, 7, hex("#e9c46a"), 0, 0.8);
ring(520, 888, 372, 84, 5, hex("#e9c46a"), 0, 0.55);

// --- shadows ---------------------------------------------------------------
ellipse(405, 902, 215, 40, hex("#000000"), 0, 0.18);
ellipse(778, 902, 190, 34, hex("#000000"), 0, 0.18);
ellipse(168, 942, 130, 26, hex("#000000"), 0, 0.16);

// --- spilled coffee, foreground left ---------------------------------------
ellipse(238, 936, 150, 34, COFFEE, 0, 0.92);
ellipse(330, 918, 62, 17, COFFEE, -0.15, 0.85);
ellipse(150, 962, 88, 20, COFFEE, 0.08, 0.8);
for (const [x, y, r] of [[392, 946, 9], [418, 928, 6], [96, 918, 7],
  [64, 946, 5], [352, 968, 7]] as const) circle(x, y, r, COFFEE, 0.85);
// mug on its side, mouth toward the puddle
rrect(128, 884, 66, 52, 16, MUG, 1.35);
ellipse(176, 918, 20, 46, MUG_D, 1.35);
ellipse(176, 918, 13, 36, COFFEE, 1.35);
ring(86, 884, 28, 36, 11, MUG, 0, 1, 0.45 * Math.PI, 1.55 * Math.PI); // handle
capsule(96, 838, 150, 872, 9, hex("#ffffff"), 0.35); // glaze shine
pawprint(258, 932, 0.85, 0.5, hex("#3c2110"), 0.55); // print in the coffee

// --- the overturned flowerpot, right ---------------------------------------
// soil spilling out of the mouth toward the cat
ellipse(648, 888, 112, 40, SOIL);
ellipse(596, 910, 82, 28, SOIL, 0, 0.95);
ellipse(680, 862, 70, 28, SOIL_L);
for (const [x, y, r] of [[576, 876, 15], [626, 850, 12], [672, 902, 14],
  [540, 906, 10], [716, 894, 11], [606, 924, 9], [512, 928, 7]] as const)
  circle(x, y, r, SOIL_L, 0.9);
// pot body lying on its side, wide mouth left, base right
poly([[664, 742], [884, 776], [884, 892], [664, 902]], TERRA);
poly([[664, 742], [884, 776], [884, 812], [664, 792]], TERRA_L, 0.75);
ellipse(884, 834, 24, 58, TERRA_D); // base
ellipse(664, 822, 40, 82, TERRA_D); // rim
ellipse(660, 822, 29, 68, hex("#3a2415")); // dark mouth
ellipse(652, 846, 20, 40, SOIL); // soil still inside
capsule(700, 772, 852, 796, 7, hex("#ffffff"), 0.28); // shine
// cracks
capsule(792, 800, 822, 838, 3.5, TERRA_D);
capsule(822, 838, 806, 872, 3.5, TERRA_D);
capsule(822, 838, 856, 852, 3, TERRA_D);
// terracotta shards
poly([[612, 936], [652, 922], [640, 950]], TERRA);
poly([[700, 946], [736, 934], [728, 958]], TERRA_D);
poly([[872, 926], [902, 914], [898, 940]], TERRA);
// the plant, sprawled face-down in its own soil, in the gap by the cat
capsule(650, 824, 584, 762, 8, LEAF_D);
capsule(648, 844, 566, 826, 8, LEAF_D);
capsule(652, 864, 600, 916, 7, LEAF_D);
for (const [x, y, rot] of [[572, 742, -0.7], [548, 782, -1.2], [556, 830, -1.6],
  [584, 896, -2.2], [624, 932, -2.7], [606, 726, -0.3]] as const) {
  ellipse(x, y, 42, 17, LEAF, rot);
  capsule(x - 34 * Math.cos(rot), y - 34 * Math.sin(rot),
    x + 34 * Math.cos(rot), y + 34 * Math.sin(rot), 2.5, LEAF_D, 0.8);
}
// one pink flower, face down, petals splayed
for (let i = 0; i < 6; i++) {
  const t = (i * Math.PI) / 3 + 0.4;
  ellipse(578 + 30 * Math.cos(t), 796 + 22 * Math.sin(t), 24, 14, PINK, t);
}
circle(578, 796, 15, hex("#f2b33d"));
// soil pawprints: a trail from the pot straight to the cat
pawprint(632, 952, 0.95, -1.1, SOIL, 0.75);
pawprint(560, 972, 0.95, -1.35, SOIL, 0.65);
pawprint(492, 952, 0.9, -1.15, SOIL, 0.55);

// --- the cat: sitting tall, chin up, utterly innocent ----------------------
// tail curled around the right haunch, tip resting by the soil
capsule(516, 848, 584, 892, 26, FUR);
capsule(584, 892, 622, 872, 24, FUR);
capsule(592, 888, 612, 874, 23, FUR_D, 0.8); // tail stripe
ellipse(630, 866, 24, 20, FUR_L, 0.4); // pale tail tip
// haunches + body, chest out
ellipse(292, 788, 86, 116, FUR, 0.35);
ellipse(512, 788, 86, 116, FUR, -0.35);
ellipse(402, 682, 152, 218, FUR);
ellipse(402, 726, 78, 156, CREAM); // proud white chest
// tabby stripes on the flanks
for (const [x, y, rot] of [[282, 640, 0.5], [272, 706, 0.65], [522, 640, -0.5],
  [532, 706, -0.65]] as const) capsule(x - 26 * Math.cos(rot), y - 26 * Math.sin(rot),
    x + 26 * Math.cos(rot), y + 26 * Math.sin(rot), 9, FUR_D, 0.8);
// front legs, perfectly parallel, like a statue of innocence
capsule(352, 700, 348, 862, 34, FUR);
capsule(452, 700, 456, 862, 34, FUR);
ellipse(348, 876, 44, 26, CREAM);
ellipse(456, 876, 44, 26, CREAM);
for (const dx of [-16, 0, 16]) {
  capsule(348 + dx, 862, 348 + dx, 884, 3, FUR_D, 0.7);
  capsule(456 + dx, 862, 456 + dx, 884, 3, FUR_D, 0.7);
}
// ...except the right paw is caked in soil
ellipse(468, 884, 30, 17, SOIL, 0.2, 0.9);
circle(446, 868, 10, SOIL, 0.85);
circle(486, 866, 8, SOIL_L, 0.9);
circle(402, 906, 6, SOIL, 0.8);
// ears, tall and unbothered
poly([[300, 356], [282, 216], [392, 292]], FUR);
poly([[504, 356], [522, 216], [412, 292]], FUR);
poly([[312, 336], [300, 252], [368, 298]], PINK, 0.85);
poly([[492, 336], [504, 252], [436, 298]], PINK, 0.85);
// head held high
circle(402, 432, 148, FUR);
ellipse(402, 386, 128, 96, FUR_L, 0, 0.5);
// forehead stripes
for (const dx of [-44, 0, 44])
  capsule(402 + dx, 296, 402 + dx * 1.15, 344, 8, FUR_D, 0.85);
// cream muzzle, chin lifted
ellipse(402, 508, 86, 58, CREAM);
ellipse(402, 552, 44, 30, CREAM);
// serene closed eyes (^^), raised brows: the face of a cat that did nothing
ring(336, 446, 40, 30, 8, INK, 0, 1, -0.92 * Math.PI, -0.08 * Math.PI);
ring(468, 446, 40, 30, 8, INK, 0, 1, -0.92 * Math.PI, -0.08 * Math.PI);
ring(336, 402, 44, 26, 6, FUR_D, 0, 0.9, -0.85 * Math.PI, -0.15 * Math.PI);
ring(468, 402, 44, 26, 6, FUR_D, 0, 0.9, -0.85 * Math.PI, -0.15 * Math.PI);
// tiny pink nose + smug little mouth, one corner lifted higher
poly([[386, 486], [418, 486], [402, 504]], PINK);
capsule(402, 504, 402, 518, 4, INK);
ring(380, 514, 24, 16, 5, INK, 0, 1, 0.1 * Math.PI, 0.75 * Math.PI);
ring(426, 510, 24, 16, 5, INK, 0, 1, 0.25 * Math.PI, 0.95 * Math.PI);
// blush + whiskers
ellipse(300, 500, 30, 16, PINK, 0, 0.45);
ellipse(504, 500, 30, 16, PINK, 0, 0.45);
for (const [x1, y1, x2, y2] of [[322, 496, 196, 470], [320, 516, 200, 522],
  [326, 534, 222, 568], [482, 496, 608, 470], [484, 516, 604, 522],
  [478, 534, 582, 568]] as const)
  capsule(x1, y1, x2, y2, 3, hex("#ffffff"), 0.85);
// a single leaf stuck to the top of the head — evidence it has not noticed
ellipse(452, 282, 40, 16, LEAF, -0.55);
capsule(420, 300, 484, 264, 2.5, LEAF_D, 0.9);
// a soil smudge on one cheek, for good measure
circle(516, 452, 11, SOIL, 0.55);
circle(532, 468, 7, SOIL, 0.5);

// foreground evidence, in front of everything: spilled soil, the sprawled
// plant and its flower, right where the cat is pretending not to look
ellipse(646, 918, 104, 30, SOIL, 0, 0.96);
ellipse(590, 934, 66, 22, SOIL, 0, 0.92);
for (const [x, y, r] of [[600, 908, 12], [668, 900, 11], [712, 922, 10],
  [556, 924, 8]] as const) circle(x, y, r, SOIL_L, 0.9);
capsule(660, 900, 576, 864, 8, LEAF_D);
capsule(664, 916, 592, 928, 7, LEAF_D);
for (const [x, y, rot] of [[560, 850, -0.8], [588, 884, -1.7],
  [606, 940, -2.6], [640, 956, -2.9]] as const) {
  ellipse(x, y, 44, 18, LEAF, rot);
  capsule(x - 36 * Math.cos(rot), y - 36 * Math.sin(rot),
    x + 36 * Math.cos(rot), y + 36 * Math.sin(rot), 2.5, LEAF_D, 0.8);
}
for (let i = 0; i < 6; i++) {
  const t = (i * Math.PI) / 3 + 0.4;
  ellipse(540 + 32 * Math.cos(t), 888 + 24 * Math.sin(t), 26, 15, PINK, t);
}
circle(540, 888, 16, hex("#f2b33d"));

// soft vignette
paint(0, 0, 1024, 1024, hex("#3a2410"), 0.16, (x, y) =>
  (640 - Math.hypot(x - 512, y - 512)) / 320);

// --- downsample + PNG encode -----------------------------------------------
function downsample(): Uint8ClampedArray {
  const out = new Uint8ClampedArray(1024 * 1024 * 3);
  for (let y = 0; y < 1024; y++) {
    for (let x = 0; x < 1024; x++) {
      const o = (y * 1024 + x) * 3;
      const i = ((y * S) * W + x * S) * 3;
      for (let ch = 0; ch < 3; ch++) {
        out[o + ch] = (img[i + ch] + img[i + 3 + ch] +
          img[i + W * 3 + ch] + img[i + W * 3 + 3 + ch]) / 4;
      }
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++)
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

function encodePng(pixels: Uint8ClampedArray): Buffer {
  const raw = Buffer.alloc(1024 * (1 + 1024 * 3));
  for (let y = 0; y < 1024; y++) {
    raw[y * (1 + 1024 * 3)] = 0;
    Buffer.from(pixels.buffer, y * 1024 * 3, 1024 * 3)
      .copy(raw, y * (1 + 1024 * 3) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1024, 0);
  ihdr.writeUInt32BE(1024, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// The grader provides the output folder; it may already exist (mounted) —
// never delete or recreate it. Locally an env var points at a test folder.
const outDir =
  process.env.MAKEFUN_OUTPUT_DIR ?? process.env.OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
const png = encodePng(downsample());
writeFileSync(join(outDir, "entry.png"), png);
console.log(`wrote ${join(outDir, "entry.png")} (${png.length} bytes)`);
