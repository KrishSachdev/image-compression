// Retro & print: ASCII, colour dither, halftone, dots, crosshatch, VHS,
// matrix rain, blockify and threshold.
(function (CL) {
  "use strict";

  const F = CL.fx;

  // ── ASCII ────────────────────────────────────────────────────────
  const CHARSETS = {
    standard: " .:-=+*#%@",
    detailed: " .'`^\",:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
    blocks: " ░▒▓█",
    binary: " 01",
    dots: " ·•●",
    glyphs: " ·+×○□◇#",
    letters: " abcdefghijklmnopqrstuvwxyz",
  };
  const INK = {
    photo: null,
    ice: [[0, [10, 20, 60]], [0.5, [60, 140, 255]], [1, [225, 250, 255]]],
    green: [[0, [0, 40, 10]], [0.6, [20, 220, 90]], [1, [210, 255, 220]]],
    amber: [[0, [50, 20, 0]], [0.6, [255, 165, 30]], [1, [255, 240, 200]]],
    mono: [[0, [70, 70, 70]], [1, [255, 255, 255]]],
    ink: [[0, [40, 40, 40]], [1, [10, 10, 10]]],
  };

  function asciiGrid(c) {
    const { w, h, u, p } = c;
    const cell = Math.max(3, p.cell * u);
    const cols = Math.max(4, Math.round(w / cell));
    const rows = Math.max(4, Math.round(h / (cell * 1.8)));
    const small = F.shrink(c.src, cols, rows);
    return { cell, cols, rows, small, lum: F.luminance(small.data, cols * rows) };
  }

  function charsFor(p) {
    const set = p.custom ? ` ${p.custom}` : CHARSETS[p.chars] || CHARSETS.standard;
    return Array.from(set);
  }

  F.add({
    id: "ascii",
    name: "ASCII",
    group: "retro",
    motion: true,
    params: [
      { k: "cell", label: "Letter size", min: 3, max: 40, v: 6, step: 0.5 },
      { k: "chars", label: "Characters", options: [["standard", "Standard"], ["detailed", "Detailed"], ["blocks", "Blocks"], ["binary", "Binary"], ["dots", "Dots"], ["glyphs", "Glyphs"], ["letters", "Letters"]], v: "standard" },
      { k: "custom", label: "Your own characters", type: "text", v: "" },
      { k: "colour", label: "Colour", options: [["photo", "From the photo"], ["ice", "Ice"], ["green", "Green"], ["amber", "Amber"], ["mono", "White"], ["ink", "Ink on paper"]], v: "photo" },
      { k: "contrast", label: "Contrast", min: -20, max: 100, v: 25 },
      { k: "invert", label: "Swap light and dark", type: "toggle", v: false },
    ],
    draw(c) {
      const { ow: w, oh: h, ctx, p, t, seed } = c;
      const { cols, rows, small, lum } = asciiGrid(c);
      const chars = charsFor(p);
      const paper = p.colour === "ink";
      ctx.fillStyle = paper ? "#f2efe8" : "#000000";
      ctx.fillRect(0, 0, w, h);
      const lut = INK[p.colour] ? F.ramp(INK[p.colour]) : null;
      const cw = w / cols;
      const ch = h / rows;
      ctx.font = `${Math.ceil(ch * 1.02)}px ui-monospace, Consolas, Menlo, "Courier New", monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const k = 1 + p.contrast / 50;
      const step = Math.floor(t * 12);
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          const i = y * cols + x;
          let v = F.clamp((lum[i] - 0.5) * k + 0.5);
          if (p.invert !== paper) v = 1 - v;
          if (t && F.hash(x, y, seed + step) > 0.985) v = F.clamp(v + 0.25);
          const glyph = chars[Math.min(chars.length - 1, Math.floor(v * chars.length))];
          if (glyph === " ") continue;
          if (lut) {
            const q = Math.round(v * 255) * 3;
            ctx.fillStyle = `rgb(${lut[q]},${lut[q + 1]},${lut[q + 2]})`;
          } else {
            // Thin letters look dim, so lift the photo's colour.
            const lift = 1.5 + (1 - lum[i]) * 0.6;
            ctx.fillStyle = `rgb(${small.data[i * 4] * lift + 30},${small.data[i * 4 + 1] * lift + 30},${small.data[i * 4 + 2] * lift + 30})`;
          }
          ctx.fillText(glyph, (x + 0.5) * cw, (y + 0.5) * ch);
        }
      }
    },
    // The same picture as plain text, for the .txt download.
    text(c) {
      const { cols, rows, lum } = asciiGrid(c);
      const chars = charsFor(c.p);
      const k = 1 + c.p.contrast / 50;
      const lines = [];
      for (let y = 0; y < rows; y += 1) {
        let line = "";
        for (let x = 0; x < cols; x += 1) {
          let v = F.clamp((lum[y * cols + x] - 0.5) * k + 0.5);
          if (c.p.invert) v = 1 - v;
          line += chars[Math.min(chars.length - 1, Math.floor(v * chars.length))];
        }
        lines.push(line.trimEnd());
      }
      return lines.join("\n");
    },
  });

  // ── Colour dither ────────────────────────────────────────────────
  const PALETTES = {
    cobalt: ["#0a1a8c", "#f2efe6"],
    electric: ["#0015ff", "#000000", "#ffffff"],
    cyan: ["#04343f", "#10b5c9", "#e9fbfd"],
    forest: ["#0f2b1d", "#3f7d4e", "#efe9d6"],
    signal: ["#120406", "#e0162b", "#f6efe6"],
    mono: ["#000000", "#555555", "#aaaaaa", "#ffffff"],
    gameboy: ["#0f380f", "#306230", "#8bac0f", "#9bbc0f"],
    cga: ["#000000", "#55ffff", "#ff55ff", "#ffffff"],
    sunset: ["#1a0b2e", "#7a1e6c", "#ef5a3c", "#ffd166"],
  };

  F.add({
    id: "dither",
    name: "Colour dither",
    group: "retro",
    params: [
      { k: "palette", label: "Palette", options: [["cobalt", "Cobalt paper"], ["electric", "Electric cobalt"], ["cyan", "Cyan print"], ["forest", "Forest ink"], ["signal", "Signal red"], ["mono", "Mono press"], ["gameboy", "Handheld green"], ["cga", "Early PC"], ["sunset", "Sunset"]], v: "cobalt" },
      { k: "method", label: "Pattern", options: F.METHODS, v: "atkinson" },
      { k: "dot", label: "Dot size", min: 1, max: 12, v: 2.5, step: 0.5 },
      { k: "contrast", label: "Contrast", min: -20, max: 100, v: 20 },
    ],
    draw(c) {
      const { w, h, u, ctx, p } = c;
      const cell = Math.max(1, p.dot * u);
      const sw = Math.max(2, Math.round(w / cell));
      const sh = Math.max(2, Math.round(h / cell));
      const small = F.shrink(c.src, sw, sh);
      const colours = PALETTES[p.palette].map(F.rgb);
      const grey = F.greyContrast(F.luminance(small.data, sw * sh), sw * sh, p.contrast, 0);
      const tones = F.ditherGrey(grey, sw, sh, p.method, colours.length);
      const tile = CL.toolkit.canvas(sw, sh);
      const tc = tile.getContext("2d");
      const image = tc.createImageData(sw, sh);
      for (let i = 0; i < tones.length; i += 1) {
        const q = colours[tones[i]];
        image.data[i * 4] = q[0];
        image.data[i * 4 + 1] = q[1];
        image.data[i * 4 + 2] = q[2];
        image.data[i * 4 + 3] = 255;
      }
      tc.putImageData(image, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tile, 0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
    },
  });

  // ── Halftone ─────────────────────────────────────────────────────
  F.add({
    id: "halftone",
    name: "Halftone",
    group: "retro",
    params: [
      { k: "dot", label: "Dot size", min: 3, max: 40, v: 9, step: 0.5 },
      { k: "angle", label: "Angle", min: 0, max: 90, v: 45, unit: "°" },
      { k: "mode", label: "Inks", options: [["mono", "One ink"], ["cmyk", "Four-colour print"]], v: "mono" },
      { k: "ink", label: "Ink", type: "color", v: "#111111" },
      { k: "paper", label: "Paper", type: "color", v: "#f4f1ea" },
    ],
    draw(c) {
      const { w, h, u, ctx, p, px } = c;
      const size = Math.max(2, p.dot * u);
      const image = ctx.createImageData(w, h);
      const d = image.data;
      const paper = F.rgb(p.paper);
      const screens = p.mode === "cmyk"
        ? [{ a: 15, ch: 0, ink: [0, 174, 239] }, { a: 75, ch: 1, ink: [236, 0, 140] }, { a: 0, ch: 2, ink: [255, 222, 0] }, { a: 45, ch: 3, ink: [20, 20, 20] }]
        : [{ a: p.angle, ch: 3, ink: F.rgb(p.ink) }];
      for (let i = 0, j = 0; i < w * h; i += 1, j += 4) {
        d[j] = paper[0];
        d[j + 1] = paper[1];
        d[j + 2] = paper[2];
        d[j + 3] = 255;
      }
      const edgeSoft = 1 / size;
      for (const s of screens) {
        const r = (s.a * Math.PI) / 180;
        const cos = Math.cos(r);
        const sin = Math.sin(r);
        for (let y = 0; y < h; y += 1) {
          for (let x = 0; x < w; x += 1) {
            const gx = (x * cos + y * sin) / size;
            const gy = (-x * sin + y * cos) / size;
            const cx = Math.floor(gx) + 0.5;
            const cy = Math.floor(gy) + 0.5;
            const sx = Math.round((cx * cos - cy * sin) * size);
            const sy = Math.round((cx * sin + cy * cos) * size);
            const q = (Math.min(h - 1, Math.max(0, sy)) * w + Math.min(w - 1, Math.max(0, sx))) * 4;
            const R = px[q] / 255;
            const G = px[q + 1] / 255;
            const B = px[q + 2] / 255;
            let amount;
            if (s.ch === 3 && p.mode === "mono") amount = 1 - (R * 0.2126 + G * 0.7152 + B * 0.0722);
            else {
              const K = 1 - Math.max(R, G, B);
              if (s.ch === 3) amount = K;
              else amount = K >= 1 ? 0 : (1 - [R, G, B][s.ch] - K) / (1 - K);
            }
            const dist = Math.hypot(gx - cx, gy - cy);
            const radius = Math.sqrt(F.clamp(amount)) * 0.74;
            const cover = F.clamp((radius - dist) / edgeSoft + 0.5);
            if (cover <= 0) continue;
            const j = (y * w + x) * 4;
            d[j] = F.lerp(d[j], (d[j] * s.ink[0]) / 255, cover);
            d[j + 1] = F.lerp(d[j + 1], (d[j + 1] * s.ink[1]) / 255, cover);
            d[j + 2] = F.lerp(d[j + 2], (d[j + 2] * s.ink[2]) / 255, cover);
          }
        }
      }
      ctx.putImageData(image, 0, 0);
    },
  });

  // ── Dots ─────────────────────────────────────────────────────────
  F.add({
    id: "dots",
    name: "Dots",
    group: "retro",
    params: [
      { k: "cell", label: "Grid size", min: 4, max: 50, v: 12, step: 0.5 },
      { k: "shape", label: "Shape", options: [["circle", "Circle"], ["square", "Square"], ["diamond", "Diamond"]], v: "circle" },
      { k: "colour", label: "Colour", options: [["photo", "From the photo"], ["white", "White"]], v: "photo" },
      { k: "scale", label: "Dot growth", min: 20, max: 140, v: 100, unit: "%" },
    ],
    draw(c) {
      const { w, h, u, ctx, p } = c;
      const cell = Math.max(2, p.cell * u);
      const cols = Math.max(2, Math.round(w / cell));
      const rows = Math.max(2, Math.round(h / cell));
      const small = F.shrink(c.src, cols, rows);
      const lum = F.luminance(small.data, cols * rows);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      const cw = w / cols;
      const ch = h / rows;
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          const i = y * cols + x;
          const r = Math.sqrt(lum[i]) * Math.min(cw, ch) * 0.55 * (p.scale / 100);
          if (r < 0.2) continue;
          ctx.fillStyle = p.colour === "white" ? "#fff" : `rgb(${small.data[i * 4]},${small.data[i * 4 + 1]},${small.data[i * 4 + 2]})`;
          const cx = (x + 0.5) * cw;
          const cy = (y + 0.5) * ch;
          ctx.beginPath();
          if (p.shape === "circle") ctx.arc(cx, cy, r, 0, 6.2832);
          else if (p.shape === "square") ctx.rect(cx - r, cy - r, r * 2, r * 2);
          else {
            ctx.moveTo(cx, cy - r * 1.3);
            ctx.lineTo(cx + r * 1.3, cy);
            ctx.lineTo(cx, cy + r * 1.3);
            ctx.lineTo(cx - r * 1.3, cy);
          }
          ctx.fill();
        }
      }
    },
  });

  // ── Crosshatch ───────────────────────────────────────────────────
  F.add({
    id: "crosshatch",
    name: "Crosshatch",
    group: "retro",
    params: [
      { k: "gap", label: "Line gap", min: 3, max: 30, v: 8, step: 0.5 },
      { k: "weight", label: "Line weight", min: 10, max: 70, v: 30, unit: "%" },
      { k: "ink", label: "Ink", type: "color", v: "#141414" },
      { k: "paper", label: "Paper", type: "color", v: "#f3efe4" },
    ],
    draw(c) {
      const { w, h, u, ctx, p } = c;
      const lum = F.boxBlur(c.lum, w, h, Math.max(1, 1.5 * u));
      const image = ctx.createImageData(w, h);
      const d = image.data;
      const ink = F.rgb(p.ink);
      const paper = F.rgb(p.paper);
      const gap = Math.max(2, p.gap * u);
      const weight = p.weight / 100;
      const layers = [[0.8, 45], [0.6, -45], [0.42, 0], [0.26, 90], [0.14, 20]].map(([cut, a]) => ({ cut, c: Math.cos((a * Math.PI) / 180), s: Math.sin((a * Math.PI) / 180) }));
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const i = y * w + x;
          const v = lum[i];
          let on = 0;
          for (const layer of layers) {
            if (v >= layer.cut) continue;
            const wob = F.noise(x / (40 * u), y / (40 * u), 3) * 0.5;
            const along = (x * layer.c + y * layer.s) / gap + wob;
            const f = along - Math.floor(along);
            on = Math.max(on, F.smooth(weight + 0.08, weight - 0.04, f));
          }
          const j = i * 4;
          d[j] = F.lerp(paper[0], ink[0], on);
          d[j + 1] = F.lerp(paper[1], ink[1], on);
          d[j + 2] = F.lerp(paper[2], ink[2], on);
          d[j + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
    },
  });

  // ── VHS ──────────────────────────────────────────────────────────
  F.add({
    id: "vhs",
    name: "VHS",
    group: "retro",
    motion: true,
    params: [
      { k: "wobble", label: "Tape wobble", min: 0, max: 100, v: 40 },
      { k: "bleed", label: "Colour bleed", min: 0, max: 100, v: 55 },
      { k: "noise", label: "Static", min: 0, max: 100, v: 35 },
      { k: "tracking", label: "Tracking bars", min: 0, max: 100, v: 45 },
      { k: "stamp", label: "Date stamp", type: "toggle", v: true },
    ],
    draw(c) {
      const { w, h, u, ctx, p, px, t, seed } = c;
      const image = ctx.createImageData(w, h);
      const d = image.data;
      const shift = Math.round((p.bleed / 100) * 14 * u);
      const rand = F.rng(seed * 31 + Math.floor(t * 24));
      const rollAt = ((t * 0.17 + F.hash(seed, 1, 0)) % 1.2) * h;
      const barH = 70 * u;
      for (let y = 0; y < h; y += 1) {
        const line = (F.noise(y / (9 * u), t * 8, seed) - 0.5) * (p.wobble / 100) * 18 * u + (F.noise(y / (120 * u), t * 1.5, seed + 3) - 0.5) * (p.wobble / 100) * 40 * u;
        const near = Math.abs(y - rollAt) / barH;
        const bar = near < 1 ? (1 - near) * (p.tracking / 100) : 0;
        const tear = bar * 120 * u * (rand() - 0.2);
        for (let x = 0; x < w; x += 1) {
          const sx = Math.min(w - 1, Math.max(0, Math.round(x + line + tear)));
          const q = (y * w + sx) * 4;
          const qr = (y * w + Math.min(w - 1, sx + shift)) * 4;
          const qb = (y * w + Math.max(0, sx - shift)) * 4;
          const j = (y * w + x) * 4;
          const n = (rand() - 0.5) * (p.noise / 100) * 90;
          const spark = bar > 0.2 && rand() < bar * 0.12 ? 150 : 0;
          d[j] = px[qr] * 0.98 + 6 + n + spark;
          d[j + 1] = px[q + 1] * 0.94 + 4 + n + spark;
          d[j + 2] = px[qb + 2] * 0.98 + 10 + n + spark;
          d[j + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
      if (p.stamp) {
        ctx.save();
        const size = Math.max(10, 34 * u);
        ctx.font = `700 ${size}px ui-monospace, Consolas, "Courier New", monospace`;
        ctx.fillStyle = "#f4f4f4";
        ctx.shadowColor = "rgba(0,0,0,.7)";
        ctx.shadowBlur = 4 * u;
        ctx.fillText("PLAY \u25BA", 40 * u, 40 * u + size);
        ctx.textAlign = "right";
        const secs = 754 + Math.floor(t);
        const clock = `${String(Math.floor(secs / 60) % 60).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;
        ctx.fillText(`AM 11:${clock}`, w - 40 * u, h - 40 * u);
        ctx.restore();
      }
    },
  });

  // ── Matrix rain ──────────────────────────────────────────────────
  const KATA = Array.from("ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉ0123456789ZXCV");
  F.add({
    id: "matrix",
    name: "Matrix rain",
    group: "retro",
    motion: true,
    params: [
      { k: "cell", label: "Letter size", min: 6, max: 40, v: 13, step: 0.5 },
      { k: "tint", label: "Colour", type: "color", v: "#29ff74" },
      { k: "trail", label: "Trail length", min: 5, max: 60, v: 26 },
      { k: "photo", label: "Photo strength", min: 0, max: 100, v: 75 },
    ],
    draw(c) {
      const { w, h, u, ctx, p, t, seed } = c;
      const cell = Math.max(4, p.cell * u);
      const cols = Math.max(4, Math.round(w / cell));
      const rows = Math.max(4, Math.round(h / (cell * 1.25)));
      const small = F.shrink(c.src, cols, rows);
      const lum = F.luminance(small.data, cols * rows);
      const tint = F.rgb(p.tint);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      const cw = w / cols;
      const ch = h / rows;
      ctx.font = `${Math.ceil(ch)}px ui-monospace, Consolas, "MS Gothic", monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const photo = p.photo / 100;
      for (let x = 0; x < cols; x += 1) {
        const speed = 8 + F.hash(x, 0, seed) * 14;
        const head = (F.hash(x, 1, seed) * rows * 2 + t * speed) % (rows + p.trail);
        for (let y = 0; y < rows; y += 1) {
          const behind = head - y;
          const rain = behind >= 0 && behind < p.trail ? 1 - behind / p.trail : 0;
          const v = lum[y * cols + x];
          const level = F.clamp(rain * (1 - photo * 0.7) + Math.pow(Math.min(1, v * 1.7), 1.15) * photo * (0.95 + rain * 0.6));
          if (level < 0.04) continue;
          const lead = behind >= 0 && behind < 1;
          ctx.fillStyle = lead ? "#eafff0" : `rgb(${tint[0] * level},${tint[1] * level},${tint[2] * level})`;
          const g = KATA[Math.floor(F.hash(x, y, seed + Math.floor(t * 5 + F.hash(x, y, 1) * 8)) * KATA.length)];
          ctx.fillText(g, (x + 0.5) * cw, (y + 0.5) * ch);
        }
      }
    },
  });

  // ── Blockify ─────────────────────────────────────────────────────
  F.add({
    id: "blockify",
    name: "Blockify",
    group: "retro",
    params: [
      { k: "size", label: "Biggest block", min: 20, max: 300, v: 130 },
      { k: "detail", label: "Detail", min: 0, max: 100, v: 62 },
      { k: "gap", label: "Gap", min: 0, max: 10, v: 0, step: 0.5 },
    ],
    draw(c) {
      const { w, h, u, ctx, p, px } = c;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      const lum = c.lum;
      const limit = (1 - p.detail / 100) ** 2 * 0.02 + 0.00015;
      const smallest = Math.max(2, 5 * u);
      const gap = p.gap * u;
      const stats = (x, y, bw, bh) => {
        const stepX = Math.max(1, Math.floor(bw / 8));
        const stepY = Math.max(1, Math.floor(bh / 8));
        let n = 0;
        let s = 0;
        let s2 = 0;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let yy = y; yy < y + bh; yy += stepY) {
          for (let xx = x; xx < x + bw; xx += stepX) {
            const i = yy * w + xx;
            const v = lum[i];
            s += v;
            s2 += v * v;
            r += px[i * 4];
            g += px[i * 4 + 1];
            b += px[i * 4 + 2];
            n += 1;
          }
        }
        return { variance: s2 / n - (s / n) ** 2, r: r / n, g: g / n, b: b / n };
      };
      const split = (x, y, bw, bh) => {
        const m = stats(x, y, bw, bh);
        if (m.variance > limit && Math.min(bw, bh) > smallest * 2) {
          const hw = Math.floor(bw / 2);
          const hh = Math.floor(bh / 2);
          split(x, y, hw, hh);
          split(x + hw, y, bw - hw, hh);
          split(x, y + hh, hw, bh - hh);
          split(x + hw, y + hh, bw - hw, bh - hh);
          return;
        }
        ctx.fillStyle = `rgb(${m.r | 0},${m.g | 0},${m.b | 0})`;
        ctx.fillRect(x + gap / 2, y + gap / 2, bw - gap, bh - gap);
      };
      const big = Math.max(8, Math.round(p.size * u));
      for (let y = 0; y < h; y += big) {
        for (let x = 0; x < w; x += big) split(x, y, Math.min(big, w - x), Math.min(big, h - y));
      }
    },
  });

  // ── Threshold ────────────────────────────────────────────────────
  F.add({
    id: "threshold",
    name: "Threshold",
    group: "retro",
    params: [
      { k: "cut", label: "Cut-off", min: 5, max: 95, v: 50, unit: "%" },
      { k: "levels", label: "Tones", min: 2, max: 6, v: 2 },
      { k: "soft", label: "Smooth shapes", min: 0, max: 20, v: 2, step: 0.5 },
      { k: "ink", label: "Dark", type: "color", v: "#0a0a0a" },
      { k: "paper", label: "Light", type: "color", v: "#f5f3ec" },
    ],
    draw(c) {
      const { w, h, u, ctx, p } = c;
      const lum = p.soft > 0 ? F.boxBlur(c.lum, w, h, p.soft * u) : c.lum;
      const image = ctx.createImageData(w, h);
      const d = image.data;
      const a = F.rgb(p.ink);
      const b = F.rgb(p.paper);
      const shift = 0.5 - p.cut / 100;
      const top = p.levels - 1;
      for (let i = 0, j = 0; i < w * h; i += 1, j += 4) {
        const q = Math.min(top, Math.floor(F.clamp(lum[i] + shift) * p.levels)) / top;
        d[j] = F.lerp(a[0], b[0], q);
        d[j + 1] = F.lerp(a[1], b[1], q);
        d[j + 2] = F.lerp(a[2], b[2], q);
        d[j + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
    },
  });
})(window.CL = window.CL || {});
