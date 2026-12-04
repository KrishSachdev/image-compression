// Timelapse: several photos become one MP4. Photos are put in date order on
// their own; a few settings control the speed and the frame.
(function (CL) {
  "use strict";

  const T = CL.toolkit;
  const FPS = 30;

  const RATIOS = { original: 0, "16:9": 16 / 9, "9:16": 9 / 16, "1:1": 1, "4:5": 4 / 5 };

  // EXIF date taken, read straight from the JPEG header.
  async function dateTaken(file) {
    try {
      if (file.type !== "image/jpeg") return file.lastModified;
      const bytes = new Uint8Array(await file.slice(0, 131072).arrayBuffer());
      const text = new TextDecoder("latin1").decode(bytes);
      const hit = /(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(text);
      if (!hit) return file.lastModified;
      const [, y, mo, d, h, mi, s] = hit.map(Number);
      return new Date(y, mo - 1, d, h, mi, s).getTime();
    } catch {
      return file.lastModified;
    }
  }

  function create(view) {
    view.innerHTML = `
      <div class="tool-layout">
        <section class="panel tool-stage" aria-labelledby="tlTitle">
          <div class="panel-head">
            <h2 id="tlTitle">Timelapse</h2>
            <div class="tool-head-actions">
              <button type="button" class="ghost-button" data-act="play" disabled>Play</button>
              <button type="button" class="ghost-button" data-act="add">${T.icon(T.icons.plus, 16)}<span>Add photos</span></button>
              <button type="button" class="ghost-button" data-act="clear" disabled>Clear</button>
            </div>
          </div>
          <div class="fx-view tl-view" data-slot="view"><canvas class="fx-canvas" hidden></canvas></div>
          <div class="tl-scrub" data-slot="scrub" hidden>
            <input type="range" min="0" max="0" value="0" aria-label="Frame" />
            <output></output>
          </div>
          <div class="tl-list" data-slot="list" hidden></div>
        </section>
        <section class="panel tool-controls" aria-label="Timelapse settings">
          <div class="field-stack" data-slot="controls"></div>
        </section>
      </div>`;

    const q = (s) => view.querySelector(s);
    const viewBox = q('[data-slot="view"]');
    const canvas = q(".fx-canvas");
    const scrubBox = q('[data-slot="scrub"]');
    const scrub = scrubBox.querySelector("input");
    const scrubOut = scrubBox.querySelector("output");
    const listBox = q('[data-slot="list"]');
    const controls = q('[data-slot="controls"]');
    const playButton = q('[data-act="play"]');
    const clearButton = q('[data-act="clear"]');

    const speed = T.el(`
      <label class="field range-field">
        <span class="field-label"><strong>Speed</strong><output></output></span>
        <input type="range" min="1" max="30" step="1" value="12" aria-label="Photos per second" />
      </label>`);
    const speedInput = speed.querySelector("input");
    const shape = T.segmented("tl-shape", [
      { value: "original", label: "Photo" },
      { value: "16:9", label: "16:9" },
      { value: "9:16", label: "9:16" },
      { value: "1:1", label: "1:1" },
      { value: "4:5", label: "4:5" },
    ], "original", "Frame shape");
    const shapeField = T.el('<div class="field"><div class="field-label"><strong>Frame shape</strong></div></div>');
    shapeField.appendChild(shape);
    const fit = T.segmented("tl-fit", [
      { value: "cover", label: "Fill the frame" },
      { value: "contain", label: "Show whole photo" },
    ], "cover", "Fit");
    const fitField = T.el('<div class="field"><div class="field-label"><strong>Fit</strong></div></div>');
    fitField.appendChild(fit);
    const quality = T.segmented("tl-size", [
      { value: "720", label: "720p" },
      { value: "1080", label: "1080p" },
      { value: "1440", label: "1440p" },
      { value: "2160", label: "4K" },
    ], "1080", "Video size");
    const qualityField = T.el('<div class="field"><div class="field-label"><strong>Video size</strong></div></div>');
    qualityField.appendChild(quality);
    const blendField = T.el('<label class="fx-check"><input type="checkbox" checked /><span>Smooth blend between photos</span></label>');
    const steadyField = T.el('<label class="fx-check"><input type="checkbox" checked /><span>Steady brightness (less flicker)</span></label>');
    const orderField = T.el(`
      <div class="field">
        <div class="field-label"><strong>Order</strong></div>
        <div class="tl-order">
          <button type="button" class="ghost-button" data-order="date">Date taken</button>
          <button type="button" class="ghost-button" data-order="name">File name</button>
          <button type="button" class="ghost-button" data-order="flip">Reverse</button>
        </div>
      </div>`);
    const summary = T.el('<p class="tool-summary" aria-live="polite"></p>');
    const actions = T.outputActions({
      downloadLabel: "Download MP4",
      onDownload: download,
      onShare: () => makeVideo().then((file) => file && T.share([file], "Timelapse")),
    });
    controls.append(speed, shapeField, fitField, qualityField, blendField, steadyField, orderField, summary, actions);

    const drop = T.dropzone({ multiple: true, title: "Add photos for a timelapse", hint: "Drop several here, tap to choose, or paste.", onFiles: addFiles });
    const list = T.imageList({
      label: "Timelapse photos",
      reorder: true,
      figure: (item) => `<img class="stitch-thumb" src="${item.thumb}" alt="" />`,
      onChange: () => {
        gains = null;
        refresh();
      },
    });
    listBox.appendChild(list.el);

    let playing = false;
    let frame = 0;
    let gains = null;
    let working = false;

    const settings = () => ({
      perSecond: Number(speedInput.value),
      shape: shape.value(),
      fit: fit.value(),
      size: Number(quality.value()),
      blend: blendField.querySelector("input").checked,
      steady: steadyField.querySelector("input").checked,
    });

    // Output size: the short side matches 720/1080/…, even numbers only.
    function outputSize(s, limit) {
      const first = list.items[0];
      const ratio = RATIOS[s.shape] || first.width / first.height;
      const short = limit || s.size;
      let width = ratio >= 1 ? short * ratio : short;
      let height = ratio >= 1 ? short : short / ratio;
      if (!RATIOS[s.shape]) {
        const k = Math.min(1, Math.max(first.width, first.height) / Math.max(width, height));
        width *= k;
        height *= k;
      }
      return { width: Math.round(width / 2) * 2, height: Math.round(height / 2) * 2 };
    }

    const framesPerPhoto = (s) => Math.max(1, Math.round(FPS / s.perSecond));
    const totalFrames = (s) => list.items.length * framesPerPhoto(s);

    // Each photo's average brightness, so a cloud passing doesn't flicker.
    function brightnessGains() {
      if (gains) return gains;
      const values = list.items.map((item) => {
        const small = CL.fx.shrink(item.image, 32, 32);
        let sum = 0;
        for (let i = 0; i < small.data.length; i += 4) sum += small.data[i] * 0.2126 + small.data[i + 1] * 0.7152 + small.data[i + 2] * 0.0722;
        return sum / (small.data.length / 4) || 1;
      });
      gains = values.map((value, i) => {
        let sum = 0;
        let n = 0;
        for (let k = Math.max(0, i - 6); k <= Math.min(values.length - 1, i + 6); k += 1) {
          sum += values[k];
          n += 1;
        }
        return CL.clamp(sum / n / value, 0.6, 1.6);
      });
      return gains;
    }

    function drawPhoto(ctx, item, width, height, s, alpha, gain) {
      const mode = s.fit === "cover" ? Math.max : Math.min;
      const k = mode(width / item.width, height / item.height);
      const dw = item.width * k;
      const dh = item.height * k;
      const x = (width - dw) / 2;
      const y = (height - dh) / 2;
      ctx.globalAlpha = alpha;
      ctx.drawImage(item.image, x, y, dw, dh);
      ctx.globalAlpha = 1;
      if (gain && Math.abs(gain - 1) > 0.01) {
        // Brighten or darken with a layer: cheap, and fine for small changes.
        ctx.save();
        ctx.globalAlpha = alpha;
        if (gain > 1) {
          ctx.globalCompositeOperation = "soft-light";
          ctx.fillStyle = "#fff";
          ctx.globalAlpha = alpha * Math.min(1, (gain - 1) * 1.6);
        } else {
          ctx.globalCompositeOperation = "multiply";
          const g = Math.round(gain * 255);
          ctx.fillStyle = `rgb(${g},${g},${g})`;
        }
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    }

    function drawFrame(target, index, s) {
      const ctx = target.getContext("2d");
      const { width, height } = target;
      const per = framesPerPhoto(s);
      const count = list.items.length;
      const at = Math.floor(index / per);
      const part = (index % per) / per;
      const steady = s.steady ? brightnessGains() : null;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, width, height);
      ctx.imageSmoothingQuality = "high";
      drawPhoto(ctx, list.items[Math.min(count - 1, at)], width, height, s, 1, steady?.[at]);
      if (s.blend && per > 1 && at + 1 < count && part > 0) {
        drawPhoto(ctx, list.items[at + 1], width, height, s, part, steady?.[at + 1]);
      }
    }

    function previewFrame() {
      if (!list.items.length) return;
      const s = settings();
      const size = outputSize(s, 540);
      if (canvas.width !== size.width || canvas.height !== size.height) {
        canvas.width = size.width;
        canvas.height = size.height;
      }
      drawFrame(canvas, frame, s);
      scrub.value = String(frame);
      scrubOut.value = `${(frame / FPS).toFixed(1)} s`;
    }

    let last = 0;
    function loop(time) {
      if (!playing) return;
      if (time - last >= 1000 / FPS) {
        last = time;
        frame = (frame + 1) % Math.max(1, totalFrames(settings()));
        previewFrame();
      }
      requestAnimationFrame(loop);
    }

    function setPlaying(on) {
      playing = on;
      playButton.textContent = on ? "Pause" : "Play";
      if (on) requestAnimationFrame(loop);
    }

    function refresh() {
      const count = list.items.length;
      const s = settings();
      const has = count > 0;
      if (has && drop.isConnected) drop.remove();
      if (!has && !drop.isConnected) viewBox.appendChild(drop);
      canvas.hidden = !has;
      scrubBox.hidden = count < 2;
      listBox.hidden = !has;
      clearButton.disabled = !has;
      playButton.disabled = count < 2;
      speed.querySelector("output").value = `${s.perSecond} photos a second`;
      const total = has ? totalFrames(s) : 0;
      scrub.max = String(Math.max(0, total - 1));
      frame = Math.min(frame, Math.max(0, total - 1));
      actions.setEnabled(count >= 2 && !working, { shareable: T.canShare([{ blob: new Blob([], { type: "video/mp4" }), name: "a.mp4" }]) });
      if (has) {
        const out = outputSize(s);
        summary.textContent = `${count} ${count === 1 ? "photo" : "photos"} · ${(total / FPS).toFixed(1)} s · ${out.width} × ${out.height}`;
        previewFrame();
      } else summary.textContent = "";
    }

    async function sortByDate() {
      const stamps = new Map();
      for (const item of list.items) stamps.set(item.id, await dateTaken(item.file));
      list.items.sort((a, b) => stamps.get(a.id) - stamps.get(b.id));
      list.render();
      gains = null;
    }

    async function addFiles(files) {
      const items = await T.loadItems(files);
      if (!items.length) return;
      list.add(items);
      await sortByDate();
      refresh();
      if (list.items.length > 1 && !playing) setPlaying(true);
    }

    async function makeVideo() {
      const s = settings();
      const size = outputSize(s);
      const frames = totalFrames(s);
      const stage = T.canvas(size.width, size.height);
      const blob = await CL.mp4.encode({
        width: size.width,
        height: size.height,
        fps: FPS,
        frames,
        draw: async (i) => {
          if (i % 4 === 0) await new Promise((r) => setTimeout(r));
          drawFrame(stage, i, s);
          return stage;
        },
        onProgress: (p) => actions.setLabel(`Making the video: ${Math.round(p * 100)}%`),
      });
      return { blob, name: "timelapse.mp4" };
    }

    async function download() {
      if (working) return;
      working = true;
      setPlaying(false);
      actions.setEnabled(false);
      try {
        const file = await makeVideo();
        T.download(file.blob, file.name);
      } catch (error) {
        console.error(error);
        CL.toast(error.message);
      } finally {
        working = false;
        actions.setLabel("Download MP4");
        refresh();
      }
    }

    controls.addEventListener("input", refresh);
    controls.addEventListener("change", refresh);
    orderField.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-order]");
      if (!button) return;
      if (button.dataset.order === "date") await sortByDate();
      else if (button.dataset.order === "name") list.sortByName();
      else {
        list.items.reverse();
        list.render();
        gains = null;
      }
      refresh();
    });
    playButton.addEventListener("click", () => setPlaying(!playing));
    scrub.addEventListener("input", () => {
      setPlaying(false);
      frame = Number(scrub.value);
      previewFrame();
    });
    q('[data-act="add"]').addEventListener("click", () => T.pickFiles({ multiple: true }, addFiles));
    clearButton.addEventListener("click", () => {
      setPlaying(false);
      frame = 0;
      gains = null;
      list.clear();
    });

    refresh();
    return { addFiles, makeVideo, settings, list, onShow: refresh };
  }

  T.register({
    id: "timelapse",
    name: "Timelapse",
    short: "Timelapse",
    blurb: "Turn several photos into an MP4: date order, speed, frame shape, smooth blend and steady brightness.",
    tags: ["MP4"],
    group: "combine",
    icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    create,
  });
})(window.CL = window.CL || {});
