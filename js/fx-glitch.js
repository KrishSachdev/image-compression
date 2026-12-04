// Glitch & motion: pixel sort, noise field, fire, melt, pixel memory, row
// memory, broken grid and curtain.
(function (CL) {
  "use strict";

  const F = CL.fx;

  // ── Pixel sort ───────────────────────────────────────────────────
  F.add({
    id: "pixelsort",
    name: "Pixel sort",
    group: "glitch",
    motion: true,
    params: [
      { k: "low", label: "Darkest sorted", min: 0, max: 100, v: 22, unit: "%" },
      { k: "high", label: "Brightest sorted", min: 0, max: 100, v: 82, unit: "%" },
      { k: "direction", label: "Direction", options: [["h", "Across"], ["v", "Up and down"]], v: "v" },
      { k: "order", label: "Order", options: [["up", "Dark to light"], ["down", "Light to dark"]], v: "up" },
      { k: "length", label: "Longest run", min: 5, max: 100, v: 60, unit: "%" },
    ],
    draw(c) {
      const { w, h, ctx, p, t, seed } = c;
      const image = ctx.createImageData(w, h);
      image.data.set(c.px);
      const out = new Uint32Array(image.data.buffer);
      const lum = c.lum;
      const wave = t ? Math.sin(t * 1.2) * 0.1 : 0;
      const lo = p.low / 100 + wave;
      const hi = p.high / 100 + wave;
      const vertical = p.direction === "v";
      const lines = vertical ? w : h;
      const span = vertical ? h : w;
      const maxRun = Math.max(4, (p.length / 100) * span);
      const stride = vertical ? w : 1;
      const lineStep = vertical ? 1 : w;
      const dir = p.order === "up" ? 1 : -1;
      for (let line = 0; line < lines; line += 1) {
        const base = line * lineStep;
        let s = 0;
        while (s < span) {
          const v = lum[base + s * stride];
          if (v < lo || v > hi) {
            s += 1;
            continue;
          }
          let e = s + 1;
          const limit = s + maxRun * (0.4 + F.hash(line, s, seed) * 0.6);
          while (e < span && e < limit) {
            const q = lum[base + e * stride];
            if (q < lo || q > hi) break;
            e += 1;
          }
          const len = e - s;
          if (len > 2) {
            const order = new Array(len);
            for (let i = 0; i < len; i += 1) order[i] = i;
            order.sort((a, b) => (lum[base + (s + a) * stride] - lum[base + (s + b) * stride]) * dir);
            const run = new Uint32Array(len);
            for (let i = 0; i < len; i += 1) run[i] = out[base + (s + order[i]) * stride];
            for (let i = 0; i < len; i += 1) out[base + (s + i) * stride] = run[i];
          }
          s = e;
        }
      }
      ctx.putImageData(image, 0, 0);
    },
  });

  // ── Noise field ──────────────────────────────────────────────────
  F.add({
    id: "noisefield",
    name: "Noise field",
    group: "glitch",
    motion: true,
    params: [
      { k: "scale", label: "Pattern size", min: 20, max: 500, v: 170 },
      { k: "force", label: "Push", min: 0, max: 200, v: 70 },
      { k: "detail", label: "Roughness", min: 1, max: 5, v: 3 },
    ],
    draw(c) {
      const { w, h, u, ctx, p, px, t, seed } = c;
      const image = ctx.createImageData(w, h);
      const d = image.data;
      const scale = p.scale * u;
      const force = p.force * u;
      // The field is worked out on a coarse grid, then smoothed per pixel.
      const step = 6;
      const gw = Math.ceil(w / step) + 2;
      const gh = Math.ceil(h / step) + 2;
      const fx = new Float32Array(gw * gh);
      const fy = new Float32Array(gw * gh);
      for (let y = 0; y < gh; y += 1) {
        for (let x = 0; x < gw; x += 1) {
          const a = F.fbm((x * step) / scale + t * 0.12, (y * step) / scale, p.detail, seed) * 12.56;
          fx[y * gw + x] = Math.cos(a);
          fy[y * gw + x] = Math.sin(a);
        }
      }
      for (let y = 0; y < h; y += 1) {
        const gy = y / step;
        const y0 = gy | 0;
        const ty = gy - y0;
        for (let x = 0; x < w; x += 1) {
          const gx = x / step;
          const x0 = gx | 0;
          const tx = gx - x0;
          const i = y0 * gw + x0;
          const vx = F.lerp(F.lerp(fx[i], fx[i + 1], tx), F.lerp(fx[i + gw], fx[i + gw + 1], tx), ty);
          const vy = F.lerp(F.lerp(fy[i], fy[i + 1], tx), F.lerp(fy[i + gw], fy[i + gw + 1], tx), ty);
          const sx = Math.min(w - 1, Math.max(0, (x + vx * force) | 0));
          const sy = Math.min(h - 1, Math.max(0, (y + vy * force) | 0));
          const q = (sy * w + sx) * 4;
          const j = (y * w + x) * 4;
          d[j] = px[q];
          d[j + 1] = px[q + 1];
          d[j + 2] = px[q + 2];
          d[j + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
    },
  });

  // ── Fire ─────────────────────────────────────────────────────────
  const FLAMES = {
    ember: [[0, [0, 0, 0]], [0.3, [90, 12, 0]], [0.6, [220, 70, 8]], [0.85, [255, 170, 50]], [1, [255, 240, 190]]],
    inferno: [[0, [0, 0, 0]], [0.22, [150, 14, 0]], [0.5, [255, 90, 0]], [0.75, [255, 200, 40]], [1, [255, 255, 235]]],
    blue: [[0, [0, 0, 0]], [0.3, [10, 20, 130]], [0.6, [30, 90, 255]], [0.85, [120, 200, 255]], [1, [240, 252, 255]]],
  };

  F.add({
    id: "fire",
    name: "Photo fire",
    group: "glitch",
    motion: true,
    params: [
      { k: "look", label: "Look", options: [["ember", "Ember"], ["inferno", "Inferno"], ["blue", "Blue hour"]], v: "ember" },
      { k: "power", label: "Intensity", min: 0, max: 100, v: 45 },
      { k: "heat", label: "Heat distortion", min: 0, max: 100, v: 45 },
      { k: "rise", label: "Flame height", min: 10, max: 100, v: 45 },
      { k: "keep", label: "Keep image detail", min: 0, max: 100, v: 75, unit: "%" },
      { k: "where", label: "Effect placement", options: [["edges", "Follow image edges"], ["all", "Across the image"]], v: "edges" },
    ],
    draw(c) {
      const { w, h, u, ctx, p, px, t, seed } = c;
      // Heat haze on the photo itself.
      const image = ctx.createImageData(w, h);
      const d = image.data;
      const haze = (p.heat / 100) * 14 * u;
      const dim = 0.3 + (p.keep / 100) * 0.7;
      const phase = t * 3 + seed;
      const rowShift = new Float32Array(h);
      for (let y = 0; y < h; y += 1) rowShift[y] = (F.noise(y / (34 * u) - t * 2.2, phase * 0.2, seed) - 0.5) * 2 * haze;
      for (let y = 0; y < h; y += 1) {
        const sft = rowShift[y] | 0;
        for (let x = 0; x < w; x += 1) {
          const sx = x + sft;
          const q = (y * w + (sx < 0 ? 0 : sx >= w ? w - 1 : sx)) * 4;
          const j = (y * w + x) * 4;
          d[j] = px[q] * dim;
          d[j + 1] = px[q + 1] * dim;
          d[j + 2] = px[q + 2] * dim;
          d[j + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);

      // Flames: a coarse map where heat spreads upward from the sources.
      const fw = Math.min(420, Math.round(w / 2));
      const fh = Math.max(8, Math.round((fw * h) / w));
      const key = `fire-${p.where}-${fw}`;
      let source = c.cache[key];
      if (!source) {
        const small = F.shrink(c.src, fw, fh);
        const lum = F.luminance(small.data, fw * fh);
        const edge = F.sobel(F.boxBlur(lum, fw, fh, 1), fw, fh).mag;
        source = new Float32Array(fw * fh);
        for (let i = 0; i < source.length; i += 1) {
          source[i] = p.where === "edges" ? F.clamp(edge[i] * 3.2 - 0.12) : F.clamp(lum[i] * 1.3 - 0.3);
        }
        source = F.boxBlur(source, fw, fh, 1);
        c.cache[key] = source;
      }
      const power = p.power / 100;
      const decay = 0.9 + (p.rise / 100) * 0.085;
      const heat = new Float32Array(fw * fh);
      for (let y = fh - 1; y >= 0; y -= 1) {
        for (let x = 0; x < fw; x += 1) {
          const i = y * fw + x;
          const sway = Math.round((F.noise(x * 0.06, y * 0.06 + t * 2.8, seed + 4) - 0.5) * 6);
          const below = y < fh - 1 ? heat[(y + 1) * fw + Math.min(fw - 1, Math.max(0, x + sway))] : 0;
          const flick = 0.55 + F.fbm(x * 0.09, y * 0.07 + t * 3.4, 3, seed + 7) * 0.9;
          heat[i] = Math.max(source[i] * power * 1.5 * flick, below * decay * (0.93 + flick * 0.06));
        }
      }
      const layer = CL.toolkit.canvas(fw, fh);
      const lc = layer.getContext("2d");
      const flame = lc.createImageData(fw, fh);
      const lut = c.cache[`flame-${p.look}`] || (c.cache[`flame-${p.look}`] = F.ramp(FLAMES[p.look]));
      for (let i = 0; i < heat.length; i += 1) {
        const q = Math.round(F.clamp(heat[i]) * 255) * 3;
        flame.data[i * 4] = lut[q];
        flame.data[i * 4 + 1] = lut[q + 1];
        flame.data[i * 4 + 2] = lut[q + 2];
        flame.data[i * 4 + 3] = 255;
      }
      lc.putImageData(flame, 0, 0);
      ctx.save();
      ctx.imageSmoothingQuality = "high";
      ctx.globalCompositeOperation = "lighter";
      ctx.drawImage(layer, 0, 0, w, h);
      ctx.restore();
    },
  });

  // ── Image melt ───────────────────────────────────────────────────
  F.add({
    id: "melt",
    name: "Image melt",
    group: "glitch",
    motion: true,
    params: [
      { k: "drip", label: "Drip length", min: 0, max: 100, v: 55 },
      { k: "width", label: "Drip width", min: 5, max: 150, v: 44 },
      { k: "start", label: "Melt starts at", min: 0, max: 90, v: 18, unit: "%" },
      { k: "swirl", label: "Swirl", min: 0, max: 100, v: 25 },
    ],
    draw(c) {
      const { w, h, u, ctx, p, px, t, seed } = c;
      const image = ctx.createImageData(w, h);
      const d = image.data;
      const reach = (p.drip / 100) * h * 0.9 * (t ? 0.65 + 0.35 * Math.sin(t * 0.8) : 1);
      const dripW = p.width * u;
      const col = new Float32Array(w);
      for (let x = 0; x < w; x += 1) {
        const n = F.fbm(x / dripW, 2.7, 3, seed);
        col[x] = F.clamp((n - 0.28) * 2.2) ** 2.2;
      }
      const start = p.start / 100;
      const swirl = (p.swirl / 100) * 60 * u;
      for (let y = 0; y < h; y += 1) {
        const v = y / h;
        const fade = F.smooth(start, 1, v);
        for (let x = 0; x < w; x += 1) {
          const pull = col[x] * reach * fade;
          const sy = Math.max(0, y - pull);
          const side = swirl ? (F.noise(x / (140 * u), y / (140 * u) + t * 0.2, seed + 3) - 0.5) * 2 * swirl * fade : 0;
          const sx = Math.min(w - 1, Math.max(0, (x + side) | 0));
          const q = ((sy | 0) * w + sx) * 4;
          const j = (y * w + x) * 4;
          d[j] = px[q];
          d[j + 1] = px[q + 1];
          d[j + 2] = px[q + 2];
          d[j + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
    },
  });

  // ── Pixel memory ─────────────────────────────────────────────────
  const MEMORY = {
    cobalt: ["#04082a", "#0a1a8c", "#2f58f0", "#e6ecff"],
    cyan: ["#02181e", "#0a5f70", "#21c4d8", "#effdff"],
    paper: ["#efe9dc", "#c9c1ad", "#e0432f", "#141414"],
    mono: ["#000000", "#4d4d4d", "#a6a6a6", "#ffffff"],
  };
  F.add({
    id: "pixelmemory",
    name: "Pixel memory",
    group: "glitch",
    motion: true,
    params: [
      { k: "cell", label: "Pixel size", min: 4, max: 60, v: 14 },
      { k: "palette", label: "Palette", options: [["cobalt", "Cobalt"], ["cyan", "Archive cyan"], ["paper", "Signal paper"], ["mono", "Mono record"]], v: "cobalt" },
      { k: "decay", label: "Memory loss", min: 0, max: 100, v: 35 },
      { k: "trail", label: "Row trails", min: 0, max: 100, v: 40 },
    ],
    draw(c) {
      const { w, h, u, ctx, p, t, seed } = c;
      const cell = Math.max(2, p.cell * u);
      const cols = Math.max(4, Math.round(w / cell));
      const rows = Math.max(4, Math.round(h / cell));
      const small = F.shrink(c.src, cols, rows);
      const lum = F.luminance(small.data, cols * rows);
      const tones = MEMORY[p.palette];
      const cw = w / cols;
      const ch = h / rows;
      const step = Math.floor(t * 6);
      ctx.fillStyle = tones[0];
      ctx.fillRect(0, 0, w, h);
      const n = tones.length;
      for (let y = 0; y < rows; y += 1) {
        let hold = -1;
        let left = 0;
        for (let x = 0; x < cols; x += 1) {
          const v = lum[y * cols + x];
          let tone = Math.min(n - 1, Math.floor(v * n));
          if (left > 0) {
            tone = hold;
            left -= 1;
          } else if (F.hash(x, y, seed + step) < (p.trail / 100) * 0.05) {
            hold = tone;
            left = 2 + Math.floor(F.hash(y, x, seed) * 16);
          }
          if (F.hash(x, y, seed + 5 + step) < (p.decay / 100) * 0.28) tone = Math.max(0, tone - 1 - Math.floor(F.hash(x, y, 2) * 2));
          if (tone === 0) continue;
          ctx.fillStyle = tones[tone];
          ctx.fillRect(Math.floor(x * cw), Math.floor(y * ch), Math.ceil(cw), Math.ceil(ch));
        }
      }
    },
  });

  // ── Row memory ───────────────────────────────────────────────────
  F.add({
    id: "rowmemory",
    name: "Row memory",
    group: "glitch",
    motion: true,
    params: [
      { k: "rows", label: "Row height", min: 2, max: 80, v: 12 },
      { k: "shift", label: "Sideways drift", min: 0, max: 100, v: 40 },
      { k: "stretch", label: "Stretched rows", min: 0, max: 100, v: 35 },
    ],
    draw(c) {
      const { w, h, u, ctx, p, t, seed } = c;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      const size = Math.max(1, p.rows * u);
      let y = 0;
      let i = 0;
      const step = Math.floor(t * 8);
      while (y < h) {
        const rowH = Math.min(h - y, Math.ceil(size * (0.5 + F.hash(i, 0, seed) * 1.4)));
        const push = (F.noise(i * 0.08, t * 0.8, seed) - 0.5) * 2 * (p.shift / 100) * w * 0.5;
        if (F.hash(i, 1, seed + step) < (p.stretch / 100) * 0.45) {
          const sx = F.hash(i, 2, seed) * w;
          ctx.drawImage(c.src, sx, y, Math.max(2, 6 * u), rowH, 0, y, w, rowH);
        } else {
          ctx.drawImage(c.src, 0, y, w, rowH, push, y, w, rowH);
          ctx.drawImage(c.src, 0, y, w, rowH, push + (push > 0 ? -w : w), y, w, rowH);
        }
        y += rowH;
        i += 1;
      }
    },
  });

  // ── Broken grid ──────────────────────────────────────────────────
  F.add({
    id: "modular",
    name: "Broken grid",
    group: "glitch",
    motion: true,
    params: [
      { k: "cell", label: "Tile size", min: 30, max: 400, v: 125 },
      { k: "shift", label: "Tiles moved", min: 0, max: 100, v: 40 },
      { k: "zoom", label: "Zoomed tiles", min: 0, max: 100, v: 25 },
      { k: "gap", label: "Gap", min: 0, max: 30, v: 5 },
    ],
    draw(c) {
      const { w, h, u, ctx, p, t, seed } = c;
      const cell = Math.max(8, p.cell * u);
      const cols = Math.max(1, Math.round(w / cell));
      const rows = Math.max(1, Math.round(h / cell));
      const cw = w / cols;
      const ch = h / rows;
      const gap = p.gap * u;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      const step = Math.floor(t * 2.5);
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          let sx = x * cw;
          let sy = y * ch;
          let sw = cw;
          let sh = ch;
          if (F.hash(x, y, seed + step) < p.shift / 200) {
            sx = Math.floor(F.hash(x, y, seed + 2 + step) * cols) * cw;
            sy = Math.floor(F.hash(x, y, seed + 3 + step) * rows) * ch;
          }
          if (F.hash(x, y, seed + 4) < p.zoom / 200) {
            sx += cw * 0.3;
            sy += ch * 0.3;
            sw *= 0.4;
            sh *= 0.4;
          }
          ctx.drawImage(c.src, sx, sy, sw, sh, x * cw + gap / 2, y * ch + gap / 2, cw - gap, ch - gap);
        }
      }
    },
  });

  // ── Colour curtain ───────────────────────────────────────────────
  F.add({
    id: "curtain",
    name: "Colour curtain",
    group: "glitch",
    motion: true,
    params: [
      { k: "drop", label: "Where it falls from", min: 5, max: 95, v: 45, unit: "%" },
      { k: "wave", label: "Wavy edge", min: 0, max: 100, v: 50 },
      { k: "spread", label: "Colour split", min: 0, max: 100, v: 40 },
    ],
    draw(c) {
      const { w, h, u, ctx, p, px, t, seed } = c;
      const image = ctx.createImageData(w, h);
      const d = image.data;
      const split = Math.round((p.spread / 100) * 40 * u);
      for (let x = 0; x < w; x += 1) {
        const edge = (p.drop / 100 + (F.fbm(x / (260 * u), t * 0.25, 3, seed) - 0.5) * (p.wave / 100) * 0.7) * h;
        const row = Math.min(h - 1, Math.max(0, edge | 0));
        const xr = Math.min(w - 1, x + split);
        const xb = Math.max(0, x - split);
        for (let y = 0; y < h; y += 1) {
          const j = (y * w + x) * 4;
          if (y < row) {
            d[j] = px[j];
            d[j + 1] = px[j + 1];
            d[j + 2] = px[j + 2];
          } else {
            d[j] = px[(row * w + xr) * 4];
            d[j + 1] = px[(row * w + x) * 4 + 1];
            d[j + 2] = px[(row * w + xb) * 4 + 2];
          }
          d[j + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
    },
  });
})(window.CL = window.CL || {});
