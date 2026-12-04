// Loads heavy files only when a tool asks for them. Big binaries (AI models,
// WebAssembly) ship as base64 "parts" in plain scripts, because a script tag is
// the only loader that also works when index.html is opened by double-click.
(function (CL) {
  "use strict";

  const scripts = new Map();
  const waiting = new Map();

  function script(src) {
    if (scripts.has(src)) return scripts.get(src);
    const promise = new Promise((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = src;
      tag.async = true;
      tag.onload = () => resolve();
      tag.onerror = () => {
        scripts.delete(src);
        reject(new Error(`Could not load ${src}`));
      };
      document.head.appendChild(tag);
    });
    scripts.set(src, promise);
    return promise;
  }

  // Part files call this as soon as they run.
  window.CLPACK = function (name, index, base64) {
    const key = `${name}/${index}`;
    const done = waiting.get(key);
    if (done) done(base64);
    waiting.delete(key);
  };

  function decode(base64) {
    const text = atob(base64);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
    return bytes;
  }

  // Load parts 0..count-1 of a packed file into one Uint8Array.
  async function pack(name, count, onProgress) {
    const parts = [];
    let total = 0;
    for (let i = 0; i < count; i += 1) {
      const got = new Promise((resolve) => waiting.set(`${name}/${i}`, resolve));
      const src = `js/vendor/${name}-${i}.js`;
      scripts.delete(src);
      await script(src);
      const bytes = decode(await got);
      scripts.delete(src);
      parts.push(bytes);
      total += bytes.length;
      onProgress?.((i + 1) / count);
    }
    if (parts.length === 1) return parts[0];
    const all = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
      all.set(part, at);
      at += part.length;
    }
    return all;
  }

  // ONNX Runtime Web, shared by AI depth and AI cut-out (loaded once).
  let ortReady = null;
  function ort() {
    if (ortReady) return ortReady;
    ortReady = (async () => {
      await script("js/vendor/onnx/ort.wasm.min.js");
      const [wasm, glue] = await Promise.all([pack("onnx/wasm", 2), pack("onnx/glue", 1)]);
      const runtime = window.ort;
      runtime.env.wasm.numThreads = 1;
      runtime.env.wasm.wasmPaths = {
        mjs: URL.createObjectURL(new Blob([glue], { type: "text/javascript" })),
        wasm: URL.createObjectURL(new Blob([wasm], { type: "application/wasm" })),
      };
      return runtime;
    })().catch((error) => {
      ortReady = null;
      throw error;
    });
    return ortReady;
  }

  CL.lazy = { script, pack, ort };
})(window.CL = window.CL || {});
