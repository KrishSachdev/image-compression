// Animated WebP writer. The browser encodes each frame as a still WebP
// (canvas.toBlob), and this joins them into one animated file: RIFF "WEBP"
// with a VP8X header, an ANIM chunk and one ANMF chunk per frame.
// Format: https://developers.google.com/speed/webp/docs/riff_container
(function (CL) {
  "use strict";

  const text = (s) => Array.from(s, (c) => c.charCodeAt(0));
  const u16 = (v) => [v & 255, (v >> 8) & 255];
  const u24 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255];
  const u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];

  // One chunk: 4-letter tag, size, data, padded to an even length.
  function chunk(tag, parts) {
    const size = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(8 + size + (size & 1));
    out.set(text(tag), 0);
    out.set(u32(size), 4);
    let at = 8;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }

  // The image chunks (ALPH, VP8, VP8L) of a still WebP file, as stored.
  function imageChunks(bytes) {
    const tag = (at) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
    if (tag(0) !== "RIFF" || tag(8) !== "WEBP") throw new Error("This browser could not make a WebP frame.");
    const keep = [];
    let alpha = false;
    for (let at = 12; at + 8 <= bytes.length;) {
      const name = tag(at);
      const size = bytes[at + 4] | (bytes[at + 5] << 8) | (bytes[at + 6] << 16) | (bytes[at + 7] << 24);
      const end = at + 8 + size + (size & 1);
      if (name === "ALPH" || name === "VP8 " || name === "VP8L") keep.push(bytes.subarray(at, Math.min(end, bytes.length)));
      if (name === "ALPH" || name === "VP8L") alpha = true;
      at = end;
    }
    if (!keep.length) throw new Error("This browser could not make a WebP frame.");
    return { keep, alpha };
  }

  // frames: [{ canvas, delayMs }], all width × height. loop: true = forever.
  async function encode({ width, height, frames, loop = true, quality = 0.88 }) {
    const body = [];
    let anyAlpha = false;
    for (const frame of frames) {
      const blob = await CL.canvasToBlob(frame.canvas, "image/webp", quality);
      if (!blob || blob.type !== "image/webp") throw new Error("This browser can't save WebP. Choose GIF instead.");
      const { keep, alpha } = imageChunks(new Uint8Array(await blob.arrayBuffer()));
      anyAlpha = anyAlpha || alpha;
      const duration = Math.min(0xffffff, Math.max(1, Math.round(frame.delayMs)));
      // x/2, y/2, width-1, height-1, duration, then flags: no blending, no disposal.
      const head = new Uint8Array([...u24(0), ...u24(0), ...u24(width - 1), ...u24(height - 1), ...u24(duration), 0b10]);
      body.push(chunk("ANMF", [head, ...keep]));
    }
    const flags = 0x02 | (anyAlpha ? 0x10 : 0); // animation (+ alpha)
    const vp8x = chunk("VP8X", [new Uint8Array([flags, 0, 0, 0, ...u24(width - 1), ...u24(height - 1)])]);
    const anim = chunk("ANIM", [new Uint8Array([255, 255, 255, 255, ...u16(loop ? 0 : 1)])]);
    const parts = [vp8x, anim, ...body];
    const size = 4 + parts.reduce((n, p) => n + p.length, 0);
    const header = new Uint8Array([...text("RIFF"), ...u32(size), ...text("WEBP")]);
    return new Blob([header, ...parts], { type: "image/webp" });
  }

  CL.webp = { encode };
})(window.CL = window.CL || {});
