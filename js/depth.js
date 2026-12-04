// AI depth: Depth Anything V2 Small on ONNX Runtime, run on this device.
// Loaded only when the "AI depth" version of Dot picture is opened. find()
// returns near-to-far values (255 = near) for a small version of the picture.
(function (CL) {
  "use strict";

  let ready = null;

  function load(onStatus) {
    if (ready) return ready;
    ready = (async () => {
      onStatus?.("Loading the depth model (about 30 MB)…");
      const [ort, model] = await Promise.all([CL.lazy.ort(), CL.lazy.pack("onnx/model", 4)]);
      const session = await ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
      return { ort, session };
    })().catch((error) => {
      ready = null;
      throw error;
    });
    return ready;
  }

  async function find(source, width, height, onStatus) {
    const { ort, session } = await load(onStatus);
    onStatus?.("Working out the depth…");
    await new Promise((r) => setTimeout(r, 20));
    // The model wants sides that are multiples of 14, about 518 on the short side.
    const k = 392 / Math.min(width, height);
    const w = Math.max(14, Math.round((width * k) / 14) * 14);
    const h = Math.max(14, Math.round((height * k) / 14) * 14);
    const canvas = CL.toolkit.resample(source, width, height, w, h);
    const px = canvas.getContext("2d").getImageData(0, 0, w, h).data;
    const n = w * h;
    const input = new Float32Array(3 * n);
    const mean = [0.485, 0.456, 0.406];
    const std = [0.229, 0.224, 0.225];
    for (let i = 0; i < n; i += 1) {
      for (let c = 0; c < 3; c += 1) input[c * n + i] = (px[i * 4 + c] / 255 - mean[c]) / std[c];
    }
    const feeds = { [session.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, h, w]) };
    const result = await session.run(feeds);
    const out = result[session.outputNames[0]];
    const values = out.data;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < values.length; i += 1) {
      if (values[i] < lo) lo = values[i];
      if (values[i] > hi) hi = values[i];
    }
    const data = new Uint8ClampedArray(n);
    for (let i = 0; i < n; i += 1) data[i] = ((values[i] - lo) / (hi - lo || 1)) * 255;
    return { width: w, height: h, data };
  }

  CL.depth = { load, find };
})(window.CL = window.CL || {});
