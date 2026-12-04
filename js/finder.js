// Search: find any tool or effect by typing. Ctrl+K or / opens it from
// anywhere; arrows move, Enter opens, Esc closes.
(function (CL) {
  "use strict";

  const T = CL.toolkit;
  const LIMIT = 9;

  // Other words people use for a tool.
  const ALSO = {
    compress: "smaller shrink size webp avif jpeg png reduce",
    resize: "scale dimensions width height",
    convert: "format jpg png webp",
    pdfimages: "pdf pages extract",
    pdf: "scan document",
    split: "carousel grid instagram cut",
    stitch: "join merge panorama",
    collage: "grid layout",
    gif: "animation",
    dots: "gather sand particles cloud 3d points",
    timelapse: "video mp4 sequence",
    crop: "cut trim rotate flip",
    adjust: "brightness contrast filter sepia",
    frame: "border square story",
    watermark: "logo name signature stamp",
    bgremove: "cut out transparent",
    redact: "blur hide face censor",
    metadata: "exif gps location privacy",
    palette: "colour color hex eyedropper",
    qr: "wifi link code",
    tools: "home all",
  };

  function entries() {
    const tools = T.ordered().map((def) => ({
      kind: "Tool",
      name: def.name,
      icon: def.icon,
      words: `${def.name} ${def.short || ""} ${ALSO[def.id] || ""}`.toLowerCase(),
      open: () => T.show(def.id),
    }));
    const effectIcon = T.ordered().find((def) => def.id === "effects")?.icon;
    const effects = (CL.fx?.list || []).map((fx) => ({
      kind: "Effect",
      name: fx.name,
      icon: effectIcon,
      words: `${fx.name} effect`.toLowerCase(),
      open: () => {
        T.show("effects");
        T.api("effects")?.pick(fx.id);
      },
    }));
    return tools.concat(effects);
  }

  function rank(entry, query) {
    const name = entry.name.toLowerCase();
    if (name.startsWith(query)) return 0;
    if (name.split(/\s+/).some((word) => word.startsWith(query))) return 1;
    if (entry.words.includes(query)) return 2;
    return 3;
  }

  function matches(text) {
    const query = text.trim().toLowerCase();
    const all = entries();
    if (!query) return all.filter((e) => e.kind === "Tool").slice(0, LIMIT);
    return all
      .map((entry, index) => ({ entry, index, score: rank(entry, query) }))
      .filter((m) => m.score < 3)
      .sort((a, b) => a.score - b.score || a.index - b.index)
      .slice(0, LIMIT)
      .map((m) => m.entry);
  }

  let box = null;
  let found = [];
  let active = 0;
  let returnTo = null;

  function drawList() {
    const list = box.querySelector(".finder-list");
    const input = box.querySelector("input");
    list.innerHTML = found
      .map((entry, i) => `
        <li id="finder-${i}" role="option" aria-selected="${i === active}" class="finder-row${i === active ? " is-on" : ""}" data-i="${i}">
          ${T.icon(entry.icon || T.icons.grid, 17)}<span>${T.escape(entry.name)}</span><small>${entry.kind}</small>
        </li>`)
      .join("");
    if (found.length) input.setAttribute("aria-activedescendant", `finder-${active}`);
    else input.removeAttribute("aria-activedescendant");
    list.querySelector(".is-on")?.scrollIntoView({ block: "nearest" });
  }

  function close() {
    if (!box) return;
    box.remove();
    box = null;
    returnTo?.focus?.();
  }

  function choose(i) {
    const entry = found[i];
    if (!entry) return;
    returnTo = null;
    close();
    entry.open();
  }

  function open() {
    if (box) return;
    returnTo = document.activeElement;
    box = T.el(`
      <div class="finder-layer">
        <div class="finder" role="dialog" aria-modal="true" aria-label="Search tools and effects">
          <input type="text" role="combobox" aria-expanded="true" aria-controls="finderList" aria-label="Search tools and effects" placeholder="Search tools and effects" autocomplete="off" spellcheck="false" />
          <ul class="finder-list" id="finderList" role="listbox"></ul>
        </div>
      </div>`);
    document.body.appendChild(box);
    const input = box.querySelector("input");
    found = matches("");
    active = 0;
    drawList();
    input.focus();
    input.addEventListener("input", () => {
      found = matches(input.value);
      active = 0;
      drawList();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (!found.length) return;
        active = (active + (event.key === "ArrowDown" ? 1 : found.length - 1)) % found.length;
        drawList();
      } else if (event.key === "Enter") {
        event.preventDefault();
        choose(active);
      } else if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    });
    box.addEventListener("pointerdown", (event) => {
      if (event.target === box) close();
    });
    box.addEventListener("click", (event) => {
      const row = event.target.closest(".finder-row");
      if (row) choose(Number(row.dataset.i));
    });
  }

  document.addEventListener("keydown", (event) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (box) close();
      else open();
    } else if (event.key === "/" && !typing && !box) {
      event.preventDefault();
      open();
    }
  });
  document.addEventListener("DOMContentLoaded", () => {
    document.querySelector("#findButton")?.addEventListener("click", open);
  });

  CL.finder = { open, close, matches };
})(window.CL = window.CL || {});
