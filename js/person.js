// Person finder: Google's MediaPipe selfie model, run on this device. Loaded
// the first time an effect needs it. find() returns a mask the size of the
// picture (0 = background, 255 = person).
(function (CL) {
  "use strict";

  let ready = null;

  function load(onStatus) {
    if (ready) return ready;
    ready = (async () => {
      onStatus?.("Loading the person finder…");
      await CL.lazy.script("js/vendor/mediapipe/vision_bundle.js");
      const [wasm, model] = await Promise.all([
        CL.lazy.pack("mediapipe/wasm", 2),
        CL.lazy.pack("mediapipe/model", 1),
      ]);
      // MediaPipe adds its own loader tag unless the global is already there.
      await CL.lazy.script("js/vendor/mediapipe/vision_wasm_internal.js");
      const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: "application/wasm" }));
      const segmenter = await window.CLMediaPipe.ImageSegmenter.createFromOptions(
        { wasmLoaderPath: "", wasmBinaryPath: wasmUrl },
        {
          baseOptions: { modelAssetBuffer: model, delegate: "CPU" },
          runningMode: "IMAGE",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        },
      );
      return segmenter;
    })().catch((error) => {
      ready = null;
      throw error;
    });
    return ready;
  }

  // One pass of the model over a canvas; returns floats 0..1 at canvas size.
  function run(segmenter, canvas) {
    const result = segmenter.segment(canvas);
    const masks = result.confidenceMasks;
    const mask = masks[masks.length - 1];
    const data = mask.getAsFloat32Array().slice();
    const out = { width: mask.width, height: mask.height, data };
    masks.forEach((m) => m.close());
    result.close?.();
    return out;
  }

  // Sharpen the mask's edge against the photo: a guided filter makes the soft
  // low-resolution edge follow the real outline of hair and clothes.
  function guided(mask, lum, w, h, r, eps) {
    const F = CL.fx;
    const n = w * h;
    const ip = new Float32Array(n);
    const ii = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      ip[i] = lum[i] * mask[i];
      ii[i] = lum[i] * lum[i];
    }
    const mI = F.boxBlur(lum, w, h, r);
    const mP = F.boxBlur(mask, w, h, r);
    const mIP = F.boxBlur(ip, w, h, r);
    const mII = F.boxBlur(ii, w, h, r);
    const a = new Float32Array(n);
    const b = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const variance = mII[i] - mI[i] * mI[i];
      a[i] = (mIP[i] - mI[i] * mP[i]) / (variance + eps);
      b[i] = mP[i] - a[i] * mI[i];
    }
    const mA = F.boxBlur(a, w, h, r);
    const mB = F.boxBlur(b, w, h, r);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i += 1) out[i] = Math.min(1, Math.max(0, mA[i] * lum[i] + mB[i]));
    return out;
  }

  async function find(source, width, height, onStatus) {
    const segmenter = await load(onStatus);
    onStatus?.("Finding the person…");
    await new Promise((r) => setTimeout(r, 20));
    const k = Math.min(1, 1280 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * k));
    const h = Math.max(1, Math.round(height * k));
    const canvas = CL.toolkit.resample(source, width, height, w, h);
    const whole = run(segmenter, canvas);
    const mask = new Float32Array(w * h);
    mask.set(whole.data.subarray(0, w * h));

    // A small figure gets only a few pixels in the model's 256-pixel view, so
    // look again at a close crop around it.
    let x0 = w, y0 = h, x1 = -1, y1 = -1, area = 0;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        if (mask[y * w + x] > 0.35) {
          area += 1;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 >= 0 && (x1 - x0) * (y1 - y0) < w * h * 0.35) {
      const side = Math.max(x1 - x0, y1 - y0) * 1.5;
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const left = Math.round(Math.max(0, Math.min(w - side, cx - side / 2)));
      const top = Math.round(Math.max(0, Math.min(h - side, cy - side / 2)));
      const cw = Math.round(Math.min(side, w - left));
      const ch = Math.round(Math.min(side, h - top));
      if (cw > 16 && ch > 16) {
        const crop = CL.toolkit.canvas(cw, ch);
        crop.getContext("2d").drawImage(canvas, left, top, cw, ch, 0, 0, cw, ch);
        const close = run(segmenter, crop);
        mask.fill(0);
        for (let y = 0; y < ch; y += 1) {
          mask.set(close.data.subarray(y * cw, y * cw + cw), (y + top) * w + left);
        }
      }
    }

    const lum = CL.fx.luminance(canvas.getContext("2d").getImageData(0, 0, w, h).data, w * h);
    const refined = guided(mask, lum, w, h, Math.max(2, Math.round(Math.max(w, h) / 200)), 0.0015);
    const data = new Uint8ClampedArray(w * h);
    let hits = 0;
    for (let i = 0; i < w * h; i += 1) {
      const v = (refined[i] - 0.25) / 0.5;
      data[i] = Math.min(1, Math.max(0, v)) * 255;
      if (data[i] > 127) hits += 1;
    }
    return { width: w, height: h, data, found: hits > 30 };
  }

  CL.person = { load, find };
})(window.CL = window.CL || {});
