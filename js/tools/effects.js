// Effects: every photo effect in one place. List on the left, live preview in
// the middle, settings and saving on the right. A photo can also be saved as a
// short moving clip when the effect moves.
(function (CL) {
  "use strict";

  const T = CL.toolkit;
  const F = CL.fx;

  const PREVIEW = 1000; // long side of the still preview
  const PLAYING = 640; // long side while it plays

  function longSide(item, limit) {
    const k = Math.min(1, limit / Math.max(item.width, item.height));
    return { width: Math.max(2, Math.round(item.width * k)), height: Math.max(2, Math.round(item.height * k)) };
  }

  function create(view) {
    view.innerHTML = `
      <div class="fx-layout">
        <section class="panel fx-list" aria-label="Choose an effect"><div class="fx-groups" data-slot="list"></div></section>
        <section class="panel fx-stage" aria-labelledby="fxTitle">
          <div class="panel-head">
            <h2 id="fxTitle">Effects</h2>
            <div class="tool-head-actions">
              <button type="button" class="ghost-button" data-act="play" hidden>Play</button>
              <button type="button" class="ghost-button" data-act="before" hidden>Hold for original</button>
              <button type="button" class="ghost-button" data-act="add">${T.icon(T.icons.plus, 16)}<span>Add photos</span></button>
              <button type="button" class="ghost-button" data-act="clear" disabled>Clear</button>
            </div>
          </div>
          <div class="fx-view" data-slot="view"><canvas class="fx-canvas" hidden></canvas><div class="fx-status" hidden aria-live="polite"></div></div>
          <div class="fx-strip" data-slot="strip" hidden></div>
        </section>
        <section class="panel tool-controls fx-controls" aria-label="Effect settings">
          <div class="fx-settings" data-slot="settings"></div>
          <div class="tool-actions" data-slot="save"></div>
        </section>
      </div>`;

    const q = (sel) => view.querySelector(sel);
    const listBox = q('[data-slot="list"]');
    const viewBox = q('[data-slot="view"]');
    const canvas = q(".fx-canvas");
    const status = q(".fx-status");
    const strip = q('[data-slot="strip"]');
    const settingsBox = q('[data-slot="settings"]');
    const saveBox = q('[data-slot="save"]');
    const title = q("#fxTitle");
    const playButton = q('[data-act="play"]');
    const beforeButton = q('[data-act="before"]');
    const clearButton = q('[data-act="clear"]');

    const state = {
      items: [],
      active: null,
      def: F.byId.get("datamosh"),
      params: {},
      pre: { brightness: 0, contrast: 0, saturation: 0 },
      finish: { bloom: 0, grain: 0, chromatic: 0, scanlines: 0, vignette: 0, curve: 0 },
      seed: 1,
      playing: false,
      started: 0,
      holdT: 0,
      showOriginal: false,
      brush: "off",
      brushSize: 40,
      saveSize: "full",
      clipFormat: "mp4",
      clipSeconds: 5,
      busy: false,
    };

    const paramsFor = (def) => (state.params[def.id] = state.params[def.id] || F.defaults(def));

    // ── Effect list ────────────────────────────────────────────────
    listBox.innerHTML = F.GROUPS.map((g) => {
      const rows = F.list.filter((d) => d.group === g.id);
      return `<div class="fx-group"><h3>${T.escape(g.label)}</h3><div class="fx-rows">${rows
        .map((d) => `<button type="button" class="fx-row" data-fx="${d.id}"><i></i><span>${T.escape(d.name)}</span></button>`)
        .join("")}</div></div>`;
    }).join("") + `<div class="fx-group"><h3>Live 3D</h3><div class="fx-rows"><a class="fx-row" href="#dots"><i></i><span>Dot picture</span></a></div></div>`;

    function markList() {
      listBox.querySelectorAll(".fx-row").forEach((row) => {
        const on = row.dataset.fx === state.def.id;
        row.classList.toggle("is-on", on);
        row.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }

    listBox.addEventListener("click", (event) => {
      const row = event.target.closest(".fx-row");
      if (!row) return;
      pick(row.dataset.fx);
    });

    function pick(id) {
      const def = F.byId.get(id);
      if (!def) return;
      state.def = def;
      markList();
      buildSettings();
      needs();
      schedule();
    }

    // ── Settings panel ─────────────────────────────────────────────
    function control(item, value, onChange) {
      if (item.options) {
        const field = T.el(`
          <label class="field fx-field">
            <span class="field-label"><strong>${T.escape(item.label)}</strong></span>
            <select class="text-input" aria-label="${T.escape(item.label)}">${item.options.map(([v, l]) => `<option value="${T.escape(v)}">${T.escape(l)}</option>`).join("")}</select>
          </label>`);
        const select = field.querySelector("select");
        select.value = value;
        select.addEventListener("change", () => onChange(select.value));
        return field;
      }
      if (item.type === "color") {
        const field = T.el(`
          <label class="fx-colour"><span>${T.escape(item.label)}</span><input type="color" value="${T.escape(value)}" aria-label="${T.escape(item.label)}" /></label>`);
        const input = field.querySelector("input");
        input.addEventListener("input", () => onChange(input.value));
        return field;
      }
      if (item.type === "toggle") {
        const field = T.el(`<label class="fx-check"><input type="checkbox" ${value ? "checked" : ""} /><span>${T.escape(item.label)}</span></label>`);
        const input = field.querySelector("input");
        input.addEventListener("change", () => onChange(input.checked));
        return field;
      }
      if (item.type === "text") {
        const field = T.el(`
          <label class="field fx-field">
            <span class="field-label"><strong>${T.escape(item.label)}</strong></span>
            <input type="text" class="text-input" maxlength="60" aria-label="${T.escape(item.label)}" />
          </label>`);
        const input = field.querySelector("input");
        input.value = value;
        input.addEventListener("input", () => onChange(input.value));
        return field;
      }
      const unit = item.unit || "";
      const field = T.el(`
        <label class="field range-field fx-field">
          <span class="field-label"><strong>${T.escape(item.label)}</strong><output>${value}${unit}</output></span>
          <input type="range" min="${item.min}" max="${item.max}" step="${item.step || 1}" value="${value}" aria-label="${T.escape(item.label)}" />
        </label>`);
      const input = field.querySelector("input");
      const output = field.querySelector("output");
      input.addEventListener("input", () => {
        output.value = `${input.value}${unit}`;
        onChange(Number(input.value));
      });
      return field;
    }

    function fold(label, items, values) {
      const box = T.el(`<details class="fx-fold"><summary>${T.escape(label)}</summary><div class="fx-fold-body"></div></details>`);
      const body = box.querySelector(".fx-fold-body");
      for (const item of items) {
        body.appendChild(control(item, values[item.k], (v) => {
          values[item.k] = v;
          if (values === state.pre) invalidate();
          schedule();
        }));
      }
      return box;
    }

    function buildSettings() {
      const { def } = state;
      const params = paramsFor(def);
      settingsBox.textContent = "";
      const head = T.el(`
        <div class="fx-head">
          <h2>${T.escape(def.name)}</h2>
          <div class="fx-head-actions">
            <button type="button" class="link-button" data-act="shuffle">Shuffle</button>
            <button type="button" class="link-button" data-act="reset">Reset</button>
          </div>
        </div>`);
      settingsBox.appendChild(head);
      head.querySelector('[data-act="shuffle"]').addEventListener("click", () => {
        state.seed = 1 + Math.floor(Math.random() * 9999);
        schedule();
      });
      head.querySelector('[data-act="reset"]').addEventListener("click", () => {
        state.params[def.id] = F.defaults(def);
        buildSettings();
        needs();
        schedule();
      });

      if (def.needs === "person" || def.usesPerson) settingsBox.appendChild(personTools());

      const stack = T.el('<div class="fx-params"></div>');
      for (const item of def.params || []) {
        stack.appendChild(control(item, params[item.k], (v) => {
          params[item.k] = v;
          if (item.k === "cut") needs();
          schedule();
        }));
      }
      settingsBox.appendChild(stack);

      settingsBox.appendChild(fold("Photo", [
        { k: "brightness", label: "Brightness", min: -50, max: 50, v: 0 },
        { k: "contrast", label: "Contrast", min: -50, max: 80, v: 0 },
        { k: "saturation", label: "Saturation", min: -100, max: 100, v: 0 },
      ], state.pre));
      settingsBox.appendChild(fold("Finish", [
        { k: "bloom", label: "Bloom", min: 0, max: 100, v: 0 },
        { k: "grain", label: "Grain", min: 0, max: 100, v: 0 },
        { k: "chromatic", label: "Colour fringe", min: 0, max: 100, v: 0 },
        { k: "scanlines", label: "Scan lines", min: 0, max: 100, v: 0 },
        { k: "vignette", label: "Dark corners", min: 0, max: 100, v: 0 },
        { k: "curve", label: "Tube curve", min: 0, max: 100, v: 0 },
      ], state.finish));
      buildSave();
      playButton.hidden = !def.motion || !state.active;
      if (!def.motion && state.playing) stop();
    }

    // ── Person tools (find + touch-up brush) ───────────────────────
    function personTools() {
      const box = T.el(`
        <div class="fx-person">
          <div class="fx-person-row">
            <button type="button" class="ghost-button" data-act="find">Find person</button>
            <div class="fx-brushes" role="group" aria-label="Touch-up brush">
              <button type="button" class="ghost-button" data-brush="add">Paint in</button>
              <button type="button" class="ghost-button" data-brush="erase">Paint out</button>
            </div>
          </div>
          <label class="field range-field fx-field" data-role="size" hidden>
            <span class="field-label"><strong>Brush size</strong><output>${state.brushSize}</output></span>
            <input type="range" min="5" max="150" value="${state.brushSize}" aria-label="Brush size" />
          </label>
        </div>`);
      box.querySelector('[data-act="find"]').addEventListener("click", () => {
        if (state.active) state.active.mask = null;
        needs();
      });
      const size = box.querySelector('[data-role="size"]');
      const sync = () => {
        box.querySelectorAll("[data-brush]").forEach((b) => b.classList.toggle("is-on", b.dataset.brush === state.brush));
        size.hidden = state.brush === "off";
        canvas.classList.toggle("is-painting", state.brush !== "off");
      };
      box.querySelectorAll("[data-brush]").forEach((b) => {
        b.addEventListener("click", () => {
          state.brush = state.brush === b.dataset.brush ? "off" : b.dataset.brush;
          sync();
        });
      });
      size.querySelector("input").addEventListener("input", (event) => {
        state.brushSize = Number(event.target.value);
        size.querySelector("output").value = event.target.value;
      });
      sync();
      return box;
    }

    function paint(event) {
      const item = state.active;
      if (!item?.mask) return;
      const rect = canvas.getBoundingClientRect();
      const mask = item.mask;
      const x = ((event.clientX - rect.left) / rect.width) * mask.width;
      const y = ((event.clientY - rect.top) / rect.height) * mask.height;
      const r = (state.brushSize / 1000) * Math.min(mask.width, mask.height);
      const add = state.brush === "add";
      const x0 = Math.max(0, Math.floor(x - r));
      const x1 = Math.min(mask.width - 1, Math.ceil(x + r));
      const y0 = Math.max(0, Math.floor(y - r));
      const y1 = Math.min(mask.height - 1, Math.ceil(y + r));
      for (let yy = y0; yy <= y1; yy += 1) {
        for (let xx = x0; xx <= x1; xx += 1) {
          const d = Math.hypot(xx - x, yy - y) / r;
          if (d >= 1) continue;
          const hit = F.smooth(1, 0.7, d) * 255;
          const i = yy * mask.width + xx;
          mask.data[i] = add ? Math.max(mask.data[i], hit) : Math.min(mask.data[i], 255 - hit);
        }
      }
      mask.stamp = (mask.stamp || 0) + 1;
      schedule();
    }

    let painting = false;
    canvas.addEventListener("pointerdown", (event) => {
      if (state.brush === "off") return;
      painting = true;
      canvas.setPointerCapture?.(event.pointerId);
      paint(event);
      event.preventDefault();
    });
    canvas.addEventListener("pointermove", (event) => painting && paint(event));
    const endPaint = () => (painting = false);
    canvas.addEventListener("pointerup", endPaint);
    canvas.addEventListener("pointercancel", endPaint);

    // ── AI helpers an effect may need ──────────────────────────────
    function say(text) {
      status.textContent = text || "";
      status.hidden = !text;
    }

    async function findMask(item) {
      try {
        const mask = await CL.person.find(item.image, item.width, item.height, say);
        item.mask = mask;
        if (!mask.found) CL.toast("No person found. Use Paint in to mark them.");
      } catch (error) {
        const width = 512;
        const height = Math.max(2, Math.round((width * item.height) / item.width));
        item.mask = { width, height, data: new Uint8ClampedArray(width * height), found: false };
        CL.toast("The person finder could not start here. Use Paint in to mark the person.");
        console.warn(error);
      } finally {
        item.maskJob = null;
        say("");
        invalidate(item);
        schedule();
      }
    }

    function needs(item = state.active, def = state.def) {
      if (!item) return Promise.resolve();
      const jobs = [];
      const wantPerson = def.needs === "person" || (def.usesPerson && paramsFor(def).cut);
      if (wantPerson && !item.mask) jobs.push(item.maskJob || (item.maskJob = findMask(item)));
      return Promise.all(jobs);
    }

    // ── Rendering ──────────────────────────────────────────────────
    const bases = new Map();
    function invalidate(item) {
      if (!item) bases.clear();
      else for (const key of bases.keys()) if (key.startsWith(`${item.id}:`)) bases.delete(key);
    }

    function baseFor(item, size) {
      const key = `${item.id}:${size.width}x${size.height}`;
      let base = bases.get(key);
      if (!base) {
        if (bases.size > 3) bases.delete(bases.keys().next().value);
        base = F.prepare({ source: item.image, width: size.width, height: size.height, pre: state.pre, mask: item.mask });
        bases.set(key, base);
      }
      base.mask = item.mask || null;
      return base;
    }

    const anyFinish = () => (Object.values(state.finish).some((v) => v > 0) ? state.finish : null);

    function now() {
      return state.playing ? (performance.now() - state.started) / 1000 : state.holdT;
    }

    function paintStage(source) {
      if (canvas.width !== source.width || canvas.height !== source.height) {
        canvas.width = source.width;
        canvas.height = source.height;
      }
      canvas.getContext("2d").drawImage(source, 0, 0);
    }

    let scratch = null;
    function renderNow() {
      const item = state.active;
      if (!item) return;
      const size = longSide(item, state.playing ? PLAYING : PREVIEW);
      const base = baseFor(item, size);
      if (state.showOriginal) {
        paintStage(base.src);
        return;
      }
      try {
        scratch = F.render(state.def, base, paramsFor(state.def), { t: now(), seed: state.seed, finish: anyFinish(), out: scratch });
        paintStage(scratch);
      } catch (error) {
        console.error(error);
        CL.toast(`${state.def.name}: ${error.message}`);
        stop();
      }
    }

    let pending = 0;
    function schedule() {
      if (state.playing || pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        renderNow();
      });
    }

    function tick() {
      if (!state.playing) return;
      if (document.visibilityState !== "hidden" && !view.hidden) renderNow();
      requestAnimationFrame(tick);
    }

    function play() {
      state.playing = true;
      state.started = performance.now() - state.holdT * 1000;
      playButton.textContent = "Pause";
      requestAnimationFrame(tick);
    }

    function stop() {
      if (state.playing) state.holdT = (performance.now() - state.started) / 1000;
      state.playing = false;
      playButton.textContent = "Play";
      schedule();
    }

    playButton.addEventListener("click", () => (state.playing ? stop() : play()));
    const hold = (on) => {
      state.showOriginal = on;
      if (!state.playing) schedule();
    };
    beforeButton.addEventListener("pointerdown", () => hold(true));
    ["pointerup", "pointerleave", "pointercancel"].forEach((name) => beforeButton.addEventListener(name, () => hold(false)));

    // ── Saving ─────────────────────────────────────────────────────
    const format = T.formatField("fx", { initial: "image/png" });

    function buildSave() {
      saveBox.textContent = "";
      const count = state.items.length;
      const label = count > 1 ? `Download all ${count} (.zip)` : "Download image";
      const size = T.el(`
        <label class="field fx-field">
          <span class="field-label"><strong>Size</strong></span>
          <select class="text-input" aria-label="Download size">
            <option value="full">Full size</option><option value="2048">2048 px long side</option><option value="1080">1080 px long side</option>
          </select>
        </label>`);
      const sizeSelect = size.querySelector("select");
      sizeSelect.value = state.saveSize;
      sizeSelect.addEventListener("change", () => (state.saveSize = sizeSelect.value));
      const row = T.el('<div class="fx-save-row"></div>');
      row.append(format, size);
      const main = T.el(`<button type="button" class="primary-button" data-act="save" ${state.active ? "" : "disabled"}>${T.icon(T.icons.download)}<span>${T.escape(label)}</span></button>`);
      main.addEventListener("click", saveImages);
      saveBox.append(row, main);
      if (state.def.motion) {
        const clip = T.el(`
          <div class="fx-clip">
            <select class="text-input" aria-label="Clip length">
              <option value="3">3 s</option><option value="5">5 s</option><option value="8">8 s</option>
            </select>
            <select class="text-input" aria-label="Clip type"><option value="mp4">MP4</option><option value="gif">GIF</option></select>
            <button type="button" class="ghost-button" data-act="clip" ${state.active ? "" : "disabled"}><span>Save clip</span></button>
          </div>`);
        const [len, kind] = clip.querySelectorAll("select");
        len.value = String(state.clipSeconds);
        kind.value = state.clipFormat;
        len.addEventListener("change", () => (state.clipSeconds = Number(len.value)));
        kind.addEventListener("change", () => (state.clipFormat = kind.value));
        clip.querySelector("button").addEventListener("click", saveClip);
        saveBox.appendChild(clip);
      }
      if (state.def.text) {
        const txt = T.el(`<button type="button" class="ghost-button" ${state.active ? "" : "disabled"}><span>Save as text (.txt)</span></button>`);
        txt.addEventListener("click", saveText);
        saveBox.appendChild(txt);
      }
    }

    function fullSize(item) {
      const scale = T.fitScale(item.width, item.height);
      const limit = state.saveSize === "full" ? Math.max(item.width, item.height) * scale : Number(state.saveSize);
      return longSide(item, limit);
    }

    async function renderFull(item) {
      const base = F.prepare({ source: item.image, ...fullSize(item), pre: state.pre, mask: item.mask });
      return F.render(state.def, base, paramsFor(state.def), { t: state.holdT, seed: state.seed, finish: anyFinish() });
    }

    async function outputs() {
      const out = [];
      const used = new Set();
      for (const item of state.items) {
        await needs(item);
        const fmt = format.get(item.file.type);
        const blob = await T.encode(await renderFull(item), fmt);
        let name = `${T.baseName(item.file.name)}-${state.def.id}.${fmt.ext}`;
        for (let n = 2; used.has(name); n += 1) name = `${T.baseName(item.file.name)}-${state.def.id}-${n}.${fmt.ext}`;
        used.add(name);
        out.push({ blob, name });
      }
      return out;
    }

    async function busy(work) {
      if (state.busy) return;
      state.busy = true;
      const buttons = saveBox.querySelectorAll("button");
      buttons.forEach((b) => (b.disabled = true));
      try {
        await work();
      } catch (error) {
        console.error(error);
        CL.toast(error.message || "That did not work.");
      } finally {
        state.busy = false;
        say("");
        buildSave();
      }
    }

    function saveImages() {
      return busy(async () => {
        say("Saving…");
        await new Promise((r) => setTimeout(r, 20));
        const files = await outputs();
        if (files.length === 1) T.download(files[0].blob, files[0].name);
        else if (files.length > 1) await T.zip(files, `${state.def.id}-photos.zip`);
      });
    }

    function saveText() {
      const item = state.active;
      if (!item) return;
      const base = baseFor(item, longSide(item, PREVIEW));
      const c = Object.create(base);
      c.p = paramsFor(state.def);
      const blob = new Blob([state.def.text(c)], { type: "text/plain" });
      T.download(blob, `${T.baseName(item.file.name)}-${state.def.id}.txt`);
    }

    async function clipFrames(item, limit, fps) {
      const size = longSide(item, limit);
      size.width -= size.width % 2;
      size.height -= size.height % 2;
      const base = F.prepare({ source: item.image, ...size, pre: state.pre, mask: item.mask });
      const params = paramsFor(state.def);
      const finish = anyFinish();
      let out = null;
      return {
        size,
        frames: state.clipSeconds * fps,
        draw(i) {
          out = F.render(state.def, base, params, { t: 0.001 + i / fps, seed: state.seed, finish, out });
          return out;
        },
      };
    }

    function saveClip() {
      const item = state.active;
      if (!item) return;
      const wasPlaying = state.playing;
      if (wasPlaying) stop();
      return busy(async () => {
        const name = `${T.baseName(item.file.name)}-${state.def.id}`;
        const onProgress = (p) => say(`Making the clip: ${Math.round(p * 100)}%`);
        if (state.clipFormat === "gif") {
          const fps = 12;
          const clip = await clipFrames(item, 480, fps);
          const frames = [];
          for (let i = 0; i < clip.frames; i += 1) {
            const frame = clip.draw(i);
            const flat = T.canvas(frame.width, frame.height);
            flat.getContext("2d").drawImage(frame, 0, 0);
            frames.push({ rgba: flat.getContext("2d").getImageData(0, 0, frame.width, frame.height).data, delayCs: Math.round(100 / fps) });
            onProgress((i + 1) / clip.frames);
            if (i % 4 === 0) await new Promise((r) => setTimeout(r));
          }
          const blob = CL.gif.encode({ width: clip.size.width, height: clip.size.height, frames, loop: true });
          T.download(blob, `${name}.gif`);
          return;
        }
        const fps = 30;
        const clip = await clipFrames(item, 1080, fps);
        const blob = await CL.mp4.encode({
          width: clip.size.width,
          height: clip.size.height,
          fps,
          frames: clip.frames,
          draw: async (i) => {
            if (i % 3 === 0) await new Promise((r) => setTimeout(r));
            return clip.draw(i);
          },
          onProgress,
        });
        T.download(blob, `${name}.mp4`);
      });
    }

    // ── Photos ─────────────────────────────────────────────────────
    const drop = T.dropzone({ multiple: true, title: "Add a photo", hint: "Drop one or several here, tap to choose, or paste.", onFiles: addFiles });

    function renderStrip() {
      strip.hidden = state.items.length < 2;
      strip.innerHTML = state.items
        .map((item) => `<button type="button" class="fx-thumb${item === state.active ? " is-on" : ""}" data-id="${item.id}" aria-label="Show ${T.escape(item.file.name)}"><img src="${item.thumb}" alt="" /></button>`)
        .join("");
    }

    function refresh() {
      const has = Boolean(state.active);
      if (has && drop.isConnected) drop.remove();
      if (!has && !drop.isConnected) viewBox.appendChild(drop);
      canvas.hidden = !has;
      clearButton.disabled = !has;
      beforeButton.hidden = !has;
      title.textContent = has ? state.active.file.name : "Effects";
      renderStrip();
      buildSettings();
      needs();
      schedule();
    }

    async function addFiles(files) {
      const items = await T.loadItems(files);
      if (!items.length) return;
      state.items.push(...items);
      state.active = items[0];
      refresh();
    }

    strip.addEventListener("click", (event) => {
      const button = event.target.closest(".fx-thumb");
      if (!button) return;
      state.active = state.items.find((item) => item.id === button.dataset.id) || state.active;
      refresh();
    });

    q('[data-act="add"]').addEventListener("click", () => T.pickFiles({ multiple: true }, addFiles));
    clearButton.addEventListener("click", () => {
      stop();
      state.items.forEach(T.releaseItem);
      state.items = [];
      state.active = null;
      bases.clear();
      refresh();
    });

    markList();
    refresh();

    return {
      addFiles,
      pick,
      onShow: schedule,
      state,
      outputs,
      needs,
      renderNow,
      render: async (id, overrides, t = 0) => {
        const def = F.byId.get(id);
        const params = { ...F.defaults(def), ...overrides };
        const base = baseFor(state.active, longSide(state.active, PREVIEW));
        return F.render(def, base, params, { t, seed: state.seed });
      },
    };
  }

  T.register({
    id: "effects",
    name: "Effects",
    short: "Effects",
    blurb: "Datamosh, CRT, 1-bit dither, ASCII, flash light, receipt, fire and many more. Save a photo or a moving clip.",
    tags: ["Photo", "MP4", "GIF"],
    group: "effects",
    icon: '<path d="M12 3v4"/><path d="M12 17v4"/><path d="M3 12h4"/><path d="M17 12h4"/><path d="m6 6 2.5 2.5"/><path d="m15.5 15.5 2.5 2.5"/><path d="m18 6-2.5 2.5"/><path d="M8.5 15.5 6 18"/>',
    create,
  });
})(window.CL = window.CL || {});
