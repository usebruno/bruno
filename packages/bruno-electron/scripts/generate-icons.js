#!/usr/bin/env node
'use strict';

/**
 * Poodle icon generator.
 *
 * Builds one 1024x1024 RGBA master from the pristine 1024x1024 RGB artwork, then
 * derives every shipped icon asset from that master. No npm dependencies; PNG
 * encode/decode uses only node:zlib. ICNS needs `iconutil` (macOS), with a
 * direct-writer fallback so the script still runs elsewhere.
 *
 * What the master looks like:
 *  - The dog is keyed off the white background (flood fill from the border, so
 *    any enclosed white would survive), edge pixels are un-mixed from white so
 *    there is no white fringe, then scaled and centred.
 *  - The dog is scaled so its longest side is DOG_BODY_FRACTION of the icon
 *    body, then composited on white inside an Apple-style squircle mask.
 *  - The dog is nudged DOG_X_OFFSET px right of the geometric centre, because
 *    the artwork's visual mass sits left of its bounding box: a purely
 *    geometric centre reads as left-shifted in the Dock.
 *  - Outside the squircle the alpha is 0, i.e. transparent corners.
 *
 * Geometry was measured from the macOS system app icons (Calculator, Notes,
 * Maps): the white body is 206/256 = 80.47% of the canvas (824/1024), centred,
 * and its boundary is a superellipse with exponent 4.84-4.97. We use BODY=824
 * and SQUIRCLE_EXP=4.9.
 *
 * Usage:
 *   node scripts/generate-icons.js [--dog-fraction=0.85] [--dog-x-offset=24] [--dry-run]
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const os = require('os');
const { execFileSync } = require('child_process');

const ELECTRON_ROOT = path.resolve(__dirname, '..');
const ICON_ROOT = path.join(ELECTRON_ROOT, 'resources', 'icons');
const SOURCE_PNG = path.join(__dirname, 'icon-source', 'poodle-1024x1024-rgb.png');

const MASTER = 1024;
const BODY = 824; // Apple macOS icon body: 80.47% of canvas
const SQUIRCLE_EXP = 4.9; // fitted from system icons (range 4.84-4.97)
const SUPER_SAMPLE = 4; // mask antialiasing

// The dog's longest side as a fraction of the squircle body. Apple's icon grid
// leaves 100px of canvas outside the body, so the historical "82% of the
// canvas" is not reachable without clipping the dog against the mask; this is
// expressed against the body instead. 0.85 leaves visible breathing room in
// the Dock at small sizes, where 0.90 read as edge-to-edge.
const DEFAULT_DOG_FRACTION = 0.85;

// Horizontal nudge, in 1024-canvas px, applied on top of the geometric centre.
// The bounding box is centred, but the dog's visual mass (tail and haunch) sits
// left of that box, so the geometric centre reads as shifted left. +24px
// restores the optical balance without breaking the mask margins.
const DEFAULT_DOG_X_OFFSET = 24;

const PNG_SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024];

// Files iconutil expects inside an .iconset directory.
const ICONSET_FILES = [
  ['icon_16x16.png', 16],
  ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32],
  ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128],
  ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256],
  ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512],
  ['icon_512x512@2x.png', 1024]
];

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

// ---------------------------------------------------------------- PNG codec

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function decodePng(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error(`not a PNG: ${file}`);
  let off = 8;
  let ihdr = null;
  const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') ihdr = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!ihdr) throw new Error(`missing IHDR: ${file}`);
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const bitDepth = ihdr[8];
  const colorType = ihdr[9];
  const interlace = ihdr[12];
  if (bitDepth !== 8 || interlace !== 0 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`unsupported PNG (depth=${bitDepth} color=${colorType} interlace=${interlace})`);
  }
  const ch = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * ch;
  const out = new Uint8Array(width * height * 4);
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  let p = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[p++];
    for (let i = 0; i < stride; i++) {
      const x = raw[p + i];
      const a = i >= ch ? cur[i - ch] : 0;
      const b = prev[i];
      const c = i >= ch ? prev[i - ch] : 0;
      let v;
      switch (filter) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: {
          const pa = Math.abs(b - c);
          const pb = Math.abs(a - c);
          const pc = Math.abs(a + b - 2 * c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`bad PNG filter ${filter}`);
      }
      cur[i] = v & 0xff;
    }
    p += stride;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const i = x * ch;
      out[o] = cur[i];
      out[o + 1] = cur[i + 1];
      out[o + 2] = cur[i + 2];
      out[o + 3] = ch === 4 ? cur[i + 3] : 255;
    }
    prev.set(cur);
  }
  return { width, height, data: out };
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const body = Buffer.concat([tag, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    for (let i = 0; i < stride; i++) raw[y * (stride + 1) + 1 + i] = rgba[y * stride + i];
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

// -------------------------------------------------------------- white keying

/**
 * Key the dog off its white background and return RGBA.
 *
 * 1. Flood fill near-white from the canvas border, so only background
 *    connected to the outside becomes transparent.
 * 2. Ring pixels (within RING px of the background) are antialiased blends
 *    between white and the dog's edge. Recover their coverage from luminance
 *    against the solid neighbour colour, then un-mix the white back out.
 */
function keyWhite(img, bgTol = 60) {
  const { width: W, height: H } = img;
  const src = img.data;
  const N = W * H;
  const BG_TOL2 = bgTol * bgTol;
  const RING = 2;
  const NEIGHBOUR_R = 3;

  const isBgCandidate = (i) => {
    const o = i * 4;
    const dr = 255 - src[o];
    const dg = 255 - src[o + 1];
    const db = 255 - src[o + 2];
    return dr * dr + dg * dg + db * db <= BG_TOL2;
  };

  const bg = new Uint8Array(N);
  let stack = new Int32Array(N);
  let sp = 0;
  const seed = (i) => {
    if (!bg[i] && isBgCandidate(i)) {
      bg[i] = 1;
      stack[sp++] = i;
    }
  };
  for (let x = 0; x < W; x++) {
    seed(x);
    seed((H - 1) * W + x);
  }
  for (let y = 0; y < H; y++) {
    seed(y * W);
    seed(y * W + W - 1);
  }
  while (sp > 0) {
    const i = stack[--sp];
    const x = i % W;
    const y = (i / W) | 0;
    if (x > 0) seed(i - 1);
    if (x < W - 1) seed(i + 1);
    if (y > 0) seed(i - W);
    if (y < H - 1) seed(i + W);
  }

  // Distance from background, capped at RING+1, for dog pixels.
  const dist = new Uint8Array(N).fill(255);
  let queue = new Int32Array(N);
  let qh = 0;
  let qt = 0;
  for (let i = 0; i < N; i++) {
    if (bg[i]) {
      dist[i] = 0;
      queue[qt++] = i;
    }
  }
  while (qh < qt) {
    const i = queue[qh++];
    const d = dist[i];
    if (d > RING) continue;
    const x = i % W;
    const y = (i / W) | 0;
    const visit = (j) => {
      if (dist[j] === 255) {
        dist[j] = d + 1;
        queue[qt++] = j;
      }
    };
    if (x > 0) visit(i - 1);
    if (x < W - 1) visit(i + 1);
    if (y > 0) visit(i - W);
    if (y < H - 1) visit(i + W);
  }

  const lum = (i) => {
    const o = i * 4;
    return 0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2];
  };

  const out = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    if (bg[i]) {
      out[o] = src[o];
      out[o + 1] = src[o + 1];
      out[o + 2] = src[o + 2];
      out[o + 3] = 0;
      continue;
    }
    let alpha = 1;
    if (dist[i] <= RING) {
      const x = i % W;
      const y = (i / W) | 0;
      let sum = 0;
      let cnt = 0;
      for (let dy = -NEIGHBOUR_R; dy <= NEIGHBOUR_R; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -NEIGHBOUR_R; dx <= NEIGHBOUR_R; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= W) continue;
          const j = yy * W + xx;
          if (bg[j] || dist[j] <= RING) continue;
          sum += lum(j);
          cnt++;
        }
      }
      const L = lum(i);
      if (cnt > 0) {
        const Ld = sum / cnt;
        if (Ld < 250) {
          alpha = (255 - L) / (255 - Ld);
          alpha = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
        }
      }
    }

    if (alpha >= 0.999) {
      out[o] = src[o];
      out[o + 1] = src[o + 1];
      out[o + 2] = src[o + 2];
      out[o + 3] = 255;
    } else if (alpha <= 0.001) {
      out[o] = src[o];
      out[o + 1] = src[o + 1];
      out[o + 2] = src[o + 2];
      out[o + 3] = 0;
    } else {
      // Un-mix white: C = a*F + (1-a)*255  =>  F = (C - (1-a)*255) / a
      const un = (c) => {
        const v = Math.round((c - (1 - alpha) * 255) / alpha);
        return v < 0 ? 0 : v > 255 ? 255 : v;
      };
      out[o] = un(src[o]);
      out[o + 1] = un(src[o + 1]);
      out[o + 2] = un(src[o + 2]);
      out[o + 3] = Math.round(alpha * 255);
    }
  }
  return { width: W, height: H, data: out };
}

function alphaBounds(img) {
  const { width: W, height: H, data } = img;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (data[(y * W + x) * 4 + 3] > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// ------------------------------------------------------------- resampling

function lanczos(x) {
  if (x === 0) return 1;
  const ax = Math.abs(x);
  if (ax >= 3) return 0;
  const px = Math.PI * x;
  return (Math.sin(px) / px) * (Math.sin(px / 3) / (px / 3));
}

function kernelWeights(srcLen, dstLen) {
  const scale = srcLen / dstLen;
  const filterScale = scale > 1 ? scale : 1;
  const support = 3 * filterScale;
  const out = new Array(dstLen);
  for (let i = 0; i < dstLen; i++) {
    const center = (i + 0.5) * scale;
    const j0 = Math.max(0, Math.floor(center - support));
    const j1 = Math.min(srcLen - 1, Math.ceil(center + support));
    const idx = [];
    const w = [];
    let total = 0;
    for (let j = j0; j <= j1; j++) {
      const wt = lanczos((j + 0.5 - center) / filterScale);
      if (wt !== 0) {
        idx.push(j);
        w.push(wt);
        total += wt;
      }
    }
    if (total !== 0) for (let k = 0; k < w.length; k++) w[k] /= total;
    out[i] = { idx, w };
  }
  return out;
}

/** Lanczos resample in premultiplied space, output straight RGBA. */
function resample(img, dstW, dstH) {
  const { width: sw, height: sh, data: src } = img;
  const wx = kernelWeights(sw, dstW);
  const wy = kernelWeights(sh, dstH);
  const tmp = new Float32Array(dstW * sh * 4);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < dstW; x++) {
      const { idx, w } = wx[x];
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < idx.length; k++) {
        const o = (y * sw + idx[k]) * 4;
        const al = src[o + 3] / 255;
        const wt = w[k];
        r += src[o] * al * wt;
        g += src[o + 1] * al * wt;
        b += src[o + 2] * al * wt;
        a += al * wt;
      }
      const p = (y * dstW + x) * 4;
      tmp[p] = r;
      tmp[p + 1] = g;
      tmp[p + 2] = b;
      tmp[p + 3] = a;
    }
  }
  const out = new Uint8Array(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      const { idx, w } = wy[y];
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < idx.length; k++) {
        const p = (idx[k] * dstW + x) * 4;
        const wt = w[k];
        r += tmp[p] * wt;
        g += tmp[p + 1] * wt;
        b += tmp[p + 2] * wt;
        a += tmp[p + 3] * wt;
      }
      const o = (y * dstW + x) * 4;
      if (a > 1e-6) {
        const cl = (v) => {
          const n = Math.round(v / a);
          return n < 0 ? 0 : n > 255 ? 255 : n;
        };
        const av = Math.round(a * 255);
        out[o] = cl(r);
        out[o + 1] = cl(g);
        out[o + 2] = cl(b);
        out[o + 3] = av < 0 ? 0 : av > 255 ? 255 : av;
      } else {
        out[o] = 0;
        out[o + 1] = 0;
        out[o + 2] = 0;
        out[o + 3] = 0;
      }
    }
  }
  return { width: dstW, height: dstH, data: out };
}

function crop(img, box) {
  const { width: W, data } = img;
  const out = new Uint8Array(box.w * box.h * 4);
  for (let y = 0; y < box.h; y++) {
    const sy = box.y0 + y;
    for (let x = 0; x < box.w; x++) {
      const s = (sy * W + box.x0 + x) * 4;
      const d = (y * box.w + x) * 4;
      out[d] = data[s];
      out[d + 1] = data[s + 1];
      out[d + 2] = data[s + 2];
      out[d + 3] = data[s + 3];
    }
  }
  return { width: box.w, height: box.h, data: out };
}

// ------------------------------------------------------------------ squircle

/** Coverage of a centred superellipse body, antialiased by supersampling. */
function squircleMask(size, body, exponent) {
  const cov = new Float32Array(size * size);
  const halfBody = body / 2;
  const ss = SUPER_SAMPLE;
  const axis = new Float32Array(size * ss);
  for (let i = 0; i < size * ss; i++) {
    const p = (i + 0.5) / ss - size / 2;
    axis[i] = Math.pow(Math.abs(p) / halfBody, exponent);
  }
  const inv = 1 / (ss * ss);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let acc = 0;
      for (let sy = 0; sy < ss; sy++) {
        const vy = axis[y * ss + sy];
        if (vy > 1) continue;
        for (let sx = 0; sx < ss; sx++) {
          if (axis[x * ss + sx] + vy <= 1) acc++;
        }
      }
      cov[y * size + x] = acc * inv;
    }
  }
  return cov;
}

/** Source-over dog (straight RGBA) on a white squircle. */
function composeMaster(dogLayer, mask) {
  const N = MASTER * MASTER;
  const out = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    const sa = dogLayer[o + 3] / 255;
    const da = mask[i];
    const outA = sa + da * (1 - sa);
    if (outA <= 1e-6) {
      out[o] = 255;
      out[o + 1] = 255;
      out[o + 2] = 255;
      out[o + 3] = 0;
      continue;
    }
    for (let c = 0; c < 3; c++) {
      const v = (dogLayer[o + c] * sa + 255 * da * (1 - sa)) / outA;
      out[o + c] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
    }
    out[o + 3] = Math.round(outA * 255);
  }
  return { width: MASTER, height: MASTER, data: out };
}

// -------------------------------------------------------------- ICO / ICNS

/** 32bpp DIB (BMP without file header) with an AND mask, for classic ICO. */
function icoBmp(img) {
  const { width: w, height: h, data } = img;
  const xorSize = w * h * 4;
  const maskRow = ((w + 31) >> 5) * 4;
  const maskSize = maskRow * h;
  const buf = Buffer.alloc(40 + xorSize + maskSize);
  buf.writeUInt32LE(40, 0);
  buf.writeInt32LE(w, 4);
  buf.writeInt32LE(h * 2, 8);
  buf.writeUInt16LE(1, 12);
  buf.writeUInt16LE(32, 14);
  buf.writeUInt32LE(0, 16);
  buf.writeUInt32LE(xorSize + maskSize, 20);
  for (let y = 0; y < h; y++) {
    const row = h - 1 - y;
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const d = 40 + (row * w + x) * 4;
      buf[d] = data[s + 2];
      buf[d + 1] = data[s + 1];
      buf[d + 2] = data[s];
      buf[d + 3] = data[s + 3];
      if (data[s + 3] === 0) {
        const m = 40 + xorSize + row * maskRow + (x >> 3);
        buf[m] |= 0x80 >> (x & 7);
      }
    }
  }
  return buf;
}

function buildIco(images) {
  const count = images.length;
  const entries = [];
  let offset = 6 + count * 16;
  const body = [];
  for (const { size, png, bmp } of images) {
    const payload = bmp ? bmp : png;
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(payload.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    body.push(payload);
    offset += payload.length;
  }
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);
  return Buffer.concat([header, ...entries, ...body]);
}

function buildIcnsDirect(pngBySize) {
  const types = [
    ['icp4', 16],
    ['icp5', 32],
    ['icp6', 64],
    ['ic07', 128],
    ['ic08', 256],
    ['ic09', 512],
    ['ic10', 1024],
    ['ic11', 32],
    ['ic12', 64],
    ['ic13', 256],
    ['ic14', 512]
  ];
  const chunks = types.map(([type, size]) => {
    const data = pngBySize[size];
    const head = Buffer.alloc(8);
    head.write('ascii', 0, 4, type);
    head.writeUInt32BE(8 + data.length, 4);
    return Buffer.concat([head, data]);
  });
  const total = 8 + chunks.reduce((n, c) => n + c.length, 0);
  const head = Buffer.alloc(8);
  head.write('ascii', 0, 4, 'icns');
  head.writeUInt32BE(total, 4);
  return Buffer.concat([head, ...chunks]);
}

function writeIcns(pngBySize, dest) {
  let iconutil = null;
  try {
    iconutil = execFileSync('which', ['iconutil'], { encoding: 'utf8' }).trim();
  } catch (_) {
    iconutil = null;
  }
  if (iconutil) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poodle-icon-'));
    const iconset = path.join(dir, 'Poodle.iconset');
    fs.mkdirSync(iconset);
    try {
      for (const [name, size] of ICONSET_FILES) {
        fs.writeFileSync(path.join(iconset, name), pngBySize[size]);
      }
      execFileSync(iconutil, ['-c', 'icns', iconset, '-o', dest]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return 'iconutil';
  }
  fs.writeFileSync(dest, buildIcnsDirect(pngBySize));
  return 'direct';
}

// -------------------------------------------------------------------- main

/** Build the 1024 RGBA master from the raw RGB artwork. */
function buildMaster(source, dogFraction, dogXOffset = DEFAULT_DOG_X_OFFSET, bgTol = 60) {
  const keyed = keyWhite(source, bgTol);
  const box = alphaBounds(keyed);
  const targetLong = Math.round(BODY * dogFraction);
  const scale = targetLong / Math.max(box.w, box.h);
  const dogW = Math.max(1, Math.round(box.w * scale));
  const dogH = Math.max(1, Math.round(box.h * scale));
  const scaled = resample(crop(keyed, box), dogW, dogH);

  const dogLayer = new Uint8Array(MASTER * MASTER * 4);
  const placed = alphaBounds(scaled);
  const offX = Math.round((MASTER - placed.w) / 2) - placed.x0 + dogXOffset;
  const offY = Math.round((MASTER - placed.h) / 2) - placed.y0;
  for (let y = 0; y < scaled.height; y++) {
    const dy = y + offY;
    if (dy < 0 || dy >= MASTER) continue;
    for (let x = 0; x < scaled.width; x++) {
      const dx = x + offX;
      if (dx < 0 || dx >= MASTER) continue;
      const s = (y * scaled.width + x) * 4;
      const d = (dy * MASTER + dx) * 4;
      dogLayer[d] = scaled.data[s];
      dogLayer[d + 1] = scaled.data[s + 1];
      dogLayer[d + 2] = scaled.data[s + 2];
      dogLayer[d + 3] = scaled.data[s + 3];
    }
  }

  const mask = squircleMask(MASTER, BODY, SQUIRCLE_EXP);
  const master = composeMaster(dogLayer, mask);
  const info = {
    sourceBBox: box,
    placed: { x: offX + placed.x0, y: offY + placed.y0, w: placed.w, h: placed.h }
  };
  return { keyed, master, info };
}

function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const fracArg = args.find((a) => a.startsWith('--dog-fraction='));
  const DOG_FRACTION = fracArg ? Number(fracArg.split('=')[1]) : DEFAULT_DOG_FRACTION;
  if (!(DOG_FRACTION > 0.1 && DOG_FRACTION < 1.0)) throw new Error('bad --dog-fraction');

  const offsetArg = args.find((a) => a.startsWith('--dog-x-offset='));
  const DOG_X_OFFSET = offsetArg ? Number(offsetArg.split('=')[1]) : DEFAULT_DOG_X_OFFSET;
  if (!Number.isFinite(DOG_X_OFFSET) || Math.abs(DOG_X_OFFSET) > 200) throw new Error('bad --dog-x-offset');

  const source = decodePng(SOURCE_PNG);
  if (source.width !== MASTER || source.height !== MASTER) {
    throw new Error(`source must be ${MASTER}x${MASTER}, got ${source.width}x${source.height}`);
  }

  const { master, info } = buildMaster(source, DOG_FRACTION, DOG_X_OFFSET);
  const b = info.sourceBBox;
  console.log(`source dog bbox: ${b.w}x${b.h} at ${b.x0},${b.y0}`);
  console.log(
    `dog placed: ${info.placed.w}x${info.placed.h} at ${info.placed.x},${info.placed.y} `
    + `(${DOG_FRACTION} of ${BODY}px body, x offset ${DOG_X_OFFSET > 0 ? '+' : ''}${DOG_X_OFFSET}px, `
    + `margin ${(BODY - DOG_FRACTION * BODY) / 2 | 0}px inside body)`
  );

  if (dryRun) {
    console.log('dry run: wrote nothing');
    return;
  }

  // 5. Derive every output from the master.
  const pngBySize = {};
  for (const size of PNG_SIZES) {
    pngBySize[size] = encodePng(
      size,
      size,
      size === MASTER ? master.data : resample(master, size, size).data
    );
  }

  const pngDir = path.join(ICON_ROOT, 'png');
  fs.mkdirSync(pngDir, { recursive: true });
  for (const size of PNG_SIZES) {
    fs.writeFileSync(path.join(pngDir, `${size}x${size}.png`), pngBySize[size]);
  }

  // About/window icon: same master, 256.
  const aboutPng = path.join(ELECTRON_ROOT, 'src', 'about', '256x256.png');
  fs.writeFileSync(aboutPng, pngBySize[256]);

  // Windows .ico: BMP entries up to 128, PNG for 256 (Vista+).
  const icoImages = ICO_SIZES.map((size) => {
    const img = size === MASTER ? master : { width: size, height: size, data: resample(master, size, size).data };
    return { size, png: pngBySize[size], bmp: size <= 128 ? icoBmp(img) : null };
  });
  const winDir = path.join(ICON_ROOT, 'win');
  fs.mkdirSync(winDir, { recursive: true });
  fs.writeFileSync(path.join(winDir, 'icon.ico'), buildIco(icoImages));

  // macOS .icns
  const macDir = path.join(ICON_ROOT, 'mac');
  fs.mkdirSync(macDir, { recursive: true });
  const icnsPath = path.join(macDir, 'icon.icns');
  const icnsWriter = writeIcns(pngBySize, icnsPath);

  console.log(`png: ${PNG_SIZES.length} sizes in ${path.relative(ELECTRON_ROOT, pngDir)}`);
  console.log(`about: ${path.relative(ELECTRON_ROOT, aboutPng)}`);
  console.log(`ico: ${ICO_SIZES.join(',')} in resources/icons/win/icon.ico`);
  console.log(`icns: ${ICONSET_FILES.length} entries via ${icnsWriter} -> resources/icons/mac/icon.icns`);
}

if (require.main === module) main();

module.exports = {
  BODY,
  MASTER,
  SQUIRCLE_EXP,
  decodePng,
  encodePng,
  keyWhite,
  resample,
  squircleMask,
  composeMaster,
  buildMaster
};
