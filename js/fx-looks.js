// Signature looks: datamosh, blob tracking, flash light, receipt, CRT,
// 1-bit dither and pink phosphor.
(function (CL) {
  "use strict";

  const F = CL.fx;

  // ── Datamosh ─────────────────────────────────────────────────────
  F.add({
    id: "datamosh",
    name: "Datamosh",
    group: "looks",
    motion: true,
    params: [
      { k: "amount", label: "Amount", min: 0, max: 100, v: 55 },
      { k: "block", label: "Block size", min: 8, max: 90, v: 32 },
      { k: "smear", label: "Smear length", min: 0, max: 100, v: 60 },
      { k: "drift", label: "Block drift", min: 0, max: 100, v: 45 },
      { k: "bands", label: "Streak rows", min: 0, max: 100, v: 50 },
    ],
    draw(c) {
      const { w, h, u, p, seed } = c;
      const image = c.ctx.createImageData(w, h);
      const src = new Uint32Array(c.px.buffer, c.px.byteOffset, w * h);
      const dst = new Uint32Array(image.data.buffer);
      dst.set(src);
      const step = Math.floor(c.t * 10);
      const flow = c.t * 0.35;
      const amount = p.amount / 100;
      const block = Math.max(4, Math.round(p.block * u));
      const reach = (p.drift / 100) * block * 5;

      // Blocks that kept moving when their picture should have changed.
      const cols = Math.ceil(w / block);
      const rows = Math.ceil(h / block);
      for (let by = 0; by < rows; by += 1) {
        for (let bx = 0; bx < cols; bx += 1) {
          const region = F.fbm(bx * 0.14 + seed * 3.1, by * 0.14 + flow, 3, seed);
          if (region < 0.68 - amount * 0.42) continue;
          const hit = F.hash(bx, by, seed + step);
          if (hit > 0.35 + amount * 0.6) continue;
          const dx = Math.round((F.noise(bx * 0.3, by * 0.3 + flow, seed + 5) - 0.5) * 2 * reach);
          const dy = Math.round((F.noise(bx * 0.3 + 9, by * 0.3 + flow, seed + 6) - 0.5) * 2 * reach * 0.6);
          const flat = F.hash(bx, by, seed + 77) > 0.86;
          const x0 = bx * block;
          const y0 = by * block;
          const x1 = Math.min(w, x0 + block);
          const y1 = Math.min(h, y0 + block);
          const fill = src[Math.min(h - 1, Math.max(0, y0 + dy)) * w + Math.min(w - 1, Math.max(0, x0 + dx))];
          for (let y = y0; y < y1; y += 1) {
            const sy = Math.min(h - 1, Math.max(0, y + dy));
            for (let x = x0; x < x1; x += 1) {
              const sx = Math.min(w - 1, Math.max(0, x + dx));
              dst[y * w + x] = flat ? fill : src[sy * w + sx];
            }
          }
        }
      }

      // Streak zones: stretches of rows where one pixel gets dragged sideways,
      // each row a little different, like a frame the codec lost.
      const zones = Math.round((p.bands / 100) * 9 * (0.4 + amount));
      const rowH = Math.max(1, Math.round(2.2 * u));
      for (let z = 0; z < zones; z += 1) {
        const top = Math.floor((F.hash(z, 1, seed) + flow * 0.05 * (z % 3)) % 1 * h);
        const height = (30 + F.hash(z, 2, seed) * 170) * u;
        const anchor = F.hash(z, 3, seed) * w;
        const reachX = (p.smear / 100) * w * (0.25 + F.hash(z, 4, seed) * 0.6);
        const dir = F.hash(z, 5, seed) > 0.5 ? 1 : -1;
        for (let y0 = top; y0 < Math.min(h, top + height); y0 += rowH) {
          const wobble = F.noise(y0 / (24 * u), z * 7.3 + flow * 3, seed + 2);
          if (F.hash(y0, z, seed + step) > 0.86) continue;
          const from = Math.min(w - 1, Math.max(0, Math.round(anchor + (wobble - 0.5) * 150 * u)));
          const run = reachX * (0.35 + F.hash(y0, z + 9, seed) * 0.65);
          const stop = Math.min(w - 1, Math.max(0, Math.round(from + run * dir)));
          for (let y = y0; y < Math.min(h, y0 + rowH); y += 1) {
            const colour = dst[y * w + from];
            for (let x = Math.min(from, stop); x <= Math.max(from, stop); x += 1) dst[y * w + x] = colour;
          }
        }
      }
      c.ctx.putImageData(image, 0, 0);
    },
  });

  // ── Blob tracking ────────────────────────────────────────────────
  function findBlobs(c, sensitivity, minSize) {
    const key = `blobs-${sensitivity}-${minSize}`;
    if (c.cache[key]) return c.cache[key];
    const scale = Math.min(1, 300 / Math.max(c.w, c.h));
    const sw = Math.max(8, Math.round(c.w * scale));
    const sh = Math.max(8, Math.round(c.h * scale));
    const small = F.shrink(c.src, sw, sh);
    const lum = F.luminance(small.data, sw * sh);
    const near = F.boxBlur(lum, sw, sh, 3);
    const far = F.boxBlur(lum, sw, sh, Math.round(Math.max(sw, sh) / 10));
    const edge = F.sobel(near, sw, sh).mag;
    const score = new Float32Array(sw * sh);
    for (let i = 0; i < score.length; i += 1) score[i] = Math.abs(near[i] - far[i]) * 1.6 + edge[i] * 0.55;
    const soft = F.boxBlur(score, sw, sh, 2);
    let mean = 0;
    for (let i = 0; i < soft.length; i += 1) mean += soft[i];
    mean /= soft.length;
    const cut = mean * (2.4 - (sensitivity / 100) * 1.8);
    const seen = new Uint8Array(sw * sh);
    const stack = new Int32Array(sw * sh);
    const blobs = [];
    for (let i = 0; i < soft.length; i += 1) {
      if (seen[i] || soft[i] < cut) continue;
      let top = 0;
      stack[top++] = i;
      seen[i] = 1;
      let area = 0;
      let x0 = sw;
      let y0 = sh;
      let x1 = 0;
      let y1 = 0;
      let peak = 0;
      while (top) {
        const q = stack[--top];
        const x = q % sw;
        const y = (q / sw) | 0;
        area += 1;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (soft[q] > peak) peak = soft[q];
        if (x > 0 && !seen[q - 1] && soft[q - 1] >= cut) { seen[q - 1] = 1; stack[top++] = q - 1; }
        if (x < sw - 1 && !seen[q + 1] && soft[q + 1] >= cut) { seen[q + 1] = 1; stack[top++] = q + 1; }
        if (y > 0 && !seen[q - sw] && soft[q - sw] >= cut) { seen[q - sw] = 1; stack[top++] = q - sw; }
        if (y < sh - 1 && !seen[q + sw] && soft[q + sw] >= cut) { seen[q + sw] = 1; stack[top++] = q + sw; }
      }
      if (area >= minSize) blobs.push({ x: x0 / sw, y: y0 / sh, w: (x1 - x0 + 1) / sw, h: (y1 - y0 + 1) / sh, area, peak });
    }
    // One huge blob tells nothing: split it into the parts of the grid it covers.
    const out = [];
    for (const b of blobs) {
      if (b.w * b.h < 0.12) {
        out.push(b);
        continue;
      }
      const n = 3;
      for (let gy = 0; gy < n; gy += 1) {
        for (let gx = 0; gx < n; gx += 1) {
          const k = 0.45 + F.hash(gx, gy, b.area) * 0.5;
          out.push({ x: b.x + (b.w * (gx + (1 - k) / 2)) / n, y: b.y + (b.h * (gy + (1 - k) / 2)) / n, w: (b.w / n) * k, h: (b.h / n) * k, area: b.area / 9, peak: b.peak * k });
        }
      }
    }
    out.sort((a, b) => b.peak * Math.sqrt(b.area) - a.peak * Math.sqrt(a.area));
    c.cache[key] = out;
    return out;
  }

  F.add({
    id: "blobs",
    name: "Blob tracking",
    group: "looks",
    motion: true,
    params: [
      { k: "sense", label: "Sensitivity", min: 0, max: 100, v: 55 },
      { k: "count", label: "Boxes", min: 3, max: 60, v: 22 },
      { k: "min", label: "Smallest box", min: 2, max: 200, v: 18 },
      { k: "photo", label: "Photo", options: [["true", "Colour"], ["mono", "Black & white"], ["dark", "Dark"], ["xray", "X-ray"]], v: "true" },
      { k: "tint", label: "Line colour", type: "color", v: "#ffffff" },
      { k: "inside", label: "Inside boxes", options: [["none", "Clear"], ["invert", "Invert"], ["bright", "Bright"]], v: "none" },
      { k: "links", label: "Connect boxes", type: "toggle", v: true },
      { k: "labels", label: "Labels", type: "toggle", v: true },
    ],
    draw(c) {
      const { w, h, u, ctx, p, t, seed } = c;
      ctx.drawImage(c.src, 0, 0);
      if (p.photo !== "true") {
        const image = ctx.getImageData(0, 0, w, h);
        const d = image.data;
        for (let i = 0; i < d.length; i += 4) {
          const l = d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722;
          let v = l;
          if (p.photo === "dark") v = l * 0.42;
          else if (p.photo === "xray") v = 255 - l;
          d[i] = d[i + 1] = d[i + 2] = v;
          if (p.photo === "xray") d[i + 2] = Math.min(255, v * 1.08);
        }
        ctx.putImageData(image, 0, 0);
      }
      const blobs = findBlobs(c, p.sense, p.min).slice(0, p.count);
      const line = Math.max(1, 1.5 * u);
      const font = Math.max(8, 13 * u);
      const boxes = blobs.map((b, i) => {
        const jx = t ? (F.noise(i * 3.1, t * 1.4, seed) - 0.5) * 14 * u : 0;
        const jy = t ? (F.noise(i * 3.1 + 9, t * 1.4, seed) - 0.5) * 14 * u : 0;
        return { x: b.x * w + jx, y: b.y * h + jy, w: Math.max(10 * u, b.w * w), h: Math.max(10 * u, b.h * h), i };
      });
      if (p.inside !== "none") {
        for (const b of boxes) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(b.x, b.y, b.w, b.h);
          ctx.clip();
          ctx.globalCompositeOperation = p.inside === "invert" ? "difference" : "color-dodge";
          ctx.fillStyle = p.inside === "invert" ? "#ffffff" : "#666666";
          ctx.fillRect(b.x, b.y, b.w, b.h);
          ctx.restore();
        }
      }
      ctx.save();
      ctx.strokeStyle = p.tint;
      ctx.fillStyle = p.tint;
      ctx.lineWidth = line;
      if (p.links) {
        ctx.globalAlpha = 0.75;
        ctx.beginPath();
        const centre = (b) => [b.x + b.w / 2, b.y + b.h / 2];
        const placed = boxes.slice(0, 1);
        const rest = boxes.slice(1);
        while (rest.length) {
          let best = 0;
          let bestFrom = placed[0];
          let bestD = Infinity;
          rest.forEach((b, i) => {
            const [bx, by] = centre(b);
            for (const q of placed) {
              const [qx, qy] = centre(q);
              const dist = (bx - qx) ** 2 + (by - qy) ** 2;
              if (dist < bestD) {
                bestD = dist;
                best = i;
                bestFrom = q;
              }
            }
          });
          const [next] = rest.splice(best, 1);
          const [ax, ay] = centre(bestFrom);
          const [bx, by] = centre(next);
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          placed.push(next);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.font = `${font}px ui-monospace, Consolas, Menlo, monospace`;
      ctx.textBaseline = "bottom";
      for (const b of boxes) {
        ctx.strokeRect(b.x, b.y, b.w, b.h);
        const tick = Math.min(b.w, b.h, 12 * u) * 0.5;
        for (const [x, y, sx, sy] of [[b.x, b.y, 1, 1], [b.x + b.w, b.y, -1, 1], [b.x, b.y + b.h, 1, -1], [b.x + b.w, b.y + b.h, -1, -1]]) {
          ctx.fillRect(x - (sx < 0 ? line * 2 : 0), y - (sy < 0 ? line * 2 : 0), tick * sx + (sx < 0 ? line * 2 : 0), line * 2);
        }
        if (p.labels) {
          const value = (0.1 + F.hash(b.i, 3, seed) * 0.9).toFixed(3);
          ctx.fillText(`${value} id_${String(b.i).padStart(2, "0")}`, b.x, b.y - 2 * u);
        }
      }
      ctx.restore();
    },
  });

  // ── Flash light ──────────────────────────────────────────────────
  F.add({
    id: "flash",
    name: "Flash light",
    group: "looks",
    needs: "person",
    motion: true,
    params: [
      { k: "glow", label: "Glow size", min: 0, max: 100, v: 55 },
      { k: "power", label: "Glow strength", min: 0, max: 100, v: 75 },
      { k: "detail", label: "Detail left on the person", min: 0, max: 100, v: 6 },
      { k: "dark", label: "Darken background", min: 0, max: 100, v: 55 },
      { k: "cool", label: "Cool background", min: 0, max: 100, v: 25 },
    ],
    draw(c) {
      const { w, h, u, ctx, p, t } = c;
      const lift = 1 - p.dark / 100;
      ctx.drawImage(c.src, 0, 0);
      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      const g = Math.round(lift * 255);
      ctx.fillStyle = `rgb(${g},${g},${Math.min(255, Math.round(g * (1 + p.cool / 200)))})`;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      if (p.cool > 0) {
        ctx.save();
        ctx.globalCompositeOperation = "soft-light";
        ctx.globalAlpha = p.cool / 160;
        ctx.fillStyle = "#123a7a";
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
      if (!c.mask) return;
      const key = `${w}x${h}-${c.mask.stamp || 0}`;
      if (c.cache.flashKey !== key) {
        c.cache.flashKey = key;
        c.cache.flash = F.maskCanvas(c.mask, w, h);
      }
      const white = c.cache.flash;
      const flicker = t ? 0.9 + F.noise(t * 7, 1, c.seed) * 0.2 : 1;
      const size = (p.glow / 100) * 90 * u + 2 * u;
      const power = (p.power / 100) * flicker;
      const wide = F.softBlur(white, size * 2.4);
      const near = F.softBlur(white, size * 0.8);
      const tight = F.softBlur(white, size * 0.22);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = F.clamp(power * 0.55);
      ctx.drawImage(wide, 0, 0);
      ctx.globalAlpha = F.clamp(power * 0.8);
      ctx.drawImage(near, 0, 0);
      ctx.globalAlpha = F.clamp(power);
      ctx.drawImage(tight, 0, 0);
      ctx.restore();
      // The person: blown out to white, with a trace of detail if asked.
      const body = F.copy(white);
      const bctx = body.getContext("2d");
      if (p.detail > 0) {
        const person = F.copy(c.src);
        const pc = person.getContext("2d");
        pc.globalCompositeOperation = "destination-in";
        pc.drawImage(white, 0, 0);
        bctx.globalAlpha = p.detail / 100;
        bctx.globalCompositeOperation = "multiply";
        bctx.drawImage(person, 0, 0);
      }
      ctx.drawImage(body, 0, 0);
    },
  });

  // ── Receipt ticket ───────────────────────────────────────────────
  F.add({
    id: "receipt",
    name: "Receipt ticket",
    group: "looks",
    usesPerson: true,
    params: [
      { k: "shop", label: "Shop name", type: "text", v: "MEDIA MARKET" },
      { k: "thanks", label: "Last line", type: "text", v: "THANKS FOR DOING BUSINESS WITH US" },
      { k: "dot", label: "Print dot size", min: 1, max: 10, v: 3, step: 0.5 },
      { k: "ink", label: "Ink darkness", min: 20, max: 100, v: 80 },
      { k: "paper", label: "Paper", options: [["white", "White"], ["cream", "Cream"], ["grey", "Grey"]], v: "white" },
      { k: "contrast", label: "Print contrast", min: 0, max: 100, v: 55 },
      { k: "cut", label: "Cut out the person", type: "toggle", v: true },
    ],
    size(w, h) {
      const head = w * 0.3;
      const foot = w * 0.42;
      const photo = Math.min(h, w * 1.25);
      return { w, h: Math.round(head + photo + foot) };
    },
    draw(c) {
      const { w, h, ctx, p, seed, ow, oh } = c;
      const k = w / 500;
      const paper = { white: [240, 240, 238], cream: [238, 232, 216], grey: [216, 216, 214] }[p.paper];
      const inkLevel = 255 - p.ink * 2.4;
      const head = w * 0.3;
      const photoH = Math.min(h, w * 1.25);

      // Photo printed in thermal dots.
      const image = ctx.createImageData(ow, oh);
      const d = image.data;
      const lum = c.lum;
      const cell = Math.max(1, p.dot * k * 0.75);
      const cropY = (h - photoH) / 2;
      const mask = p.cut && c.mask ? F.maskCanvas(c.mask, w, h).getContext("2d").getImageData(0, 0, w, h).data : null;
      const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      for (let y = 0; y < oh; y += 1) {
        for (let x = 0; x < ow; x += 1) {
          const i = (y * ow + x) * 4;
          const grain = (F.hash(x >> 1, y >> 1, seed) - 0.5) * 7;
          let r = paper[0] + grain;
          let g = paper[1] + grain;
          let b = paper[2] + grain;
          const py = y - head;
          if (py >= 0 && py < photoH) {
            const sy = Math.round(py + cropY);
            const si = sy * w + x;
            const keep = mask ? mask[si * 4 + 3] / 255 : 1;
            if (keep > 0.02) {
              const v = F.clamp((lum[si] - 0.42) * (1 + p.contrast / 30) + 0.42);
              const mx = Math.floor(x / cell) & 3;
              const my = Math.floor(y / cell) & 3;
              const threshold = (bayer[my * 4 + mx] + 0.5) / 16;
              const streak = F.hash(x >> 3, 0, seed) < 0.03 ? 0.08 : 0;
              if (v + streak < threshold && keep > 0.5) {
                r = inkLevel + grain;
                g = inkLevel + grain;
                b = inkLevel + grain;
              }
            }
          }
          d[i] = r;
          d[i + 1] = g;
          d[i + 2] = b;
          d[i + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);

      // Header, barcode, totals, footer.
      const ink = `rgb(${inkLevel},${inkLevel},${inkLevel})`;
      const mono = (size, weight = "") => `${weight} ${size * k}px ui-monospace, "Courier New", Consolas, monospace`;
      ctx.fillStyle = ink;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.font = mono(38, "700");
      ctx.fillText(p.shop || "", ow / 2, head * 0.48, ow * 0.88);
      const rand = F.rng(seed + 5);
      const barcodeY = head * 0.58;
      const barcodeH = head * 0.2;
      let x = ow * 0.3;
      while (x < ow * 0.7) {
        const bar = (1 + Math.floor(rand() * 3)) * k * 1.4;
        ctx.fillRect(x, barcodeY, bar, barcodeH);
        x += bar + (1 + Math.floor(rand() * 3)) * k * 1.4;
      }
      const footY = head + photoH;
      ctx.textAlign = "left";
      ctx.font = mono(21);
      const left = ow * 0.12;
      const right = ow * 0.88;
      const row = (label, value, y) => {
        ctx.textAlign = "left";
        ctx.fillText(label, left, y);
        ctx.textAlign = "right";
        ctx.fillText(value, right, y);
      };
      row("Total", "₹358.00", footY + 42 * k);
      row("Cash", "₹400.00", footY + 72 * k);
      row("Change", "₹42.00", footY + 102 * k);
      ctx.textAlign = "center";
      ctx.fillText("********", ow / 2, footY + 142 * k);
      ctx.font = mono(19);
      const words = String(p.thanks || "").split(" ");
      const lines = [""];
      for (const word of words) {
        const trial = `${lines[lines.length - 1]} ${word}`.trim();
        if (ctx.measureText(trial).width > ow * 0.76) lines.push(word);
        else lines[lines.length - 1] = trial;
      }
      lines.slice(0, 2).forEach((text, i) => ctx.fillText(text, ow / 2, footY + 178 * k + i * 24 * k));

      // Torn top and bottom edges.
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      for (const edge of [0, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, edge ? oh : 0);
        for (let px = 0; px <= ow; px += 3 * k) {
          const tear = (F.fbm(px / (26 * k), edge * 9, 3, seed) * 15 + F.hash(px | 0, edge, seed) * 3) * k;
          ctx.lineTo(px, edge ? oh - tear : tear);
        }
        ctx.lineTo(ow, edge ? oh : 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#26262a";
      ctx.fillRect(0, 0, ow, oh);
      ctx.restore();
    },
  });

  // ── CRT ──────────────────────────────────────────────────────────
  const SCREENS = {
    blue: [[0, [0, 0, 0]], [0.3, [6, 40, 140]], [0.62, [30, 140, 255]], [0.86, [120, 225, 255]], [1, [235, 252, 255]]],
    green: [[0, [0, 0, 0]], [0.32, [0, 62, 20]], [0.65, [20, 200, 80]], [1, [215, 255, 225]]],
    amber: [[0, [0, 0, 0]], [0.32, [80, 34, 0]], [0.65, [240, 150, 20]], [1, [255, 240, 200]]],
    red: [[0, [0, 0, 0]], [0.35, [90, 0, 10]], [0.7, [250, 40, 50]], [1, [255, 220, 215]]],
    white: [[0, [0, 0, 0]], [0.6, [150, 160, 170]], [1, [255, 255, 255]]],
  };

  function screen(c, lut, cellSize, wide, roll) {
    const { ow: w, oh: h, u, p } = c;
    const cell = Math.max(2, cellSize * u);
    const sw = Math.max(4, Math.round(w / cell));
    const sh = Math.max(4, Math.round(h / cell));
    const small = F.shrink(c.src, sw, sh);
    const lum = F.luminance(small.data, sw * sh);
    const image = c.ctx.createImageData(w, h);
    const d = image.data;
    const contrast = 1 + (p.contrast ?? 30) / 50;
    const rowIndex = new Int32Array(h);
    const rowPhase = new Float32Array(h);
    for (let y = 0; y < h; y += 1) {
      const yy = (y / h) * sh;
      rowIndex[y] = Math.min(sh - 1, Math.floor(yy));
      rowPhase[y] = yy - Math.floor(yy);
    }
    for (let y = 0; y < h; y += 1) {
      const row = rowIndex[y] * sw;
      const phase = Math.abs(rowPhase[y] - 0.5) * 2;
      const band = roll ? 1 + 0.35 * Math.exp(-(((y / h - roll) * 9) ** 2)) : 1;
      for (let x = 0; x < w; x += 1) {
        const xx = (x / w) * sw;
        const col = Math.min(sw - 1, Math.floor(xx));
        const v = F.clamp((lum[row + col] - 0.5) * contrast + 0.5);
        const thick = 0.25 + v * wide;
        const slit = F.smooth(thick + 0.2, thick - 0.14, phase);
        const px = Math.abs(xx - col - 0.5) * 2;
        const dot = F.smooth(1.05, 0.62, px);
        const level = F.clamp(v * band) * slit * (0.72 + dot * 0.28);
        const k = Math.round(level * 255) * 3;
        const i = (y * w + x) * 4;
        d[i] = lut[k];
        d[i + 1] = lut[k + 1];
        d[i + 2] = lut[k + 2];
        d[i + 3] = 255;
      }
    }
    c.ctx.putImageData(image, 0, 0);
  }

  F.add({
    id: "crt",
    name: "CRT",
    group: "looks",
    motion: true,
    params: [
      { k: "colour", label: "Screen", options: [["blue", "Blue"], ["green", "Green"], ["amber", "Amber"], ["red", "Red"], ["white", "White"]], v: "blue" },
      { k: "cell", label: "Line size", min: 3, max: 16, v: 6, step: 0.5 },
      { k: "contrast", label: "Contrast", min: 0, max: 100, v: 40 },
      { k: "glow", label: "Glow", min: 0, max: 100, v: 55 },
    ],
    draw(c) {
      const lut = c.cache[`crt-${c.p.colour}`] || (c.cache[`crt-${c.p.colour}`] = F.ramp(SCREENS[c.p.colour]));
      screen(c, lut, c.p.cell, 0.72, c.t ? (c.t * 0.22) % 1.3 - 0.15 : 0);
      if (c.p.glow > 0) F.glow(c.ctx, 12 * c.u, (c.p.glow / 100) * 0.9);
    },
  });

  // ── 1-bit dither ─────────────────────────────────────────────────
  const BAYER8 = [
    0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
    3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
  ];
  const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const BAYER2 = [0, 2, 3, 1];

  // Error-diffusion kernels: [dx, dy, weight].
  const KERNELS = {
    floyd: { div: 16, taps: [[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]] },
    atkinson: { div: 8, taps: [[1, 0, 1], [2, 0, 1], [-1, 1, 1], [0, 1, 1], [1, 1, 1], [0, 2, 1]] },
    stucki: { div: 42, taps: [[1, 0, 8], [2, 0, 4], [-2, 1, 2], [-1, 1, 4], [0, 1, 8], [1, 1, 4], [2, 1, 2], [-2, 2, 1], [-1, 2, 2], [0, 2, 4], [1, 2, 2], [2, 2, 1]] },
  };

  // Turn grey values 0..1 into palette indexes. levels = number of tones.
  F.ditherGrey = function (grey, w, h, method, levels) {
    const out = new Uint8Array(w * h);
    const top = levels - 1;
    if (KERNELS[method]) {
      const { div, taps } = KERNELS[method];
      const work = Float32Array.from(grey);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const i = y * w + x;
          const q = Math.round(F.clamp(work[i]) * top);
          out[i] = q;
          const error = work[i] - q / top;
          for (const [dx, dy, wt] of taps) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && nx < w && ny < h) work[ny * w + nx] += (error * wt) / div;
          }
        }
      }
      return out;
    }
    const size = method === "bayer2" ? 2 : method === "bayer4" ? 4 : 8;
    const table = size === 2 ? BAYER2 : size === 4 ? BAYER4 : BAYER8;
    const span = size * size;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = y * w + x;
        const threshold = (table[(y % size) * size + (x % size)] + 0.5) / span - 0.5;
        out[i] = Math.round(F.clamp(grey[i] + threshold / top) * top);
      }
    }
    return out;
  };

  F.METHODS = [["bayer8", "Bayer 8×8"], ["bayer4", "Bayer 4×4"], ["bayer2", "Bayer 2×2"], ["floyd", "Floyd-Steinberg"], ["atkinson", "Atkinson"], ["stucki", "Stucki"]];

  function greyContrast(lum, n, contrast, offset) {
    const out = new Float32Array(n);
    const k = 1 + contrast / 40;
    for (let i = 0; i < n; i += 1) out[i] = F.clamp((lum[i] - 0.5) * k + 0.5 + offset);
    return out;
  }

  F.add({
    id: "dither1",
    name: "1-bit dither",
    group: "looks",
    params: [
      { k: "method", label: "Pattern", options: F.METHODS, v: "bayer8" },
      { k: "dot", label: "Dot size", min: 1, max: 12, v: 3, step: 0.5 },
      { k: "contrast", label: "Contrast", min: -20, max: 100, v: 25 },
      { k: "bright", label: "Brightness", min: -40, max: 40, v: 0 },
      { k: "ink", label: "Ink", type: "color", v: "#000000" },
      { k: "paper", label: "Paper", type: "color", v: "#ffffff" },
    ],
    draw(c) {
      const { w, h, u, ctx, p } = c;
      const cell = Math.max(1, p.dot * u);
      const sw = Math.max(2, Math.round(w / cell));
      const sh = Math.max(2, Math.round(h / cell));
      const small = F.shrink(c.src, sw, sh);
      const grey = greyContrast(F.luminance(small.data, sw * sh), sw * sh, p.contrast, p.bright / 100);
      const bits = F.ditherGrey(grey, sw, sh, p.method, 2);
      const ink = F.rgb(p.ink);
      const paper = F.rgb(p.paper);
      const tile = CL.toolkit.canvas(sw, sh);
      const tc = tile.getContext("2d");
      const image = tc.createImageData(sw, sh);
      for (let i = 0; i < bits.length; i += 1) {
        const q = bits[i] ? paper : ink;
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

  // ── Pink phosphor ────────────────────────────────────────────────
  F.add({
    id: "phosphor",
    name: "Pink phosphor",
    group: "looks",
    motion: true,
    params: [
      { k: "tint", label: "Colour", type: "color", v: "#ff1fd0" },
      { k: "lines", label: "Line size", min: 2, max: 14, v: 4, step: 0.5 },
      { k: "direction", label: "Lines run", options: [["v", "Up and down"], ["h", "Across"]], v: "v" },
      { k: "contrast", label: "Contrast", min: 0, max: 100, v: 55 },
      { k: "glow", label: "Glow", min: 0, max: 100, v: 50 },
    ],
    draw(c) {
      const { w, h, u, ctx, p, t } = c;
      const tint = F.rgb(p.tint);
      const lut = F.ramp([
        [0, [0, 0, 0]],
        [0.32, tint.map((v) => v * 0.3)],
        [0.72, tint],
        [0.94, tint.map((v) => v + (255 - v) * 0.4)],
        [1, tint.map((v) => v + (255 - v) * 0.75)],
      ]);
      const lum = c.lum;
      const image = ctx.createImageData(w, h);
      const d = image.data;
      const gap = Math.max(1.5, p.lines * u);
      const k = 1 + p.contrast / 30;
      const vertical = p.direction === "v";
      const drift = t * 18 * u;
      for (let y = 0; y < h; y += 1) {
        const wobble = t ? (F.noise(y / (60 * u), t * 3, c.seed) - 0.5) * 0.08 : 0;
        for (let x = 0; x < w; x += 1) {
          const i = y * w + x;
          const v = Math.pow(F.clamp((lum[i] - 0.45) * k + 0.45 + wobble), 1.35);
          const along = (vertical ? x : y + drift) / gap;
          const stripe = Math.abs((along - Math.floor(along)) - 0.5) * 2;
          const open = F.smooth(0.3 + v * 0.6, v * 0.6, stripe);
          const q = Math.round(F.clamp(v * (0.22 + 0.78 * open)) * 255) * 3;
          const j = i * 4;
          d[j] = lut[q];
          d[j + 1] = lut[q + 1];
          d[j + 2] = lut[q + 2];
          d[j + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
      if (p.glow > 0) F.glow(ctx, 14 * u, (p.glow / 100) * 0.85);
    },
  });

  F.screen = screen;
  F.greyContrast = greyContrast;
})(window.CL = window.CL || {});
