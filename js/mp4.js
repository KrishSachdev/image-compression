// MP4 maker: the browser's own H.264 encoder (WebCodecs) plus our own small
// MP4 file writer, so no library is needed. Older Safari has no encoder API,
// so it falls back to recording the canvas with MediaRecorder.
(function (CL) {
  "use strict";

  const CODECS = ["avc1.640034", "avc1.640033", "avc1.64002A", "avc1.640028", "avc1.4D0034", "avc1.4D0028", "avc1.42E034", "avc1.42E028", "avc1.42001F"];
  const TIMESCALE = 90000;

  async function pickCodec(width, height, fps, bitrate) {
    if (typeof VideoEncoder === "undefined") return null;
    for (const codec of CODECS) {
      const config = { codec, width, height, framerate: fps, bitrate, avc: { format: "avc" }, latencyMode: "quality" };
      try {
        const answer = await VideoEncoder.isConfigSupported(config);
        if (answer.supported) return config;
      } catch {
        /* try the next one */
      }
    }
    return null;
  }

  CL.mp4 = {
    async supported(width = 1280, height = 720) {
      if (await pickCodec(width, height, 30, 8_000_000)) return true;
      return recorderType() !== "";
    },
    // frames: how many; draw(i): resolves to a canvas of width × height.
    async encode({ width, height, fps = 30, frames, draw, bitrate, onProgress }) {
      width -= width % 2;
      height -= height % 2;
      const rate = bitrate || Math.round(Math.min(40_000_000, width * height * fps * 0.14));
      const config = await pickCodec(width, height, fps, rate);
      if (!config) return recordFallback({ width, height, fps, frames, draw, onProgress });
      return encodeH264({ config, width, height, fps, frames, draw, onProgress });
    },
  };

  async function encodeH264({ config, width, height, fps, frames, draw, onProgress }) {
    const samples = [];
    let description = null;
    let failure = null;
    const encoder = new VideoEncoder({
      output(chunk, meta) {
        if (meta?.decoderConfig?.description) description = new Uint8Array(meta.decoderConfig.description.slice ? meta.decoderConfig.description.slice(0) : meta.decoderConfig.description.buffer.slice(0));
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        samples.push({ data, key: chunk.type === "key", time: chunk.timestamp });
      },
      error(error) {
        failure = error;
      },
    });
    encoder.configure(config);
    const stage = CL.toolkit.canvas(width, height);
    const ctx = stage.getContext("2d");
    const duration = 1_000_000 / fps;
    const gop = Math.max(1, Math.round(fps * 2));
    for (let i = 0; i < frames; i += 1) {
      if (failure) throw failure;
      const canvas = await draw(i);
      ctx.drawImage(canvas, 0, 0, width, height);
      const frame = new VideoFrame(stage, { timestamp: Math.round(i * duration), duration: Math.round(duration) });
      encoder.encode(frame, { keyFrame: i % gop === 0 });
      frame.close();
      onProgress?.((i + 1) / frames);
      while (encoder.encodeQueueSize > 3) await new Promise((r) => setTimeout(r, 4));
    }
    await encoder.flush();
    encoder.close();
    if (failure) throw failure;
    if (!description) throw new Error("The video encoder gave no stream header.");
    return mux({ samples, description, width, height, fps });
  }

  // ── MP4 boxes ────────────────────────────────────────────────────
  const text = (s) => Array.from(s, (ch) => ch.charCodeAt(0));
  const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const u16 = (v) => [(v >>> 8) & 255, v & 255];

  function box(name, ...parts) {
    let size = 8;
    const flat = parts.map((part) => (part instanceof Uint8Array ? part : Uint8Array.from(part)));
    flat.forEach((part) => (size += part.length));
    const out = new Uint8Array(size);
    out.set(u32(size), 0);
    out.set(text(name), 4);
    let at = 8;
    flat.forEach((part) => {
      out.set(part, at);
      at += part.length;
    });
    return out;
  }

  function mux({ samples, description, width, height, fps }) {
    samples.sort((a, b) => a.time - b.time);
    const count = samples.length;
    const delta = Math.round(TIMESCALE / fps);
    const total = count * delta;
    const matrix = [...u32(0x10000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x10000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000)];

    const ftyp = box("ftyp", text("isom"), u32(512), text("isom"), text("iso2"), text("avc1"), text("mp41"));
    const mvhd = box("mvhd", u32(0), u32(0), u32(0), u32(TIMESCALE), u32(total), u32(0x10000), u16(0x100), u16(0), u32(0), u32(0), matrix, new Uint8Array(24), u32(2));
    const tkhd = box("tkhd", u32(3), u32(0), u32(0), u32(1), u32(0), u32(total), u32(0), u32(0), u16(0), u16(0), u16(0), u16(0), matrix, u32(width * 65536), u32(height * 65536));
    const mdhd = box("mdhd", u32(0), u32(0), u32(0), u32(TIMESCALE), u32(total), u16(0x55c4), u16(0));
    const hdlr = box("hdlr", u32(0), u32(0), text("vide"), new Uint8Array(12), text("VideoHandler"), [0]);
    const vmhd = box("vmhd", u32(1), new Uint8Array(8));
    const dinf = box("dinf", box("dref", u32(0), u32(1), box("url ", u32(1))));
    const avcC = box("avcC", description);
    const colr = box("colr", text("nclx"), u16(1), u16(1), u16(1), [0]);
    const avc1 = box(
      "avc1",
      new Uint8Array(6), u16(1), new Uint8Array(16), u16(width), u16(height), u32(0x480000), u32(0x480000), u32(0), u16(1),
      new Uint8Array(32), u16(24), u16(0xffff), avcC, colr,
    );
    const stsd = box("stsd", u32(0), u32(1), avc1);
    const stts = box("stts", u32(0), u32(1), u32(count), u32(delta));
    const keys = [];
    samples.forEach((s, i) => s.key && keys.push(i + 1));
    const stss = box("stss", u32(0), u32(keys.length), keys.flatMap(u32));
    const stsc = box("stsc", u32(0), u32(1), u32(1), u32(count), u32(1));
    const sizes = new Uint8Array(count * 4);
    let dataSize = 0;
    samples.forEach((s, i) => {
      sizes.set(u32(s.data.length), i * 4);
      dataSize += s.data.length;
    });
    const stsz = box("stsz", u32(0), u32(0), u32(count), sizes);

    const build = (offset) => {
      const stco = box("stco", u32(0), u32(1), u32(offset));
      const stbl = box("stbl", stsd, stts, stss, stsc, stsz, stco);
      const minf = box("minf", vmhd, dinf, stbl);
      const mdia = box("mdia", mdhd, hdlr, minf);
      const trak = box("trak", tkhd, mdia);
      return box("moov", mvhd, trak);
    };
    // The index goes first so players can start without reading to the end.
    const size = build(0).length;
    const moov = build(ftyp.length + size + 8);
    const head = new Uint8Array(8);
    head.set(u32(dataSize + 8), 0);
    head.set(text("mdat"), 4);
    return new Blob([ftyp, moov, head, ...samples.map((s) => s.data)], { type: "video/mp4" });
  }

  // ── Fallback: record the canvas in real time ─────────────────────
  function recorderType() {
    if (typeof MediaRecorder === "undefined") return "";
    return ["video/mp4;codecs=avc1", "video/mp4"].find((t) => MediaRecorder.isTypeSupported(t)) || "";
  }

  async function recordFallback({ width, height, fps, frames, draw, onProgress }) {
    const type = recorderType();
    if (!type) throw new Error("This browser cannot make MP4 files.");
    const stage = CL.toolkit.canvas(width, height);
    const ctx = stage.getContext("2d");
    const stream = stage.captureStream(fps);
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: Math.round(width * height * fps * 0.14) });
    const parts = [];
    recorder.ondataavailable = (event) => event.data.size && parts.push(event.data);
    const done = new Promise((resolve) => (recorder.onstop = resolve));
    recorder.start();
    const started = performance.now();
    for (let i = 0; i < frames; i += 1) {
      ctx.drawImage(await draw(i), 0, 0, width, height);
      onProgress?.((i + 1) / frames);
      const wait = started + ((i + 1) * 1000) / fps - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    }
    recorder.stop();
    await done;
    stream.getTracks().forEach((track) => track.stop());
    return new Blob(parts, { type: "video/mp4" });
  }
})(window.CL = window.CL || {});
