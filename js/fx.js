// Effects engine: the effect registry plus the pixel helpers every effect
// shares. Effects live in js/fx-*.js and call CL.fx.add(). All sizes inside an
// effect are in "u" units (a thousandth of the short side), so the small
// preview and the full-size download look the same.
(function (CL) {
  "use strict";

  const F = { list: [], byId: new Map() };

  // def: { id, name, group, params, draw(c), motion?, needs?, size?, text? }
  F.add = function (def) {
    F.list.push(def);
    F.byId.set(def.id, def);
  };

  F.GROUPS = [
    { id: "looks", label: "Signature looks" },
    { id: "retro", label: "Retro & print" },
    { id: "lines", label: "Lines & shapes" },
    { id: "glitch", label: "Glitch & motion" },
  ];

  F.defaults = function (def) {
    const p = {};
    for (const item of def.params || []) p[item.k] = item.v;
    return p;
  };

  // ── Maths ────────────────────────────────────────────────────────
  F.clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
  F.lerp = (a, b, t) => a + (b - a) * t;
  F.smooth = (a, b, v) => {
    const t = F.clamp((v - a) / (b - a || 1e-6));
    return t * t * (3 - 2 * t);
  };

  F.rng = function (seed) {
    let s = (seed * 2654435761) >>> 0 || 1;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  F.hash = function (x, y, s = 0) {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2147483647);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  F.noise = function (x, y, s = 0) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = F.hash(xi, yi, s);
    const b = F.hash(xi + 1, yi, s);
    const c = F.hash(xi, yi + 1, s);
    const d = F.hash(xi + 1, yi + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };

  F.fbm = function (x, y, octaves = 4, s = 0) {
    let sum = 0;
    let amp = 0.5;
    let total = 0;
    for (let i = 0; i < octaves; i += 1) {
      sum += F.noise(x, y, s + i) * amp;
      total += amp;
      amp *= 0.5;
      x *= 2.03;
      y *= 2.03;
    }
    return sum / total;
  };

  F.rgb = function (hex) {
    const v = parseInt(String(hex).replace("#", ""), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  };

  // Colour ramp: stops = [[pos, [r,g,b]], ...]; returns a 256 × 3 lookup.
  F.ramp = function (stops) {
    const lut = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i += 1) {
      const t = i / 255;
      let k = 0;
      while (k < stops.length - 2 && t > stops[k + 1][0]) k += 1;
      const [p0, c0] = stops[k];
      const [p1, c1] = stops[k + 1];
      const m = F.clamp((t - p0) / (p1 - p0 || 1));
      lut[i * 3] = F.lerp(c0[0], c1[0], m);
      lut[i * 3 + 1] = F.lerp(c0[1], c1[1], m);
      lut[i * 3 + 2] = F.lerp(c0[2], c1[2], m);
    }
    return lut;
  };

  // ── Pixel helpers ────────────────────────────────────────────────
  F.luminance = function (px, n) {
    const out = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i += 1, j += 4) {
      out[i] = (px[j] * 0.2126 + px[j + 1] * 0.7152 + px[j + 2] * 0.0722) / 255;
    }
    return out;
  };

  // Separable running-sum blur over a float map.
  F.boxBlur = function (src, w, h, r) {
    r = Math.max(1, Math.round(r));
    const tmp = new Float32Array(w * h);
    const out = new Float32Array(w * h);
    const span = r * 2 + 1;
    for (let y = 0; y < h; y += 1) {
      const row = y * w;
      let sum = 0;
      for (let i = -r; i <= r; i += 1) sum += src[row + Math.min(w - 1, Math.max(0, i))];
      for (let x = 0; x < w; x += 1) {
        tmp[row + x] = sum / span;
        sum += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      for (let i = -r; i <= r; i += 1) sum += tmp[Math.min(h - 1, Math.max(0, i)) * w + x];
      for (let y = 0; y < h; y += 1) {
        out[y * w + x] = sum / span;
        sum += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    return out;
  };

  // Edge strength and direction.
  F.sobel = function (lum, w, h) {
    const mag = new Float32Array(w * h);
    const gx = new Float32Array(w * h);
    const gy = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const i = y * w + x;
        const a = lum[i - w - 1];
        const b = lum[i - w];
        const c = lum[i - w + 1];
        const d = lum[i - 1];
        const f = lum[i + 1];
        const g = lum[i + w - 1];
        const k = lum[i + w];
        const l = lum[i + w + 1];
        const sx = c + 2 * f + l - a - 2 * d - g;
        const sy = g + 2 * k + l - a - 2 * b - c;
        gx[i] = sx;
        gy[i] = sy;
        mag[i] = Math.sqrt(sx * sx + sy * sy);
      }
    }
    return { mag, gx, gy };
  };

  // A small copy of a canvas as pixels, for per-cell sampling.
  F.shrink = function (source, width, height) {
    const canvas = CL.toolkit.canvas(width, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return { canvas, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data, w: canvas.width, h: canvas.height };
  };

  // Blur without ctx.filter (Safari has none): shrink, then grow back smooth.
  F.softBlur = function (source, radius) {
    const w = source.width;
    const h = source.height;
    const k = F.clamp(1.6 / Math.max(1, radius), 0.01, 1);
    const sw = Math.max(2, Math.round(w * k));
    const sh = Math.max(2, Math.round(h * k));
    let current = source;
    let cw = w;
    let ch = h;
    while (cw / 2 > sw && ch / 2 > sh) {
      const step = CL.toolkit.canvas(cw / 2, ch / 2);
      const sctx = step.getContext("2d");
      sctx.imageSmoothingQuality = "high";
      sctx.drawImage(current, 0, 0, step.width, step.height);
      current = step;
      cw = step.width;
      ch = step.height;
    }
    const small = CL.toolkit.canvas(sw, sh);
    const smallCtx = small.getContext("2d");
    smallCtx.imageSmoothingQuality = "high";
    smallCtx.drawImage(current, 0, 0, sw, sh);
    const out = CL.toolkit.canvas(w, h);
    const ctx = out.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(small, 0, 0, w, h);
    return out;
  };

  // Light bleeding out of the bright parts of what is already on ctx.
  F.glow = function (ctx, radius, strength = 0.8) {
    const canvas = ctx.canvas;
    const blurred = F.softBlur(canvas, radius);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = F.clamp(strength);
    ctx.drawImage(blurred, 0, 0);
    ctx.restore();
  };

  F.copy = function (source) {
    const out = CL.toolkit.canvas(source.width, source.height);
    out.getContext("2d").drawImage(source, 0, 0);
    return out;
  };

  // Mask (a map 0..255 of any size) as a white-on-transparent canvas at w × h.
  F.maskCanvas = function (mask, w, h, rgb = [255, 255, 255]) {
    const small = CL.toolkit.canvas(mask.width, mask.height);
    const sctx = small.getContext("2d");
    const image = sctx.createImageData(mask.width, mask.height);
    const d = image.data;
    for (let i = 0, j = 0; i < mask.data.length; i += 1, j += 4) {
      d[j] = rgb[0];
      d[j + 1] = rgb[1];
      d[j + 2] = rgb[2];
      d[j + 3] = mask.data[i];
    }
    sctx.putImageData(image, 0, 0);
    if (mask.width === w && mask.height === h) return small;
    const out = CL.toolkit.canvas(w, h);
    const ctx = out.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(small, 0, 0, w, h);
    return out;
  };

  // ── Rendering one frame ──────────────────────────────────────────
  // Brightness, contrast and saturation are applied once per source size.
  function adjusted(source, width, height, pre) {
    const canvas = CL.toolkit.canvas(width, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const { brightness = 0, contrast = 0, saturation = 0 } = pre || {};
    if (brightness || contrast || saturation) {
      const d = image.data;
      const b = brightness * 1.5;
      const c = 1 + contrast / 100;
      const s = 1 + saturation / 100;
      for (let i = 0; i < d.length; i += 4) {
        const l = d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722;
        for (let k = 0; k < 3; k += 1) {
          const sat = l + (d[i + k] - l) * s;
          d[i + k] = (sat - 128) * c + 128 + b;
        }
      }
      ctx.putImageData(image, 0, 0);
    }
    return { canvas, ctx, image };
  }

  // Build the reusable context for an effect at one size. Heavy analysis
  // (luminance, edges) is worked out on first use and kept for every frame.
  F.prepare = function ({ source, width, height, pre, mask }) {
    const { canvas, image } = adjusted(source, width, height, pre);
    const w = canvas.width;
    const h = canvas.height;
    const base = {
      src: canvas,
      px: image.data,
      w,
      h,
      u: Math.min(w, h) / 1000,
      mask: mask || null,
      cache: {},
    };
    let lum = null;
    let edges = null;
    Object.defineProperty(base, "lum", { get: () => (lum = lum || F.luminance(image.data, w * h)) });
    Object.defineProperty(base, "edges", { get: () => (edges = edges || F.sobel(base.lum, w, h)) });
    return base;
  };

  // Run effect `def` once. Returns the finished canvas.
  F.render = function (def, base, params, { t = 0, seed = 1, finish = null, out = null } = {}) {
    const size = def.size ? def.size(base.w, base.h, params) : { w: base.w, h: base.h };
    let canvas = out;
    if (!canvas || canvas.width !== size.w || canvas.height !== size.h) canvas = CL.toolkit.canvas(size.w, size.h);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const c = Object.create(base);
    c.ctx = ctx;
    c.out = canvas;
    c.p = params;
    c.t = t;
    c.seed = seed;
    c.ow = canvas.width;
    c.oh = canvas.height;
    def.draw(c);
    if (finish) F.finish(ctx, finish, t, Math.min(canvas.width, canvas.height) / 1000, seed);
    return canvas;
  };

  // The optional finishing pass any effect can have on top.
  F.finish = function (ctx, f, t, u, seed) {
    const canvas = ctx.canvas;
    const w = canvas.width;
    const h = canvas.height;
    if (f.bloom > 0) F.glow(ctx, 18 * u + f.bloom * 0.3 * u, f.bloom / 100);
    if (f.chromatic > 0) {
      const shift = (f.chromatic / 100) * 12 * u;
      const copy = F.copy(canvas);
      const red = CL.toolkit.canvas(w, h);
      const rc = red.getContext("2d");
      rc.drawImage(copy, 0, 0);
      rc.globalCompositeOperation = "multiply";
      rc.fillStyle = "#f00";
      rc.fillRect(0, 0, w, h);
      const blue = CL.toolkit.canvas(w, h);
      const bc = blue.getContext("2d");
      bc.drawImage(copy, 0, 0);
      bc.globalCompositeOperation = "multiply";
      bc.fillStyle = "#00f";
      bc.fillRect(0, 0, w, h);
      const green = CL.toolkit.canvas(w, h);
      const gc = green.getContext("2d");
      gc.drawImage(copy, 0, 0);
      gc.globalCompositeOperation = "multiply";
      gc.fillStyle = "#0f0";
      gc.fillRect(0, 0, w, h);
      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      ctx.drawImage(red, -shift, 0);
      ctx.drawImage(green, 0, 0);
      ctx.drawImage(blue, shift, 0);
      ctx.restore();
    }
    if (f.scanlines > 0) {
      const gap = Math.max(2, Math.round(3 * u));
      ctx.save();
      ctx.fillStyle = `rgba(0,0,0,${(f.scanlines / 100) * 0.7})`;
      for (let y = 0; y < h; y += gap * 2) ctx.fillRect(0, y, w, gap);
      ctx.restore();
    }
    if (f.vignette > 0) {
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.hypot(w, h) * 0.56);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, `rgba(0,0,0,${f.vignette / 100})`);
      ctx.save();
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    if (f.grain > 0) {
      const image = ctx.getImageData(0, 0, w, h);
      const d = image.data;
      const amount = (f.grain / 100) * 70;
      const rand = F.rng(seed * 977 + Math.floor(t * 12) * 131 + 7);
      for (let i = 0; i < d.length; i += 4) {
        const n = (rand() + rand() - 1) * amount;
        d[i] += n;
        d[i + 1] += n;
        d[i + 2] += n;
      }
      ctx.putImageData(image, 0, 0);
    }
    if (f.curve > 0) {
      // Barrel bend, like a tube TV: redraw thin rows with a bulge.
      const copy = F.copy(canvas);
      const k = (f.curve / 100) * 0.09;
      ctx.save();
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      const step = Math.max(1, Math.round(h / 500));
      for (let y = 0; y < h; y += step) {
        const v = (y / h) * 2 - 1;
        const inset = w * k * v * v;
        ctx.drawImage(copy, 0, y, w, step, inset / 2, y, w - inset, step);
      }
      ctx.restore();
    }
  };

  CL.fx = F;
})(window.CL = window.CL || {});
