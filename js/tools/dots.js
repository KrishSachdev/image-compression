// Dot picture: a live 3D cloud of points made from a photo, with sand always
// lifting off one side of the drift line. Drawn with WebGL so it can hold
// hundreds of thousands of points; trackers and readouts sit on a 2D layer.
(function (CL) {
  "use strict";

  const T = CL.toolkit;
  const F = CL.fx;
  const FOCAL = 3.17;
  const DISTANCE = 3.6;

  const VERTEX = `
    precision highp float;
    attribute vec2 aUV;
    attribute vec4 aR;
    uniform sampler2D uA;
    uniform vec2 uSize;
    uniform mat4 uMVP;
    uniform float uNow;
    uniform float uRelief;
    uniform float uPoint;
    uniform float uAlpha;
    uniform float uDrift;
    uniform float uTrail;
    uniform vec3 uLine;
    uniform vec4 uLight;
    uniform vec3 uLightCol;
    uniform vec2 uScan;
    varying vec3 vC;

    void main() {
      vec4 ta = texture2D(uA, aUV);
      vec3 pos = vec3((aUV.x * 2.0 - 1.0) * uSize.x, (1.0 - aUV.y * 2.0) * uSize.y, (ta.a - 0.5) * uRelief);
      vec3 col = ta.rgb;
      vec3 dir = normalize(aR.xyz - 0.5 + 0.001);

      // Sand always lifting off the fading side of the line.
      float fade = 1.0;
      float rest = dot(uLine.xy, pos.xy) - uLine.z;
      float chance = smoothstep(-0.25, 0.55, rest) * uDrift * 0.3;
      if (aR.x < chance) {
        float age = fract(uNow * (0.03 + aR.y * 0.08) + aR.z - uTrail * 0.25);
        pos += vec3(uLine.xy, 0.0) * age * age * (0.5 + aR.w) * 1.4 + dir * age * 0.14;
        fade = 1.0 - age;
      }
      if (uTrail > 0.0) fade *= step(aR.x, chance) * 0.4;

      float band = exp(-pow((pos.z - uScan.x) / 0.018, 2.0)) * uScan.y;
      col += band * 0.9;
      float d = distance(pos, uLight.xyz);
      col += uLightCol * uLight.w * exp(-d * d / 0.06) * 1.3;

      gl_Position = uMVP * vec4(pos, 1.0);
      gl_PointSize = uPoint;
      vC = col * uAlpha * fade;
    }`;

  const FRAGMENT = `
    precision mediump float;
    varying vec3 vC;
    void main() {
      vec2 q = gl_PointCoord - 0.5;
      if (dot(q, q) > 0.25) discard;
      gl_FragColor = vec4(vC, 1.0);
    }`;

  const LIGHTS = [
    ["Bone", "#f1e9dc"], ["Ice", "#bcdcff"], ["Amber", "#f3a43c"], ["Ember", "#ff5a36"], ["Jade", "#4fe0a8"], ["Violet", "#a98bff"],
  ];

  // ── Small matrix helpers (column-major) ──────────────────────────
  function multiply(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c += 1) {
      for (let r = 0; r < 4; r += 1) {
        let s = 0;
        for (let k = 0; k < 4; k += 1) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    }
    return o;
  }
  const perspective = (aspect) => {
    const near = 0.1;
    const far = 30;
    return new Float32Array([FOCAL / aspect, 0, 0, 0, 0, FOCAL, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
  };
  const rotateX = (a) => new Float32Array([1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1]);
  const rotateY = (a) => new Float32Array([Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1]);
  const translateZ = (z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, z, 1]);

  function create(view) {
    view.innerHTML = `
      <div class="tool-layout dots-layout">
        <section class="panel fx-stage" aria-labelledby="dotsTitle">
          <div class="panel-head">
            <h2 id="dotsTitle">Dot picture</h2>
            <div class="tool-head-actions">
              <button type="button" class="ghost-button" data-act="change" disabled>Change photo</button>
              <button type="button" class="ghost-button" data-act="light" disabled title="S">Light</button>
              <button type="button" class="ghost-button" data-act="full" disabled title="F">Full screen</button>
              <a class="ghost-button" href="#effects">All effects</a>
            </div>
          </div>
          <div class="fx-view dots-view" data-slot="view">
            <canvas class="dots-gl" hidden aria-label="The cloud of points. Drag to turn it, scroll to zoom, double-click to reset."></canvas>
            <canvas class="dots-marks" hidden aria-hidden="true"></canvas>
            <div class="fx-status" hidden aria-live="polite"></div>
          </div>
        </section>
        <section class="panel tool-controls fx-controls" aria-label="Dot picture settings">
          <div class="fx-settings" data-slot="settings"></div>
          <div class="tool-actions" data-slot="save"></div>
        </section>
      </div>`;

    const q = (sel) => view.querySelector(sel);
    const viewBox = q('[data-slot="view"]');
    const glCanvas = q(".dots-gl");
    const marks = q(".dots-marks");
    const status = q(".fx-status");
    const settings = q('[data-slot="settings"]');
    const saveBox = q('[data-slot="save"]');
    const changeButton = q('[data-act="change"]');
    const lightButton = q('[data-act="light"]');
    const fullButton = q('[data-act="full"]');
    const mctx = marks.getContext("2d");

    const s = {
      drift: 55, depth: 55,
      track: true, links: true, scan: false, trails: false, marks: true, dense: false,
      lightColour: LIGHTS[0][1],
      points: window.matchMedia("(max-width: 780px)").matches ? 262144 : 524288,
      line: { x: 0.45, y: 0, ang: Math.PI / 2, side: -1 },
      yaw: 0, pitch: 0, zoom: 1,
      shape: "1:1", clip: 8,
    };

    const say = (text) => {
      status.textContent = text || "";
      status.hidden = !text;
    };

    // ── WebGL set-up ───────────────────────────────────────────────
    const gl = glCanvas.getContext("webgl", { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    const usable = gl && gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) >= 2;
    const u = {};
    let program = null;
    let bufUV = null;
    let bufRand = null;

    function shader(type, source) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    }

    function setupGL() {
      program = gl.createProgram();
      gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      for (const name of ["uA", "uSize", "uMVP", "uNow", "uRelief", "uPoint", "uAlpha", "uDrift", "uTrail", "uLine", "uLight", "uLightCol", "uScan"]) {
        u[name] = gl.getUniformLocation(program, name);
      }
      bufUV = gl.createBuffer();
      bufRand = gl.createBuffer();
      gl.uniform1i(u.uA, 0);
      gl.enable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
    }

    function attribute(name, buffer, size) {
      const at = gl.getAttribLocation(program, name);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
    }

    // Points sit on a jittered grid, so a settled picture looks solid.
    let count = 0;
    function buildPoints() {
      const n = Math.ceil(Math.sqrt(s.points));
      count = n * n;
      const uv = new Float32Array(count * 2);
      const rand = F.rng(7);
      for (let y = 0, i = 0; y < n; y += 1) {
        for (let x = 0; x < n; x += 1, i += 2) {
          uv[i] = (x + 0.5 + (rand() - 0.5)) / n;
          uv[i + 1] = (y + 0.5 + (rand() - 0.5)) / n;
        }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, bufUV);
      gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
      const extra = new Float32Array(count * 4);
      for (let i = 0; i < extra.length; i += 1) extra[i] = rand();
      gl.bindBuffer(gl.ARRAY_BUFFER, bufRand);
      gl.bufferData(gl.ARRAY_BUFFER, extra, gl.STATIC_DRAW);
    }

    // ── Pictures ───────────────────────────────────────────────────
    let photo = null;

    function brightnessDepth(pic) {
      const blurred = F.boxBlur(pic.lum, pic.w, pic.h, Math.max(2, pic.w / 120));
      const out = new Uint8Array(pic.w * pic.h);
      for (let i = 0; i < out.length; i += 1) out[i] = blurred[i] * 255;
      return out;
    }

    function uploadPicture(pic, map) {
      const data = new Uint8Array(pic.rgba);
      for (let i = 0; i < map.length; i += 1) data[i * 4 + 3] = map[i];
      pic.map = map;
      gl.bindTexture(gl.TEXTURE_2D, pic.texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, pic.w, pic.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }

    // Places worth locking a tracker onto: the strongest edge in each cell.
    function findSpots(pic) {
      const sw = 160;
      const sh = Math.max(8, Math.round((sw * pic.h) / pic.w));
      const small = F.shrink(pic.canvas, sw, sh);
      const { mag } = F.sobel(F.luminance(small.data, sw * sh), sw, sh);
      const spots = [];
      const cols = 8;
      const rows = 8;
      for (let cy = 0; cy < rows; cy += 1) {
        for (let cx = 0; cx < cols; cx += 1) {
          let best = 0;
          let bx = 0;
          let by = 0;
          for (let y = Math.floor((cy * sh) / rows); y < ((cy + 1) * sh) / rows; y += 1) {
            for (let x = Math.floor((cx * sw) / cols); x < ((cx + 1) * sw) / cols; x += 1) {
              if (mag[y * sw + x] > best) {
                best = mag[y * sw + x];
                bx = x;
                by = y;
              }
            }
          }
          spots.push({ u: bx / sw, v: by / sh, score: best });
        }
      }
      return spots.sort((a, b) => b.score - a.score);
    }

    async function addPicture(item) {
      const k = Math.min(1, 1400 / Math.max(item.width, item.height));
      const w = Math.max(2, Math.round(item.width * k));
      const h = Math.max(2, Math.round(item.height * k));
      const canvas = T.resample(item.image, item.width, item.height, w, h);
      const rgba = canvas.getContext("2d").getImageData(0, 0, w, h).data;
      const pic = { item, canvas, w, h, rgba, lum: F.luminance(rgba, w * h), texture: gl.createTexture(), aspect: w / h };
      gl.bindTexture(gl.TEXTURE_2D, pic.texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      pic.bright = brightnessDepth(pic);
      uploadPicture(pic, pic.bright);
      pic.spots = findSpots(pic);
      if (photo) {
        gl.deleteTexture(photo.texture);
        T.releaseItem(photo.item);
      }
      photo = pic;
      return pic;
    }

    async function modelDepth(pic) {
      if (pic.ai) return;
      const result = await CL.depth.find(pic.canvas, pic.w, pic.h, say);
      const small = T.canvas(result.width, result.height);
      const sc = small.getContext("2d");
      const image = sc.createImageData(result.width, result.height);
      for (let i = 0; i < result.data.length; i += 1) {
        image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = result.data[i];
        image.data[i * 4 + 3] = 255;
      }
      sc.putImageData(image, 0, 0);
      const big = T.canvas(pic.w, pic.h);
      const bc = big.getContext("2d");
      bc.imageSmoothingQuality = "high";
      bc.drawImage(small, 0, 0, pic.w, pic.h);
      const px = bc.getImageData(0, 0, pic.w, pic.h).data;
      const map = new Uint8Array(pic.w * pic.h);
      for (let i = 0; i < map.length; i += 1) map[i] = px[i * 4];
      pic.ai = map;
    }

    let depthRun = Promise.resolve();
    function applyDepth() {
      depthRun = depthRun.then(async () => {
        for (const pic of photo ? [photo] : []) {
          try {
            await modelDepth(pic);
            uploadPicture(pic, pic.ai);
          } catch (error) {
            console.warn(error);
            CL.toast("The depth model could not start here, so the picture looks flatter.");
          }
        }
        say("");
      });
      return depthRun;
    }

    // Half width and height of a picture in the cloud.
    function sizeOf(pic, stageAspect) {
      const h = 0.95;
      let sx = h * pic.aspect;
      let sy = h;
      const limit = 0.95 * stageAspect;
      if (sx > limit) {
        sx = limit;
        sy = limit / pic.aspect;
      }
      return [sx, sy];
    }

    // ── Lights, trackers ───────────────────────────────────────────
    let light = null;
    function lightUp() {
      const pic = photo;
      if (!pic) return;
      const spot = pic.spots[Math.floor(Math.random() * Math.min(20, pic.spots.length))];
      light = { spot, born: clock, life: 5 };
    }

    let trackers = [];
    function pointOf(pic, uu, v) {
      const size = sizeOf(pic, stage.w / stage.h);
      const m = pic.map[Math.min(pic.h - 1, (v * pic.h) | 0) * pic.w + Math.min(pic.w - 1, (uu * pic.w) | 0)];
      return [(uu * 2 - 1) * size[0], (1 - v * 2) * size[1], (m / 255 - 0.5) * relief()];
    }

    function newTrackers() {
      const pic = photo;
      if (!pic) {
        trackers = [];
        return;
      }
      const n = s.dense ? 30 : 9;
      const gap = s.dense ? 0.13 : 0.26;
      const chosen = [];
      for (const spot of pic.spots) {
        if (chosen.length >= n) break;
        if (chosen.every((c) => Math.hypot(c.u - spot.u, (c.v - spot.v) / pic.aspect) > gap)) chosen.push(spot);
      }
      trackers = chosen.map((spot, i) => ({ id: i + 1, u: spot.u, v: spot.v, size: 12 + ((i * 7) % 14) }));
    }

    // ── Drawing ────────────────────────────────────────────────────
    const stage = { w: 16, h: 9, dpr: 1 };
    let clock = 0;
    let matrix = null;
    const relief = () => (s.depth / 100) * 1.3;

    function viewMatrix(aspect) {
      const model = multiply(rotateX(s.pitch), rotateY(s.yaw));
      return multiply(perspective(aspect), multiply(translateZ(-DISTANCE * s.zoom), model));
    }

    function project([x, y, z]) {
      const m = matrix;
      const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
      const cx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / cw;
      const cy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / cw;
      return [(cx * 0.5 + 0.5) * stage.w, (0.5 - cy * 0.5) * stage.h];
    }

    function drawCloud(time) {
      const a = photo;
      const aspect = stage.w / stage.h;
      gl.viewport(0, 0, stage.w, stage.h);
      gl.clearColor(0.016, 0.016, 0.02, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.blendFunc(gl.ONE, gl.ONE);

      gl.useProgram(program);
      attribute("aUV", bufUV, 2);
      attribute("aR", bufRand, 4);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, a.texture);

      matrix = viewMatrix(aspect);
      const sizeA = sizeOf(a, aspect);

      // Each point gets just enough light that a settled picture has its
      // true colours, whatever the zoom or the window size.
      const pxPerUnit = ((stage.h / 2) * FOCAL) / (DISTANCE * s.zoom);
      const area = 4 * sizeA[0] * sizeA[1] * pxPerUnit * pxPerUnit;
      const size = Math.min(7, Math.max(1.5, Math.sqrt((area * 6) / count)));
      const cover = (count * size * size * 0.785) / area;
      const alpha = Math.min(1, 1 / cover);

      const line = s.line;
      const nx = -Math.sin(line.ang) * line.side;
      const ny = Math.cos(line.ang) * line.side;
      gl.uniformMatrix4fv(u.uMVP, false, matrix);
      gl.uniform2f(u.uSize, sizeA[0], sizeA[1]);
      gl.uniform1f(u.uNow, time);
      gl.uniform1f(u.uRelief, relief());
      gl.uniform1f(u.uPoint, size);
      gl.uniform1f(u.uAlpha, alpha);
      gl.uniform1f(u.uDrift, s.drift / 100);
      gl.uniform3f(u.uLine, nx, ny, nx * line.x + ny * line.y);

      const scanZ = (((time * 0.16) % 1) * 2 - 1) * Math.max(0.2, relief() * 0.55);
      gl.uniform2f(u.uScan, scanZ, s.scan ? 1 : 0);
      const lit = light ? Math.sin(Math.min(1, (time - light.born) / light.life) * Math.PI) : 0;
      if (light && time - light.born > light.life) light = null;
      const spot = light ? pointOf(a, light.spot.u, light.spot.v) : [0, 0, 0];
      gl.uniform4f(u.uLight, spot[0], spot[1], spot[2], lit);
      const colour = F.rgb(s.lightColour);
      gl.uniform3f(u.uLightCol, colour[0] / 255, colour[1] / 255, colour[2] / 255);

      gl.uniform1f(u.uTrail, 0);
      gl.drawArrays(gl.POINTS, 0, count);
      if (s.trails) {
        for (const lag of [0.05, 0.1, 0.16]) {
          gl.uniform1f(u.uTrail, lag);
          gl.drawArrays(gl.POINTS, 0, count);
        }
      }
      return { lit, spot, scanZ };
    }

    function drawMarks(frame, info) {
      const w = stage.w;
      const h = stage.h;
      const k = stage.dpr;
      const ctx = mctx;
      ctx.clearRect(0, 0, w, h);
      const pic = photo;
      const ink = "236,235,230";
      ctx.font = `${10 * k}px ui-monospace, Consolas, Menlo, monospace`;
      ctx.textBaseline = "alphabetic";
      ctx.lineWidth = Math.max(1, k * 0.8);

      if (info.lit > 0) {
        const [x, y] = project(info.spot);
        const r = 70 * k;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        const [cr, cg, cb] = F.rgb(s.lightColour);
        g.addColorStop(0, `rgba(${cr},${cg},${cb},${0.5 * info.lit})`);
        g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }

      if (s.scan) {
        const size = sizeOf(pic, w / h);
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => project([a * size[0], b * size[1], info.scanZ]));
        ctx.strokeStyle = `rgba(${ink},.55)`;
        ctx.beginPath();
        corners.forEach(([x, y], i) => ctx[i ? "lineTo" : "moveTo"](x, y));
        ctx.closePath();
        ctx.stroke();
        ctx.fillStyle = `rgba(${ink},.8)`;
        ctx.fillText(`SCAN ${info.scanZ >= 0 ? "+" : ""}${info.scanZ.toFixed(2)}`, corners[1][0] + 6 * k, corners[1][1]);
      }

      if (s.track) {
        const placed = trackers.map((t) => {
          const point = pointOf(pic, t.u, t.v);
          const [x, y] = project(point);
          return { ...t, x, y, point };
        });
        if (s.links) {
          ctx.strokeStyle = `rgba(${ink},.32)`;
          ctx.beginPath();
          const reach = (s.dense ? 150 : 240) * k;
          placed.forEach((a2, i) => {
            for (let j = i + 1; j < placed.length; j += 1) {
              const b2 = placed[j];
              if (Math.hypot(a2.x - b2.x, a2.y - b2.y) < reach) {
                ctx.moveTo(a2.x, a2.y);
                ctx.lineTo(b2.x, b2.y);
              }
            }
          });
          ctx.stroke();
        }
        ctx.strokeStyle = `rgba(${ink},.9)`;
        ctx.fillStyle = `rgba(${ink},.92)`;
        const signed = (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}`;
        for (const t of placed) {
          const r = t.size * k * 0.5;
          const tick = r * 0.55;
          ctx.beginPath();
          for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            ctx.moveTo(t.x + sx * r, t.y + sy * (r - tick));
            ctx.lineTo(t.x + sx * r, t.y + sy * r);
            ctx.lineTo(t.x + sx * (r - tick), t.y + sy * r);
          }
          ctx.stroke();
          ctx.fillText(`${String(t.id).padStart(2, "0")} ${signed(t.point[0])} ${signed(t.point[1])} ${signed(t.point[2])}`, t.x + r + 4 * k, t.y + 3 * k);
        }
      }

      if (s.marks) {
        const m = 16 * k;
        ctx.strokeStyle = `rgba(${ink},.3)`;
        ctx.fillStyle = `rgba(${ink},.55)`;
        ctx.beginPath();
        const step = 44 * k;
        for (let x = m; x < w - m; x += step) {
          const long = Math.round((x - m) / step) % 5 === 0 ? 8 : 4;
          ctx.moveTo(x, m);
          ctx.lineTo(x, m + long * k);
          ctx.moveTo(x, h - m);
          ctx.lineTo(x, h - m - long * k);
        }
        for (let y = m; y < h - m; y += step) {
          const long = Math.round((y - m) / step) % 5 === 0 ? 8 : 4;
          ctx.moveTo(m, y);
          ctx.lineTo(m + long * k, y);
          ctx.moveTo(w - m, y);
          ctx.lineTo(w - m - long * k, y);
        }
        ctx.stroke();
        ctx.fillText(T.baseName(pic.item.file.name).toUpperCase().slice(0, 28), m + 12 * k, m + 22 * k);
        ctx.fillText(`${count.toLocaleString("en-US")} POINTS`, m + 12 * k, m + 36 * k);
        const right = `DRIFT ${String(s.drift).padStart(2, "0")}   DEPTH ${String(s.depth).padStart(2, "0")}`;
        ctx.fillText(right, w - m - 12 * k - ctx.measureText(right).width, m + 22 * k);
        ctx.fillText(`FRAME ${String(frame).padStart(5, "0")}`, m + 12 * k, h - m - 14 * k);
        const turnText = `YAW ${(s.yaw * 57.3).toFixed(0)}  PITCH ${(s.pitch * 57.3).toFixed(0)}  ZOOM ${(1 / s.zoom).toFixed(2)}`;
        ctx.fillText(turnText, w - m - 12 * k - ctx.measureText(turnText).width, h - m - 14 * k);
      }
    }

    function resizeTo(w, h, dpr) {
      stage.w = Math.max(2, Math.round(w));
      stage.h = Math.max(2, Math.round(h));
      stage.dpr = dpr;
      for (const c of [glCanvas, marks]) {
        if (c.width !== stage.w || c.height !== stage.h) {
          c.width = stage.w;
          c.height = stage.h;
        }
      }
    }

    function fitStage() {
      const box = viewBox.getBoundingClientRect();
      if (box.width < 4 || box.height < 4) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      resizeTo(box.width * dpr, box.height * dpr, dpr);
    }

    let frame = 0;
    let running = false;
    function loop(now) {
      if (!running) return;
      requestAnimationFrame(loop);
      if (view.hidden || document.visibilityState === "hidden" || !photo || exporting) return;
      clock = now / 1000;
      frame += 1;
      drawMarks(frame, drawCloud(clock));
    }
    function start() {
      if (running || !photo) return;
      running = true;
      requestAnimationFrame(loop);
    }

    // ── Mouse and touch: turn, zoom ────────────────────────────────
    const fingers = new Map();
    let pinch = 0;
    glCanvas.addEventListener("pointerdown", (event) => {
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      glCanvas.setPointerCapture?.(event.pointerId);
      if (fingers.size === 2) {
        const [a, b] = [...fingers.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
      glCanvas.classList.add("is-turning");
      event.preventDefault();
    });
    glCanvas.addEventListener("pointermove", (event) => {
      const f = fingers.get(event.pointerId);
      if (!f) return;
      const dx = event.clientX - f.x;
      const dy = event.clientY - f.y;
      f.x = event.clientX;
      f.y = event.clientY;
      if (fingers.size === 1) {
        s.yaw += 0.006 * dx;
        s.pitch = F.clamp(s.pitch + 0.006 * dy, -1.3, 1.3);
      } else if (fingers.size === 2) {
        const [a, b] = [...fingers.values()];
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0 && gap > 0) s.zoom = F.clamp((s.zoom * pinch) / gap, 0.3, 3);
        pinch = gap;
      }
    });
    const lift = (event) => {
      fingers.delete(event.pointerId);
      if (!fingers.size) glCanvas.classList.remove("is-turning");
    };
    glCanvas.addEventListener("pointerup", lift);
    glCanvas.addEventListener("pointercancel", lift);
    glCanvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      s.zoom = F.clamp(s.zoom * Math.exp(0.0022 * F.clamp(event.deltaY, -60, 60)), 0.3, 3);
    }, { passive: false });
    glCanvas.addEventListener("dblclick", () => {
      s.yaw = 0;
      s.pitch = 0;
      s.zoom = 1;
    });

    // ── Settings panel ─────────────────────────────────────────────
    const slider = (key, label, title) => {
      const field = T.el(`
        <label class="field range-field fx-field" title="${T.escape(title)}">
          <span class="field-label"><strong>${T.escape(label)}</strong><output>${s[key]}</output></span>
          <input type="range" min="0" max="100" value="${s[key]}" aria-label="${T.escape(title)}" />
        </label>`);
      const input = field.querySelector("input");
      input.addEventListener("input", () => {
        s[key] = Number(input.value);
        field.querySelector("output").value = input.value;
      });
      return field;
    };

    function chips(items) {
      const row = T.el('<div class="dots-chips"></div>');
      for (const [key, label, title] of items) {
        const button = T.el(`<button type="button" class="dots-chip${s[key] ? " is-on" : ""}" title="${T.escape(title)}" aria-pressed="${s[key]}">${T.escape(label)}</button>`);
        button.addEventListener("click", () => {
          s[key] = !s[key];
          button.classList.toggle("is-on", s[key]);
          button.setAttribute("aria-pressed", String(s[key]));
        });
        row.appendChild(button);
      }
      return row;
    }

    function choice(key, label, options, onChange) {
      const name = `dots-${key}`;
      const seg = T.segmented(name, options, String(s[key]), label);
      seg.addEventListener("change", () => {
        s[key] = typeof s[key] === "number" ? Number(seg.value()) : seg.value();
        onChange?.();
      });
      const field = T.el(`<div class="field fx-field"><div class="field-label"><strong>${T.escape(label)}</strong></div></div>`);
      field.appendChild(seg);
      return field;
    }

    function lineWidget() {
      const box = T.el(`
        <div class="dots-line">
          <svg viewBox="-1.25 -1.25 2.5 2.5" tabindex="0" role="slider" aria-label="The drift line. Drag near the middle to move it, near an end to turn it, tap a side to make that side fade. Arrow keys turn and move it." aria-valuetext="Drift line">
            <rect x="-1" y="-1" width="2" height="2" rx=".06" fill="none" stroke="var(--line2)" stroke-width=".03"></rect>
            <polygon data-role="fade" fill="var(--tint)"></polygon>
            <line data-role="line" stroke="var(--teal)" stroke-width=".05" stroke-linecap="round"></line>
            <circle data-role="end1" r=".07" fill="var(--teal)"></circle>
            <circle data-role="end2" r=".07" fill="var(--teal)"></circle>
          </svg>
          <small>Sand blows off the shaded side. Drag the middle to move the line, an end to turn it, tap a side to swap.</small>
        </div>`);
      const svgEl = box.querySelector("svg");
      const draw = () => {
        const L = s.line;
        const tx = Math.cos(L.ang);
        const ty = Math.sin(L.ang);
        const nx = -ty * L.side;
        const ny = tx * L.side;
        const a = [L.x - tx * 3, L.y - ty * 3];
        const b = [L.x + tx * 3, L.y + ty * 3];
        const el = (r) => box.querySelector(`[data-role="${r}"]`);
        el("line").setAttribute("x1", a[0]);
        el("line").setAttribute("y1", -a[1]);
        el("line").setAttribute("x2", b[0]);
        el("line").setAttribute("y2", -b[1]);
        const e1 = [L.x - tx * 0.7, L.y - ty * 0.7];
        const e2 = [L.x + tx * 0.7, L.y + ty * 0.7];
        el("end1").setAttribute("cx", e1[0]);
        el("end1").setAttribute("cy", -e1[1]);
        el("end2").setAttribute("cx", e2[0]);
        el("end2").setAttribute("cy", -e2[1]);
        el("fade").setAttribute("points", [a, b, [b[0] + nx * 6, b[1] + ny * 6], [a[0] + nx * 6, a[1] + ny * 6]].map(([x, y]) => `${x},${-y}`).join(" "));
      };
      const at = (event) => {
        const r = svgEl.getBoundingClientRect();
        return { x: ((event.clientX - r.left) / r.width) * 2.5 - 1.25, y: -(((event.clientY - r.top) / r.height) * 2.5 - 1.25) };
      };
      let hold = null;
      svgEl.addEventListener("pointerdown", (event) => {
        const p = at(event);
        const L = s.line;
        const dx = p.x - L.x;
        const dy = p.y - L.y;
        const along = dx * Math.cos(L.ang) + dy * Math.sin(L.ang);
        const across = -dx * Math.sin(L.ang) + dy * Math.cos(L.ang);
        if (Math.abs(across) > 0.24) {
          s.line.side = across < 0 ? -1 : 1;
          draw();
          return;
        }
        hold = { kind: Math.abs(along) > 0.42 ? "turn" : "move", flip: along < 0, p, x: L.x, y: L.y };
        svgEl.setPointerCapture?.(event.pointerId);
        event.preventDefault();
      });
      svgEl.addEventListener("pointermove", (event) => {
        if (!hold) return;
        const p = at(event);
        const L = s.line;
        if (hold.kind === "move") {
          L.x = F.clamp(hold.x + p.x - hold.p.x, -1.1, 1.1);
          L.y = F.clamp(hold.y + p.y - hold.p.y, -1.1, 1.1);
        } else if (Math.hypot(p.x - L.x, p.y - L.y) > 0.08) {
          L.ang = Math.atan2(p.y - L.y, p.x - L.x) + (hold.flip ? Math.PI : 0);
        }
        draw();
      });
      const drop = () => (hold = null);
      svgEl.addEventListener("pointerup", drop);
      svgEl.addEventListener("pointercancel", drop);
      svgEl.addEventListener("keydown", (event) => {
        const L = s.line;
        const big = event.shiftKey ? 3 : 1;
        if (event.key === "ArrowLeft") L.ang += 0.05 * big;
        else if (event.key === "ArrowRight") L.ang -= 0.05 * big;
        else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          const d = (event.key === "ArrowUp" ? 0.04 : -0.04) * big * L.side;
          L.x = F.clamp(L.x - Math.sin(L.ang) * d, -1.1, 1.1);
          L.y = F.clamp(L.y + Math.cos(L.ang) * d, -1.1, 1.1);
        } else return;
        event.preventDefault();
        event.stopPropagation();
        draw();
      });
      draw();
      return box;
    }

    function buildSettings() {
      settings.textContent = "";
      const heading = (text) => T.el(`<div class="dots-head">${T.escape(text)}</div>`);
      const pair = (...parts) => {
        const box = T.el('<div class="dots-pair"></div>');
        box.append(...parts);
        return box;
      };
      settings.append(pair(
        slider("drift", "Drift", "How hard the sand blows off the fading side of the line. All the way left: nothing leaves."),
        slider("depth", "Depth", "How deep the picture stands"),
      ));
      settings.append(chips([
        ["track", "Track", "Boxes that lock onto the picture and read out where they are"],
        ["links", "Links", "Hairlines between trackers that are near each other"],
        ["scan", "Scan", "A plane that passes through the picture from front to back"],
        ["trails", "Trails", "Streaks on the sand that is leaving"],
        ["marks", "Marks", "A ruler and readouts round the frame"],
      ]));
      settings.append(choice("dense", "Trackers", [{ value: "false", label: "Sparse" }, { value: "true", label: "Dense" }], () => {
        s.dense = String(s.dense) === "true";
        newTrackers();
      }));
      settings.append(lineWidget());
      const lights = T.el(`
        <div class="field fx-field"><div class="field-label"><strong>Light colour</strong></div>
          <div class="dots-lights">${LIGHTS.map(([name, hex]) => `<button type="button" class="dots-swatch${hex === s.lightColour ? " is-on" : ""}" style="background:${hex}" data-hex="${hex}" title="${name}" aria-label="${name}"></button>`).join("")}<input type="color" value="${s.lightColour}" aria-label="Any colour for the lights" /></div>
        </div>`);
      lights.addEventListener("click", (event) => {
        const b = event.target.closest("[data-hex]");
        if (!b) return;
        s.lightColour = b.dataset.hex;
        lights.querySelectorAll(".dots-swatch").forEach((x) => x.classList.toggle("is-on", x === b));
        lightUp();
      });
      lights.querySelector("input").addEventListener("input", (event) => (s.lightColour = event.target.value));
      settings.append(lights);
      settings.append(choice("points", "Points", [
        { value: "131072", label: "130k" }, { value: "262144", label: "260k" }, { value: "524288", label: "520k" },
      ], buildPoints));
    }

    // ── Saving ─────────────────────────────────────────────────────
    let exporting = false;
    const SHAPES = { "16:9": [1920, 1080], "1:1": [1440, 1440], "4:5": [1440, 1800], "9:16": [1080, 1920] };

    function compose(target2d) {
      const c = target2d.getContext("2d");
      c.drawImage(glCanvas, 0, 0);
      c.drawImage(marks, 0, 0);
      return target2d;
    }

    function shapeSize(limit) {
      const [w, h] = SHAPES[s.shape];
      const k = limit ? Math.min(1, limit / Math.max(w, h)) : 1;
      return { w: Math.round((w * k) / 2) * 2, h: Math.round((h * k) / 2) * 2 };
    }

    async function saveImage() {
      if (!photo || exporting) return;
      exporting = true;
      const keepClock = clock;
      const { w, h } = shapeSize();
      resizeTo(w, h, Math.max(1, Math.min(w, h) / 700));
      const out = T.canvas(w, h);
      drawMarks(frame, drawCloud(keepClock));
      compose(out);
      const blob = await T.encode(out, { mime: "image/png", ext: "png", lossy: false });
      exporting = false;
      fitStage();
      T.download(blob, `${T.baseName(photo.item.file.name)}-dots.png`);
    }

    async function saveClip(button) {
      if (!photo || exporting) return;
      exporting = true;
      const fps = 30;
      const seconds = s.clip;
      const frames = seconds * fps;
      const { w, h } = shapeSize(1080);
      resizeTo(w, h, Math.max(1, Math.min(w, h) / 700));
      const out = T.canvas(w, h);
      const label = button.querySelector("span");
      const base = 1000;
      try {
        const blob = await CL.mp4.encode({
          width: w,
          height: h,
          fps,
          frames,
          draw: async (i) => {
            if (i % 3 === 0) await new Promise((r) => setTimeout(r));
            clock = base + i / fps;
            drawMarks(i, drawCloud(clock));
            return compose(out);
          },
          onProgress: (p) => (label.textContent = `Making the clip: ${Math.round(p * 100)}%`),
        });
        T.download(blob, `${T.baseName(photo.item.file.name)}-dots.mp4`);
      } catch (error) {
        console.error(error);
        CL.toast(error.message);
      } finally {
        label.textContent = "Save clip";
        exporting = false;
        fitStage();
      }
    }

    function buildSave() {
      saveBox.textContent = "";
      const on = photo ? "" : "disabled";
      const row = T.el(`
        <div class="fx-clip dots-save">
          <select class="text-input" aria-label="Frame shape">${Object.keys(SHAPES).map((k) => `<option value="${k}">${k}</option>`).join("")}</select>
          <select class="text-input" aria-label="Clip length"><option value="6">6 s</option><option value="8">8 s</option><option value="12">12 s</option></select>
          <button type="button" class="ghost-button" data-act="clip" ${on}><span>Save clip</span></button>
        </div>`);
      const [shape, clip] = row.querySelectorAll("select");
      shape.value = s.shape;
      clip.value = String(s.clip);
      shape.addEventListener("change", () => (s.shape = shape.value));
      clip.addEventListener("change", () => (s.clip = Number(clip.value)));
      const clipButton = row.querySelector("button");
      clipButton.addEventListener("click", () => saveClip(clipButton));
      const main = T.el(`<button type="button" class="primary-button" data-act="save" ${on}>${T.icon(T.icons.download)}<span>Download image</span></button>`);
      main.addEventListener("click", saveImage);
      saveBox.append(main, row);
    }

    // ── Adding and removing pictures ───────────────────────────────
    const drop = T.dropzone({ multiple: true, title: "Add a photo", hint: "Drop it here, tap to choose, or paste.", onFiles: addFiles });

    function refresh() {
      const has = Boolean(photo);
      if (has && drop.isConnected) drop.remove();
      if (!has && !drop.isConnected) viewBox.appendChild(drop);
      glCanvas.hidden = !has;
      marks.hidden = !has;
      changeButton.disabled = !has;
      lightButton.disabled = !has;
      fullButton.disabled = !has;
      buildSave();
      if (has) {
        fitStage();
        newTrackers();
        start();
      }
    }

    async function addFiles(files) {
      if (!usable) return;
      const [file] = T.imageFiles(files);
      const items = await T.loadItems(file ? [file] : []);
      if (!items.length) return;
      if (!count) buildPoints();
      await addPicture(items[0]);
      refresh();
      applyDepth();
    }

    // ── Buttons and keys ───────────────────────────────────────────
    changeButton.addEventListener("click", () => T.pickFiles({}, addFiles));
    lightButton.addEventListener("click", lightUp);
    function fullScreen() {
      const box = viewBox;
      if (document.fullscreenElement) document.exitFullscreen?.();
      else if (box.requestFullscreen) box.requestFullscreen();
      else CL.toast("This browser can't go full screen here.");
    }
    fullButton.addEventListener("click", fullScreen);
    document.addEventListener("fullscreenchange", () => setTimeout(fitStage, 60));

    document.addEventListener("keydown", (event) => {
      if (T.current() !== "dots" || !photo || event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector(".finder-layer")) return;
      const el = event.target;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && el.type !== "range" && el.type !== "radio" && el.type !== "checkbox") return;
      const key = event.key.toLowerCase();
      if (key === "s") lightUp();
      else if (key === "f") fullScreen();
    });

    if ("ResizeObserver" in window) new ResizeObserver(() => !exporting && fitStage()).observe(viewBox);

    if (usable) {
      try {
        setupGL();
      } catch (error) {
        console.error(error);
      }
    } else {
      drop.querySelector("strong").textContent = "This browser can't draw the dot picture";
      drop.querySelector("span:last-child").textContent = "It needs WebGL with vertex textures.";
    }
    viewBox.appendChild(drop);
    buildSettings();
    refresh();

    return {
      addFiles,
      onShow: () => {
        fitStage();
        start();
      },
      state: s,
      info: () => ({ pictures: photo ? 1 : 0, points: count, trackers: trackers.length, ai: photo ? [Boolean(photo.ai)] : [] }),
      depthDone: () => depthRun,
      lightUp,
    };
  }

  T.register({
    id: "dots",
    name: "Dot picture",
    short: "Dots",
    blurb: "Your photo as a live 3D cloud of points, with sand lifting off one side. Drag to turn it, scroll to zoom.",
    tags: ["3D", "MP4"],
    group: "effects",
    icon: '<circle cx="6" cy="7" r="1.4"/><circle cx="12" cy="5" r="1.4"/><circle cx="18" cy="8" r="1.4"/><circle cx="8" cy="13" r="1.4"/><circle cx="15" cy="13" r="1.4"/><circle cx="6" cy="19" r="1.4"/><circle cx="12" cy="18" r="1.4"/><circle cx="18" cy="17" r="1.4"/>',
    create,
  });
})(window.CL = window.CL || {});
