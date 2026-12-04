// Lines & shapes: contour, edges, wave lines, flow engraving, triangle
// portrait, voronoi, shape mosaic, radial lines, blueprint and constellation.
(function (CL) {
  "use strict";

  const F = CL.fx;

  // ── Contour ──────────────────────────────────────────────────────
  F.add({
    id: "contour",
    name: "Contour lines",
    group: "lines",
    motion: true,
    params: [
      { k: "levels", label: "Levels", min: 4, max: 40, v: 15 },
      { k: "smooth", label: "Smoothing", min: 1, max: 30, v: 6 },
      { k: "weight", label: "Line weight", min: 1, max: 6, v: 1.5, step: 0.25 },
      { k: "colour", label: "Lines", options: [["photo", "Photo colours"], ["white", "White"], ["amber", "Amber"]], v: "photo" },
      { k: "under", label: "Photo underneath", min: 0, max: 100, v: 18, unit: "%" },
    ],
    draw(c) {
      const { w, h, u, ctx, p, px, t } = c;
      const key = `blur-${p.smooth}`;
      const lum = c.cache[key] || (c.cache[key] = F.boxBlur(c.lum, w, h, p.smooth * u));
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      if (p.under > 0) {
        ctx.globalAlpha = p.under / 100;
        ctx.drawImage(c.src, 0, 0);
        ctx.globalAlpha = 1;
      }
      const image = ctx.getImageData(0, 0, w, h);
      const d = image.data;
      const levels = p.levels;
      const shift = t * 0.6;
      const reach = Math.max(1, Math.round(p.weight * u));
      const fixed = p.colour === "white" ? [255, 255, 255] : p.colour === "amber" ? [232, 162, 74] : null;
      for (let y = reach; y < h - reach; y += 1) {
        for (let x = reach; x < w - reach; x += 1) {
          const i = y * w + x;
          const here = Math.floor(lum[i] * levels + shift);
          if (here === Math.floor(lum[i + reach] * levels + shift) && here === Math.floor(lum[i + reach * w] * levels + shift)) continue;
          const j = i * 4;
          if (fixed) {
            d[j] = fixed[0];
            d[j + 1] = fixed[1];
            d[j + 2] = fixed[2];
          } else {
            const boost = 1.5;
            d[j] = Math.min(255, px[j] * boost + 40);
            d[j + 1] = Math.min(255, px[j + 1] * boost + 40);
            d[j + 2] = Math.min(255, px[j + 2] * boost + 40);
          }
        }
      }
      ctx.putImageData(image, 0, 0);
    },
  });

  // ── Edge detection ───────────────────────────────────────────────
  F.add({
    id: "edges",
    name: "Edge detection",
    group: "lines",
    params: [
      { k: "gain", label: "Strength", min: 10, max: 100, v: 55 },
      { k: "soft", label: "Ignore fine detail", min: 0, max: 12, v: 2, step: 0.5 },
      { k: "tint", label: "Line colour", type: "color", v: "#ffffff" },
      { k: "colour", label: "Use photo colours", type: "toggle", v: false },
      { k: "invert", label: "Dark lines on white", type: "toggle", v: false },
    ],
    draw(c) {
      const { w, h, u, ctx, p, px } = c;
      const base = p.soft > 0 ? F.boxBlur(c.lum, w, h, p.soft * u) : c.lum;
      const { mag } = F.sobel(base, w, h);
      const image = ctx.createImageData(w, h);
      const d = image.data;
      const tint = F.rgb(p.tint);
      const gain = (p.gain / 100) * 7;
      for (let i = 0, j = 0; i < w * h; i += 1, j += 4) {
        const v = F.clamp(mag[i] * gain);
        const r = p.colour ? px[j] : tint[0];
        const g = p.colour ? px[j + 1] : tint[1];
        const b = p.colour ? px[j + 2] : tint[2];
        if (p.invert) {
          d[j] = 255 - 255 * v;
          d[j + 1] = 255 - 255 * v;
          d[j + 2] = 255 - 255 * v;
        } else {
          d[j] = r * v;
          d[j + 1] = g * v;
          d[j + 2] = b * v;
        }
        d[j + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
    },
  });

  // ── Wave lines ───────────────────────────────────────────────────
  F.add({
    id: "wavelines",
    name: "Wave lines",
    group: "lines",
    motion: true,
    params: [
      { k: "gap", label: "Line gap", min: 4, max: 40, v: 11, step: 0.5 },
      { k: "height", label: "Wave height", min: 0, max: 100, v: 45 },
      { k: "thick", label: "Thicker in the light", min: 0, max: 100, v: 60 },
      { k: "tint", label: "Line colour", type: "color", v: "#ffffff" },
      { k: "colour", label: "Use photo colours", type: "toggle", v: false },
    ],
    draw(c) {
      const { w, h, u, ctx, p, t } = c;
      const gap = Math.max(3, p.gap * u);
      const rows = Math.max(3, Math.round(h / gap));
      const cols = Math.min(900, Math.round(w / (2 * u)));
      const small = F.shrink(c.src, cols, rows);
      const lum = F.luminance(small.data, cols * rows);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      ctx.lineCap = "round";
      const rise = (p.height / 100) * gap * 2.4;
      const base = Math.max(0.6, 0.8 * u);
      for (let y = 0; y < rows; y += 1) {
        const y0 = (y + 0.5) * (h / rows);
        for (let x = 0; x < cols - 1; x += 1) {
          const i = y * cols + x;
          const a = lum[i];
          const b = lum[i + 1];
          const wave = t ? Math.sin(x * 0.05 + y * 0.35 + t * 2.4) * rise * 0.18 : 0;
          const x0 = (x / (cols - 1)) * w;
          const x1 = ((x + 1) / (cols - 1)) * w;
          ctx.lineWidth = base + a * (p.thick / 100) * gap * 0.75;
          ctx.strokeStyle = p.colour ? `rgb(${small.data[i * 4]},${small.data[i * 4 + 1]},${small.data[i * 4 + 2]})` : p.tint;
          ctx.beginPath();
          ctx.moveTo(x0, y0 - a * rise + wave);
          ctx.lineTo(x1, y0 - b * rise + wave);
          ctx.stroke();
        }
      }
    },
  });

  // ── Flow engraving ───────────────────────────────────────────────
  F.add({
    id: "flow",
    name: "Flow engraving",
    group: "lines",
    motion: true,
    params: [
      { k: "gap", label: "Line spacing", min: 4, max: 30, v: 9, step: 0.5 },
      { k: "length", label: "Line length", min: 10, max: 200, v: 80 },
      { k: "weight", label: "Line weight", min: 1, max: 8, v: 2.5, step: 0.25 },
      { k: "paper", label: "Background", options: [["black", "Black"], ["white", "White"], ["photo", "Dim photo"]], v: "black" },
      { k: "colour", label: "Use photo colours", type: "toggle", v: true },
    ],
    draw(c) {
      const { w, h, u, ctx, p, px, t, seed } = c;
      const key = "flow-field";
      let blur = c.cache[key];
      if (!blur) blur = c.cache[key] = F.boxBlur(c.lum, w, h, 10 * u);
      const field = c.cache["flow-grad"] || (c.cache["flow-grad"] = F.sobel(blur, w, h));
      const paper = p.paper;
      ctx.fillStyle = paper === "white" ? "#f4f1ea" : "#000";
      ctx.fillRect(0, 0, w, h);
      if (paper === "photo") {
        ctx.globalAlpha = 0.25;
        ctx.drawImage(c.src, 0, 0);
        ctx.globalAlpha = 1;
      }
      const lum = c.lum;
      const gap = Math.max(3, p.gap * u);
      const step = 4 * u;
      const steps = Math.round(p.length / 4);
      const rand = F.rng(seed + 19);
      ctx.lineCap = "round";
      for (let gy = 0; gy < h; gy += gap) {
        for (let gx = 0; gx < w; gx += gap) {
          let x = gx + rand() * gap;
          let y = gy + rand() * gap;
          const q = (Math.min(h - 1, y | 0) * w + Math.min(w - 1, x | 0));
          const v = lum[q];
          const tone = paper === "white" ? 1 - v : v;
          if (tone < 0.06) continue;
          ctx.lineWidth = Math.max(0.5, tone * p.weight * u);
          ctx.strokeStyle = p.colour
            ? `rgb(${px[q * 4]},${px[q * 4 + 1]},${px[q * 4 + 2]})`
            : paper === "white" ? "#151515" : "#ffffff";
          ctx.beginPath();
          // Start part-way along so the lines creep when animated.
          const creep = t ? ((t * 12 + rand() * 10) % 10) * 0.2 : 0;
          x += creep;
          ctx.moveTo(x, y);
          for (let s = 0; s < steps; s += 1) {
            const i = (y | 0) * w + (x | 0);
            if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) break;
            const gxv = field.gx[i];
            const gyv = field.gy[i];
            const len = Math.hypot(gxv, gyv);
            let dx = 1;
            let dy = 0;
            if (len > 1e-5) {
              dx = -gyv / len;
              dy = gxv / len;
            } else {
              const a = F.noise(x / (70 * u), y / (70 * u), seed) * 6.28;
              dx = Math.cos(a);
              dy = Math.sin(a);
            }
            x += dx * step;
            y += dy * step;
            ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }
    },
  });

  // ── Triangle portrait (Delaunay) ─────────────────────────────────
  function delaunay(points) {
    const n = points.length;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [x, y] of points) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    const d = Math.max(maxX - minX, maxY - minY) * 20;
    const mx = (minX + maxX) / 2;
    const my = (minY + maxY) / 2;
    const pts = points.concat([[mx - d, my - d], [mx, my + d], [mx + d, my - d]]);
    const circle = (a, b, c) => {
      const [ax, ay] = pts[a];
      const [bx, by] = pts[b];
      const [cx, cy] = pts[c];
      const D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by)) || 1e-9;
      const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / D;
      const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / D;
      return { a, b, c, x: ux, y: uy, r: (ux - ax) ** 2 + (uy - ay) ** 2 };
    };
    let triangles = [circle(n, n + 1, n + 2)];
    const order = points.map((_, i) => i).sort((p, q) => points[p][0] - points[q][0]);
    const done = [];
    for (const i of order) {
      const [x, y] = pts[i];
      const open = [];
      const edges = [];
      for (const t of triangles) {
        const dx = x - t.x;
        // Sweep: triangles fully left of the sweep line can never change again.
        if (dx > 0 && dx * dx > t.r) {
          done.push(t);
          continue;
        }
        if (dx * dx + (y - t.y) ** 2 < t.r) edges.push([t.a, t.b], [t.b, t.c], [t.c, t.a]);
        else open.push(t);
      }
      const seen = new Map();
      for (const [a, b] of edges) {
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        seen.set(key, seen.has(key) ? null : [a, b]);
      }
      triangles = open;
      for (const edge of seen.values()) if (edge) triangles.push(circle(edge[0], edge[1], i));
    }
    return done.concat(triangles).filter((t) => t.a < n && t.b < n && t.c < n);
  }

  F.add({
    id: "delaunay",
    name: "Triangle portrait",
    group: "lines",
    params: [
      { k: "points", label: "Points", min: 200, max: 6000, v: 2200, step: 100 },
      { k: "focus", label: "Follow the edges", min: 0, max: 100, v: 75, unit: "%" },
      { k: "mode", label: "Draw", options: [["fill", "Filled"], ["wire", "Lines only"], ["both", "Both"]], v: "fill" },
      { k: "tint", label: "Line colour", type: "color", v: "#ffffff" },
    ],
    draw(c) {
      const { w, h, ctx, p, px, u, seed } = c;
      const key = `tri-${p.points}-${p.focus}-${seed}`;
      let mesh = c.cache[key];
      if (!mesh) {
        const rand = F.rng(seed + 3);
        const mag = c.edges.mag;
        const pts = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]];
        for (let i = 1; i < 12; i += 1) pts.push([(w * i) / 12, 0], [(w * i) / 12, h - 1], [0, (h * i) / 12], [w - 1, (h * i) / 12]);
        let tries = 0;
        const focus = p.focus / 100;
        while (pts.length < p.points && tries < p.points * 60) {
          tries += 1;
          const x = rand() * (w - 1);
          const y = rand() * (h - 1);
          const e = mag[(y | 0) * w + (x | 0)] * 4;
          if (rand() < 1 - focus + focus * Math.min(1, e)) pts.push([x, y]);
        }
        mesh = c.cache[key] = { pts, tris: delaunay(pts) };
      }
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      const { pts, tris } = mesh;
      ctx.lineWidth = Math.max(0.5, 0.8 * u);
      for (const t of tris) {
        const a = pts[t.a];
        const b = pts[t.b];
        const d = pts[t.c];
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.lineTo(d[0], d[1]);
        ctx.closePath();
        if (p.mode !== "wire") {
          const cx = Math.min(w - 1, ((a[0] + b[0] + d[0]) / 3) | 0);
          const cy = Math.min(h - 1, ((a[1] + b[1] + d[1]) / 3) | 0);
          const q = (cy * w + cx) * 4;
          const colour = `rgb(${px[q]},${px[q + 1]},${px[q + 2]})`;
          ctx.fillStyle = colour;
          ctx.fill();
          if (p.mode === "fill") {
            ctx.strokeStyle = colour;
            ctx.stroke();
          }
        }
        if (p.mode !== "fill") {
          ctx.strokeStyle = p.tint;
          ctx.stroke();
        }
      }
    },
  });

  // ── Voronoi ──────────────────────────────────────────────────────
  F.add({
    id: "voronoi",
    name: "Voronoi cells",
    group: "lines",
    params: [
      { k: "cell", label: "Cell size", min: 6, max: 120, v: 26 },
      { k: "jitter", label: "Irregular", min: 0, max: 100, v: 85, unit: "%" },
      { k: "border", label: "Borders", min: 0, max: 100, v: 18 },
    ],
    draw(c) {
      const { w, h, u, ctx, p, px, seed } = c;
      const size = Math.max(3, p.cell * u);
      const cols = Math.ceil(w / size) + 2;
      const rows = Math.ceil(h / size) + 2;
      const sx = new Float32Array(cols * rows);
      const sy = new Float32Array(cols * rows);
      const jitter = p.jitter / 100;
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          const i = y * cols + x;
          sx[i] = (x - 1 + 0.5 + (F.hash(x, y, seed) - 0.5) * jitter) * size;
          sy[i] = (y - 1 + 0.5 + (F.hash(x, y, seed + 1) - 0.5) * jitter) * size;
        }
      }
      const image = ctx.createImageData(w, h);
      const d = image.data;
      const line = (p.border / 100) * size * 0.2;
      for (let y = 0; y < h; y += 1) {
        const gy = Math.floor(y / size) + 1;
        for (let x = 0; x < w; x += 1) {
          const gx = Math.floor(x / size) + 1;
          let best = 1e12;
          let next = 1e12;
          let id = 0;
          for (let oy = -1; oy <= 1; oy += 1) {
            for (let ox = -1; ox <= 1; ox += 1) {
              const i = (gy + oy) * cols + gx + ox;
              const dist = (x - sx[i]) ** 2 + (y - sy[i]) ** 2;
              if (dist < best) {
                next = best;
                best = dist;
                id = i;
              } else if (dist < next) next = dist;
            }
          }
          const cx = Math.min(w - 1, Math.max(0, sx[id] | 0));
          const cy = Math.min(h - 1, Math.max(0, sy[id] | 0));
          const q = (cy * w + cx) * 4;
          const j = (y * w + x) * 4;
          const edge = line > 0 ? F.smooth(0, line, Math.sqrt(next) - Math.sqrt(best)) : 1;
          d[j] = px[q] * edge;
          d[j + 1] = px[q + 1] * edge;
          d[j + 2] = px[q + 2] * edge;
          d[j + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
    },
  });

  // ── Shape mosaic ─────────────────────────────────────────────────
  function shape(ctx, kind, x, y, s, turn) {
    const r = s / 2;
    ctx.save();
    ctx.translate(x + r, y + r);
    ctx.rotate(turn * Math.PI / 2);
    ctx.beginPath();
    switch (kind) {
      case "box": ctx.rect(-r, -r, s, s); break;
      case "ball": ctx.arc(0, 0, r, 0, 6.2832); break;
      case "tri": ctx.moveTo(-r, -r); ctx.lineTo(r, -r); ctx.lineTo(-r, r); ctx.closePath(); break;
      case "ring": ctx.arc(0, 0, r, 0, 6.2832); ctx.arc(0, 0, r * 0.55, 0, 6.2832, true); break;
      case "x":
        for (const a of [0.785, 2.356]) {
          ctx.save();
          ctx.rotate(a);
          ctx.rect(-r * 1.25, -r * 0.24, r * 2.5, r * 0.48);
          ctx.restore();
        }
        break;
      case "plus": ctx.rect(-r, -r * 0.28, s, r * 0.56); ctx.rect(-r * 0.28, -r, r * 0.56, s); break;
      case "arc": ctx.moveTo(-r, -r); ctx.lineTo(r, -r); ctx.arc(-r, -r, s, 0, 1.5708); ctx.closePath(); break;
      case "moon": ctx.arc(0, 0, r, 1.5708, 4.7124); ctx.arc(-r * 0.75, 0, r * 1.25, -0.927, 0.927, false); ctx.closePath(); break;
      case "wedge": ctx.moveTo(-r, r); ctx.lineTo(0, -r); ctx.lineTo(r, r); ctx.closePath(); break;
      case "chevron": ctx.moveTo(-r, -r * 0.2); ctx.lineTo(0, -r); ctx.lineTo(r, -r * 0.2); ctx.lineTo(r, r * 0.6); ctx.lineTo(0, -r * 0.2); ctx.lineTo(-r, r * 0.6); ctx.closePath(); break;
      case "steps": for (let i = 0; i < 4; i += 1) ctx.rect(-r + (s * i) / 4, -r + (s * i) / 4, s - (s * i) / 4, s / 4); break;
      case "star":
        for (let i = 0; i < 10; i += 1) {
          const a = (i * Math.PI) / 5 - 1.5708;
          const q = i % 2 ? r * 0.42 : r;
          ctx[i ? "lineTo" : "moveTo"](Math.cos(a) * q, Math.sin(a) * q);
        }
        ctx.closePath();
        break;
      default: ctx.arc(0, 0, r * 0.3, 0, 6.2832);
    }
    ctx.fill("evenodd");
    ctx.restore();
  }

  const SHAPES = {
    all: ["box", "ball", "tri", "ring", "x", "plus", "arc", "moon", "wedge", "chevron", "steps", "star", "dot"],
    round: ["ball", "ring", "arc", "moon", "dot"],
    sharp: ["box", "tri", "x", "plus", "wedge", "chevron", "steps", "star"],
    box: ["box"],
  };

  F.add({
    id: "mosaic",
    name: "Shape mosaic",
    group: "lines",
    motion: true,
    params: [
      { k: "cell", label: "Grid size", min: 10, max: 120, v: 26 },
      { k: "shapes", label: "Shapes", options: [["box", "Boxes"], ["all", "All shapes"], ["round", "Round"], ["sharp", "Sharp"]], v: "box" },
      { k: "merge", label: "Big blocks", min: 0, max: 100, v: 35 },
      { k: "gap", label: "Gap", min: 0, max: 30, v: 0 },
      { k: "overlay", label: "Overlay", options: [["none", "None"], ["grid", "Grid"], ["cross", "Crosses"], ["data", "Data fields"]], v: "none" },
      { k: "transparent", label: "Leave dark cells empty", type: "toggle", v: false },
    ],
    draw(c) {
      const { w, h, u, ctx, p, t, seed } = c;
      const cell = Math.max(5, p.cell * u);
      const cols = Math.max(2, Math.round(w / cell));
      const rows = Math.max(2, Math.round(h / cell));
      const cw = w / cols;
      const ch = h / rows;
      const small = F.shrink(c.src, cols, rows);
      const set = SHAPES[p.shapes];
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      const step = Math.floor(t * 3);
      const taken = new Uint8Array(cols * rows);
      const gap = (p.gap / 100) * Math.min(cw, ch);
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          const i = y * cols + x;
          if (taken[i]) continue;
          let span = 1;
          if (F.hash(x, y, seed + 2 + step) < p.merge / 170) span = 2 + Math.floor(F.hash(x, y, seed + 3) * 3);
          while (span > 1 && (x + span > cols || y + span > rows)) span -= 1;
          for (let yy = 0; yy < span; yy += 1) for (let xx = 0; xx < span; xx += 1) taken[(y + yy) * cols + x + xx] = 1;
          const q = i * 4 + Math.floor(span / 2) * (cols + 1) * 4;
          const r = small.data[q];
          const g = small.data[q + 1];
          const b = small.data[q + 2];
          const l = (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255;
          if (p.transparent && l < 0.07) continue;
          const pick = F.hash(x, y, seed + step * 5);
          const kind = set[Math.floor(pick * set.length)];
          const size = Math.min(cw, ch) * span - gap;
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          shape(ctx, kind, x * cw + gap / 2, y * ch + gap / 2, size, Math.floor(F.hash(x, y, seed + 9) * 4));
        }
      }
      if (p.overlay !== "none") {
        ctx.save();
        ctx.strokeStyle = "rgba(255,255,255,.55)";
        ctx.fillStyle = "rgba(255,255,255,.8)";
        ctx.lineWidth = Math.max(0.5, 0.8 * u);
        if (p.overlay === "grid") {
          ctx.beginPath();
          for (let x = 0; x <= cols; x += 1) { ctx.moveTo(x * cw, 0); ctx.lineTo(x * cw, h); }
          for (let y = 0; y <= rows; y += 1) { ctx.moveTo(0, y * ch); ctx.lineTo(w, y * ch); }
          ctx.stroke();
        } else if (p.overlay === "cross") {
          const s = 5 * u;
          ctx.beginPath();
          for (let y = 2; y < rows; y += 3) {
            for (let x = 2; x < cols; x += 3) {
              ctx.moveTo(x * cw - s, y * ch); ctx.lineTo(x * cw + s, y * ch);
              ctx.moveTo(x * cw, y * ch - s); ctx.lineTo(x * cw, y * ch + s);
            }
          }
          ctx.stroke();
        } else {
          ctx.font = `${Math.max(7, 11 * u)}px ui-monospace, Consolas, monospace`;
          for (let i = 0; i < 26; i += 1) {
            const x = Math.floor(F.hash(i, 1, seed) * cols) * cw + 3 * u;
            const y = Math.floor(F.hash(i, 2, seed) * rows) * ch + 13 * u;
            ctx.fillText(`${(F.hash(i, 3, seed) * 99).toFixed(2)}:${Math.floor(F.hash(i, 4, seed) * 999)}`, x, y);
          }
        }
        ctx.restore();
      }
    },
  });

  // ── Radial lines ─────────────────────────────────────────────────
  F.add({
    id: "radial",
    name: "Radial lines",
    group: "lines",
    motion: true,
    params: [
      { k: "spokes", label: "Lines", min: 60, max: 900, v: 360, step: 10 },
      { k: "rings", label: "Steps along each line", min: 20, max: 300, v: 140, step: 10 },
      { k: "weight", label: "Thickness", min: 1, max: 12, v: 4, step: 0.5 },
      { k: "tint", label: "Line colour", type: "color", v: "#ffffff" },
      { k: "colour", label: "Use photo colours", type: "toggle", v: true },
    ],
    draw(c) {
      const { w, h, u, ctx, p, px, t } = c;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2;
      const reach = Math.hypot(w, h) / 2;
      const lum = c.lum;
      ctx.lineCap = "round";
      const turn = t * 0.12;
      for (let a = 0; a < p.spokes; a += 1) {
        const angle = (a / p.spokes) * 6.28318 + turn;
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        for (let r = 0; r < p.rings; r += 1) {
          const d0 = (r / p.rings) * reach;
          const d1 = ((r + 1) / p.rings) * reach;
          const x = cx + dx * d0;
          const y = cy + dy * d0;
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const q = (y | 0) * w + (x | 0);
          const v = lum[q];
          if (v < 0.05) continue;
          ctx.strokeStyle = p.colour ? `rgb(${px[q * 4]},${px[q * 4 + 1]},${px[q * 4 + 2]})` : p.tint;
          ctx.lineWidth = Math.max(0.4, v * p.weight * u);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(cx + dx * d1, cy + dy * d1);
          ctx.stroke();
        }
      }
    },
  });

  // ── Blueprint ────────────────────────────────────────────────────
  F.add({
    id: "blueprint",
    name: "Blueprint",
    group: "lines",
    params: [
      { k: "gain", label: "Line strength", min: 10, max: 100, v: 55 },
      { k: "soft", label: "Ignore fine detail", min: 0, max: 12, v: 2.5, step: 0.5 },
      { k: "paper", label: "Paper", type: "color", v: "#0b2a6b" },
      { k: "grid", label: "Grid", type: "toggle", v: true },
      { k: "marks", label: "Measurements", type: "toggle", v: true },
    ],
    draw(c) {
      const { w, h, u, ctx, p } = c;
      const base = p.soft > 0 ? F.boxBlur(c.lum, w, h, p.soft * u) : c.lum;
      const { mag } = F.sobel(base, w, h);
      const paper = F.rgb(p.paper);
      const image = ctx.createImageData(w, h);
      const d = image.data;
      const gain = (p.gain / 100) * 7;
      for (let i = 0, j = 0; i < w * h; i += 1, j += 4) {
        const v = F.clamp(mag[i] * gain);
        d[j] = F.lerp(paper[0], 235, v);
        d[j + 1] = F.lerp(paper[1], 243, v);
        d[j + 2] = F.lerp(paper[2], 255, v);
        d[j + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
      ctx.save();
      ctx.strokeStyle = "rgba(235,243,255,.2)";
      ctx.lineWidth = Math.max(0.5, 0.8 * u);
      if (p.grid) {
        const g = 50 * u;
        ctx.beginPath();
        for (let x = 0; x < w; x += g) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
        for (let y = 0; y < h; y += g) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
        ctx.stroke();
      }
      if (p.marks) {
        ctx.strokeStyle = "rgba(235,243,255,.85)";
        ctx.fillStyle = "rgba(235,243,255,.9)";
        ctx.font = `${Math.max(8, 14 * u)}px ui-monospace, Consolas, monospace`;
        const m = 26 * u;
        ctx.strokeRect(m, m, w - m * 2, h - m * 2);
        ctx.beginPath();
        ctx.moveTo(w / 2, m); ctx.lineTo(w / 2, m + 18 * u);
        ctx.moveTo(m, h / 2); ctx.lineTo(m + 18 * u, h / 2);
        ctx.stroke();
        ctx.fillText(`${w} × ${h}`, m + 8 * u, h - m - 8 * u);
        ctx.textAlign = "right";
        ctx.fillText("SHEET 01 / REV A", w - m - 8 * u, h - m - 8 * u);
      }
      ctx.restore();
    },
  });

  // ── Constellation ────────────────────────────────────────────────
  F.add({
    id: "constellation",
    name: "Constellation",
    group: "lines",
    motion: true,
    params: [
      { k: "stars", label: "Points", min: 40, max: 1500, v: 420, step: 10 },
      { k: "reach", label: "Line reach", min: 10, max: 200, v: 70 },
      { k: "ghost", label: "Ghost photo", min: 0, max: 100, v: 22, unit: "%" },
      { k: "tint", label: "Colour", type: "color", v: "#ffffff" },
    ],
    draw(c) {
      const { w, h, u, ctx, p, t, seed } = c;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      if (p.ghost > 0) {
        ctx.globalAlpha = p.ghost / 100;
        ctx.drawImage(c.src, 0, 0);
        ctx.globalAlpha = 1;
      }
      const key = `stars-${p.stars}-${seed}`;
      let stars = c.cache[key];
      if (!stars) {
        const rand = F.rng(seed + 8);
        const { mag } = c.edges;
        stars = [];
        let tries = 0;
        while (stars.length < p.stars && tries < p.stars * 300) {
          tries += 1;
          const x = rand() * (w - 2) + 1;
          const y = rand() * (h - 2) + 1;
          const i = (y | 0) * w + (x | 0);
          if (rand() < mag[i] * 3 + c.lum[i] * 0.03) stars.push({ x, y, s: rand(), i: stars.length });
        }
        c.cache[key] = stars;
      }
      const moved = stars.map((s) => ({
        x: s.x + (t ? Math.sin(t * 1.3 + s.i) * 5 * u : 0),
        y: s.y + (t ? Math.cos(t * 1.1 + s.i * 1.7) * 5 * u : 0),
        s: s.s,
      }));
      const reach = (p.reach * u) ** 2;
      ctx.strokeStyle = p.tint;
      ctx.fillStyle = p.tint;
      ctx.lineWidth = Math.max(0.4, 0.7 * u);
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      const size = Math.sqrt(reach);
      const buckets = new Map();
      moved.forEach((s, i) => {
        const key2 = `${Math.floor(s.x / size)}_${Math.floor(s.y / size)}`;
        if (!buckets.has(key2)) buckets.set(key2, []);
        buckets.get(key2).push(i);
      });
      moved.forEach((s, i) => {
        const bx = Math.floor(s.x / size);
        const by = Math.floor(s.y / size);
        for (let oy = -1; oy <= 1; oy += 1) {
          for (let ox = -1; ox <= 1; ox += 1) {
            for (const k of buckets.get(`${bx + ox}_${by + oy}`) || []) {
              if (k <= i) continue;
              const o = moved[k];
              if ((o.x - s.x) ** 2 + (o.y - s.y) ** 2 < reach) {
                ctx.moveTo(s.x, s.y);
                ctx.lineTo(o.x, o.y);
              }
            }
          }
        }
      });
      ctx.stroke();
      ctx.globalAlpha = 1;
      for (const s of moved) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, (0.8 + s.s * 2.2) * u, 0, 6.2832);
        ctx.fill();
      }
    },
  });
})(window.CL = window.CL || {});
