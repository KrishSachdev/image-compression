// AI cut-out: finds the main subject of any photo (a person, a car, a cup...)
// with IS-Net "general use" (DIS, Apache-2.0) on ONNX Runtime, on this device.
// The model was shrunk to 8-bit weights (about 46 MB) and gives the same mask
// as the full 176 MB one on our test photos. Loaded only when first used.
// find() returns a 1024 × 1024 canvas whose alpha is the subject (255 = keep).
(function (CL) {
  "use strict";

  const SIDE = 1024;
  const PARTS = 8;
  let ready = null;

  function load(onStatus) {
    if (ready) return ready;
    ready = (async () => {
      onStatus?.("Loading the cut-out model (about 46 MB, first time only)…");
      const [ort, model] = await Promise.all([
        CL.lazy.ort(),
        CL.lazy.pack("onnx/cutout", PARTS, (done) => onStatus?.(`Loading the cut-out model… ${Math.round(done * 100)}%`)),
      ]);
      const session = await ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
      return { ort, session };
    })().catch((error) => {
      ready = null;
      throw error;
    });
    return ready;
  }

  // One model run at a time: ONNX Runtime can't run the same session twice at
  // once (a second photo dropped mid-run would otherwise hang both).
  let queue = Promise.resolve();
  function find(source, width, height, onStatus) {
    const run = queue.then(() => findNow(source, width, height, onStatus));
    queue = run.catch(() => {});
    return run;
  }

  async function findNow(source, width, height, onStatus) {
    const { ort, session } = await load(onStatus);
    onStatus?.("Finding the subject… (about 10 to 30 seconds)");
    await new Promise((r) => setTimeout(r, 30));
    const canvas = CL.toolkit.resample(source, width, height, SIDE, SIDE);
    const px = canvas.getContext("2d").getImageData(0, 0, SIDE, SIDE).data;
    const n = SIDE * SIDE;
    const input = new Float32Array(3 * n);
    for (let i = 0; i < n; i += 1) {
      for (let c = 0; c < 3; c += 1) input[c * n + i] = px[i * 4 + c] / 255 - 0.5;
    }
    const feeds = { [session.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, SIDE, SIDE]) };
    const result = await session.run(feeds);
    const values = result[session.outputNames[0]].data;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < n; i += 1) {
      if (values[i] < lo) lo = values[i];
      if (values[i] > hi) hi = values[i];
    }
    const mask = CL.toolkit.canvas(SIDE, SIDE);
    const ctx = mask.getContext("2d");
    const img = ctx.createImageData(SIDE, SIDE);
    for (let i = 0; i < n; i += 1) img.data[i * 4 + 3] = ((values[i] - lo) / (hi - lo || 1)) * 255;
    ctx.putImageData(img, 0, 0);
    return mask;
  }

  CL.cutout = { load, find };
})(window.CL = window.CL || {});
