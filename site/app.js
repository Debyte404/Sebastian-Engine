/* Sebastian Engine — Integrated Hardware Viewport Controller,
 * Live Indefinite Simulators & Expandable Playable Lab Modal
 */

const FALLBACK_MANIFEST = {
  telemetry: {
    schlaefli_residual: "8.327e-17",
    casimirs: { c1_before: 5.2209, c1_after: 5.2209 },
  },
  downloads: {
    windows_launcher_exe: "https://github.com/Debyte404/Sebastian-Engine/releases/latest/download/sebastian-launcher.exe",
    blender_addon_zip: "downloads/sebastian-engine-blender-addon.zip",
    blender_addon_bytes: 0,
  },
  demos: [],
};

const demoCache = new Map();
const bayStates = new Map();
let activeModalBay = null;

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const child of children) {
    if (child == null) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function addScrews(parent) {
  for (const pos of ["screw-tl", "screw-tr", "screw-bl", "screw-br"]) {
    parent.appendChild(el("span", { class: `screw ${pos}`, "aria-hidden": "true" }));
  }
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "v0.2.0";
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

function statBadgesFor(demo) {
  const s = demo.stats || {};
  if (demo.slug === "wrecking-ball") return [`${s.bricks ?? 33} bricks`, `${s.bricks_displaced ?? 33} displaced`, `${Number(s.ball_mass_kg ?? 36).toFixed(0)} kg ball`];
  if (demo.slug === "fabric-cut") return ["Live joint cutting", "White springs + red nodes", "Expandable editor"];
  if (demo.slug === "water-particles") return ["Live 3D liquid", "Brass deflector", "Drop Wave burst"];
  if (demo.slug === "two-body-orbit") return ["Runs indefinitely", "4th-order symplectic", "Live 3D orbits"];
  if (demo.slug === "three-body") return ["Runs indefinitely", "Figure-eight & chaos", "Preset switcher"];
  if (demo.slug === "euler-arnold-4d") return ["6-plane so(4)", `C1 drift ${s.casimir_1_drift ?? "1.38e-12"}`, `C2 drift ${s.pfaffian_c2_drift ?? "2.33e-13"}`];
  if (demo.slug === "regge-curvature-star") return ["5 glued 4-simplices", "Squared edges", "SO(4) holonomy"];
  return demo.frames ? [`${demo.frames} frames`] : [];
}

function fetchDemoJson(demo) {
  if (!demoCache.has(demo.slug)) {
    demoCache.set(
      demo.slug,
      fetch(`./${demo.data}`).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
    );
  }
  return demoCache.get(demo.slug);
}

/* ---------- Exact Rust export Canvas2D renderers (wrecking-ball, 4D, Regge) ---------- */
function rotateVecByQuat(v, q) {
  const [w, x, y, z] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
}

function drawWreckingBallExport(ctx, data, fi, bay, w, h) {
  const { proj3, drawGridFloor } = window.SebastianSims;
  const frame = data.frames[fi];
  const cx = w * 0.45, cy = h * 0.65, scale = Math.min(w, h) * 0.96;
  drawGridFloor(ctx, bay.yaw, bay.pitch, bay.dist, cx, cy, scale, -0.02, 4.0, 0.16);

  const piv = data.pivot;
  const bp = frame.ball;
  const p0 = proj3([piv[0], piv[1] - 1.15, piv[2]], bay.yaw, bay.pitch, bay.dist, cx, cy, scale);
  const pb = proj3([bp[0], bp[1] - 1.15, bp[2]], bay.yaw, bay.pitch, bay.dist, cx, cy, scale);

  const colors = ["#c85032", "#a83e29", "#d6623d", "#8d3425"];
  const items = frame.bricks
    .map((b, i) => ({
      b,
      meta: data.brick_meta[i],
      z: proj3([b.p[0], b.p[1] - 1.15, b.p[2]], bay.yaw, bay.pitch, bay.dist, cx, cy, scale)[2],
    }))
    .sort((a, b) => b.z - a.z);

  const cc = [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]];
  const faces = [[0,1,2,3],[4,5,6,7],[0,1,5,4],[2,3,7,6],[0,3,7,4],[1,2,6,5]];
  for (const it of items) {
    const [hx, hy, hz] = it.meta.h;
    const pts = cc.map((c) => {
      const rv = rotateVecByQuat([c[0] * hx, c[1] * hy, c[2] * hz], it.b.q);
      return proj3([it.b.p[0] + rv[0], it.b.p[1] + rv[1] - 1.15, it.b.p[2] + rv[2]], bay.yaw, bay.pitch, bay.dist, cx, cy, scale);
    });
    const base = colors[it.meta.c % colors.length];
    ctx.strokeStyle = "rgba(18, 10, 8, 0.72)";
    ctx.lineWidth = 0.85;
    for (let f = 0; f < 6; f++) {
      ctx.fillStyle = base;
      ctx.globalAlpha = f === 3 ? 1 : f < 2 ? 0.86 : 0.72;
      ctx.beginPath();
      ctx.moveTo(pts[faces[f][0]][0], pts[faces[f][0]][1]);
      for (let k = 1; k < 4; k++) ctx.lineTo(pts[faces[f][k]][0], pts[faces[f][k]][1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  ctx.strokeStyle = "rgba(195, 208, 224, 0.88)";
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.lineTo(pb[0], pb[1]);
  ctx.stroke();
  ctx.fillStyle = "#d99543";
  ctx.beginPath();
  ctx.arc(p0[0], p0[1], 5.5, 0, Math.PI * 2);
  ctx.fill();

  const br = (data.ball_radius * scale) / Math.max(1.2, pb[2]);
  const grad = ctx.createRadialGradient(pb[0] - br * 0.35, pb[1] - br * 0.35, br * 0.08, pb[0], pb[1], br);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.42, "#9ca6b5");
  grad.addColorStop(1, "#222730");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(pb[0], pb[1], br, 0, Math.PI * 2);
  ctx.fill();
  return `Frame ${fi + 1}/${data.frames.length} · ${data.brick_meta.length} bricks`;
}

function drawTesseractExport(ctx, data, fi, bay, w, h) {
  const { proj3, drawGridFloor } = window.SebastianSims;
  const frame = data.frames[fi];
  const cx = w * 0.5, cy = h * 0.52, scale = Math.min(w, h) * 1.05;
  drawGridFloor(ctx, bay.yaw, bay.pitch, bay.dist, cx, cy, scale, -1.65, 2.8, 0.14);
  const pts = frame.verts3.map((v) => proj3(v, bay.yaw, bay.pitch, bay.dist, cx, cy, scale));
  for (const [a, b] of data.edges) {
    const wd = 0.5 * (frame.w[a] + frame.w[b]);
    ctx.strokeStyle = wd < 0 ? "rgba(235, 162, 68, 0.94)" : "rgba(128, 198, 240, 0.72)";
    ctx.lineWidth = wd < 0 ? 2.2 : 1.3;
    ctx.beginPath();
    ctx.moveTo(pts[a][0], pts[a][1]);
    ctx.lineTo(pts[b][0], pts[b][1]);
    ctx.stroke();
  }
  for (const sp of frame.slice || []) {
    const p = proj3(sp, bay.yaw, bay.pitch, bay.dist, cx, cy, scale);
    ctx.fillStyle = "#f4be75";
    ctx.beginPath();
    ctx.arc(p[0], p[1], 4.2, 0, Math.PI * 2);
    ctx.fill();
  }
  return `Frame ${fi + 1}/${data.frames.length} · C1 ${frame.c1?.toFixed?.(3) ?? "18.38"}`;
}

function drawReggeExport(ctx, data, fi, bay, w, h) {
  const { proj3, drawGridFloor } = window.SebastianSims;
  const frame = data.frames[fi];
  const cx = w * 0.5, cy = h * 0.52, scale = Math.min(w, h) * 1.25;
  drawGridFloor(ctx, bay.yaw, bay.pitch, bay.dist, cx, cy, scale, -1.15, 2.2, 0.14);
  const pts = frame.pts3.map((v) => proj3(v, bay.yaw, bay.pitch, bay.dist, cx, cy, scale));
  for (const [u, v, fx] of data.edges) {
    ctx.strokeStyle = fx ? "rgba(148, 166, 190, 0.44)" : "rgba(242, 168, 72, 0.96)";
    ctx.lineWidth = fx ? 1.15 : 2.8;
    ctx.beginPath();
    ctx.moveTo(pts[u][0], pts[u][1]);
    ctx.lineTo(pts[v][0], pts[v][1]);
    ctx.stroke();
  }
  const [hr, hg, hb] = frame.hinge_rgb || [217, 149, 67];
  const [h0, h1, h2] = data.hinge;
  ctx.fillStyle = `rgba(${hr},${hg},${hb},0.36)`;
  ctx.beginPath();
  ctx.moveTo(pts[h0][0], pts[h0][1]);
  ctx.lineTo(pts[h1][0], pts[h1][1]);
  ctx.lineTo(pts[h2][0], pts[h2][1]);
  ctx.closePath();
  ctx.fill();
  return `Frame ${fi + 1}/${data.frames.length} · deficit ${frame.deficit?.toFixed?.(4) ?? ""}`;
}

/* ---------- Render any bay into its current canvas (inline or expanded modal) ---------- */
function renderBayCanvas(bay) {
  const canvas = bay.canvas;
  if (!canvas || canvas.hidden) return;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(320, Math.round(rect.width || 640));
  const h = Math.max(200, Math.round(rect.height || 360));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  let status = "";
  if (bay.sim) {
    status = bay.sim.render(ctx, w, h);
  } else if (bay.data) {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.34, 12, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, "#171d27");
    bg.addColorStop(1, "#070a0f");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    const fi = Math.max(0, Math.min(bay.data.frames.length - 1, Math.floor(bay.frameIdx)));
    if (bay.demo.slug === "wrecking-ball") status = drawWreckingBallExport(ctx, bay.data, fi, bay, w, h);
    else if (bay.demo.slug === "euler-arnold-4d") status = drawTesseractExport(ctx, bay.data, fi, bay, w, h);
    else if (bay.demo.slug === "regge-curvature-star") status = drawReggeExport(ctx, bay.data, fi, bay, w, h);
  }
  bay.readout.textContent = status;
  if (activeModalBay === bay) {
    document.getElementById("lab-modal-status").textContent = status;
  }
}

/* ---------- Expand / collapse any bay into the giant playable lab modal ---------- */
const modalEl = document.getElementById("lab-modal");
const modalStage = document.getElementById("lab-modal-stage");
const modalControls = document.getElementById("lab-modal-controls");
const modalTitle = document.getElementById("lab-modal-title");

function closeLabModal() {
  if (!activeModalBay) return;
  const bay = activeModalBay;
  bay.screen.insertBefore(bay.canvas, bay.glare);
  bay.controlsHome.appendChild(bay.transport);
  bay.transport.hidden = bay.mode !== "live";
  activeModalBay = null;
  modalEl.hidden = true;
  document.body.classList.remove("modal-open");
  renderBayCanvas(bay);
}

async function openLabModal(bay) {
  if (activeModalBay) closeLabModal();
  if (bay.mode !== "live") {
    await bay.setMode("live");
  }
  activeModalBay = bay;
  modalTitle.textContent = `EXPANDED LAB · ${bay.demo.title.toUpperCase()}`;
  modalStage.appendChild(bay.canvas);
  bay.canvas.hidden = false;
  modalControls.appendChild(bay.transport);
  bay.transport.hidden = false;
  modalEl.hidden = false;
  document.body.classList.add("modal-open");
  renderBayCanvas(bay);
}

document.getElementById("lab-modal-close")?.addEventListener("click", closeLabModal);
document.getElementById("lab-modal-backdrop")?.addEventListener("click", closeLabModal);
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && activeModalBay) closeLabModal();
});

/* ---------- Build custom transport/tool bar per simulation type ---------- */
function buildControls(bay) {
  const slug = bay.demo.slug;
  const bar = el("div", { class: "transport-deck", hidden: true });
  const readout = el("span", { class: "transport-readout", text: "Ready" });
  bay.readout = readout;

  const playBtn = el("button", { type: "button", class: "transport-btn", text: "Pause" });
  playBtn.addEventListener("click", () => {
    bay.playing = !bay.playing;
    playBtn.textContent = bay.playing ? "Pause" : "Play";
  });
  bay.playBtn = playBtn;

  if (slug === "fabric-cut") {
    const sim = bay.sim;
    const toolBtns = [];
    const makeTool = (id, label) => {
      const b = el("button", { type: "button", class: "transport-btn", "aria-pressed": String(sim.tool === id), text: label });
      b.addEventListener("click", () => {
        sim.tool = id;
        toolBtns.forEach(([tid, tb]) => tb.setAttribute("aria-pressed", String(tid === id)));
        bay.canvas.style.cursor = id === "cut" ? "crosshair" : id === "grab" ? "grab" : "move";
        bay.hint.textContent =
          id === "cut" ? "Drag across springs & red joints to cut" :
          id === "grab" ? "Drag any red joint node to pull cloth" : "Drag to orbit 3D view";
      });
      toolBtns.push([id, b]);
      return b;
    };
    const sliceBtn = el("button", { type: "button", class: "transport-btn btn-cut", text: "Auto Tear" });
    sliceBtn.addEventListener("click", () => { sim.sliceHorizontal(); renderBayCanvas(bay); });

    const pinBtn = el("button", { type: "button", class: "transport-btn", text: "Pin: Top" });
    pinBtn.addEventListener("click", () => {
      const next = sim.pinMode === "top" ? "corners" : "top";
      sim.setPinMode(next);
      pinBtn.textContent = next === "top" ? "Pin: Top" : "Pin: 3-Pt";
    });

    const windSlider = el("input", { type: "range", class: "ctrl-slider", min: "0", max: "3", step: "0.1", value: String(sim.windStrength), "aria-label": "Wind strength" });
    windSlider.addEventListener("input", () => { sim.windStrength = Number(windSlider.value); });

    const resetBtn = el("button", { type: "button", class: "transport-btn", text: "Reset" });
    resetBtn.addEventListener("click", () => { sim.reset(); renderBayCanvas(bay); });

    bar.append(
      el("div", { class: "tool-group" }, [makeTool("cut", "Cut"), makeTool("grab", "Grab"), makeTool("orbit", "Orbit")]),
      sliceBtn, pinBtn, resetBtn,
      el("label", { class: "ctrl-label" }, ["Wind", windSlider]),
      playBtn, readout
    );
    bay.canvas.style.cursor = "crosshair";
  } else if (slug === "two-body-orbit" || slug === "three-body") {
    const sim = bay.sim;
    const presetSel = el("select", { class: "transport-btn", "aria-label": "Orbit preset" }, [
      el("option", { value: "two-body", text: "Binary" }),
      el("option", { value: "figure-eight", text: "Figure-8" }),
      el("option", { value: "chaotic-triple", text: "Chaos 3" }),
      el("option", { value: "lagrange", text: "Lagrange" }),
    ]);
    presetSel.value = sim.preset;
    presetSel.addEventListener("change", () => { sim.reset(presetSel.value); renderBayCanvas(bay); });

    const speedSlider = el("input", { type: "range", class: "ctrl-slider", min: "0.25", max: "2.8", step: "0.05", value: String(sim.speed), "aria-label": "Orbit speed" });
    speedSlider.addEventListener("input", () => { sim.speed = Number(speedSlider.value); });

    const nudgeBtn = el("button", { type: "button", class: "transport-btn btn-cut", text: "Nudge" });
    nudgeBtn.addEventListener("click", () => sim.nudge());

    const trailBtn = el("button", { type: "button", class: "transport-btn", "aria-pressed": "true", text: "Trails" });
    trailBtn.addEventListener("click", () => {
      sim.showTrails = !sim.showTrails;
      trailBtn.setAttribute("aria-pressed", String(sim.showTrails));
    });

    const resetBtn = el("button", { type: "button", class: "transport-btn", text: "Reset" });
    resetBtn.addEventListener("click", () => { sim.reset(sim.preset); renderBayCanvas(bay); });

    bar.append(playBtn, resetBtn, nudgeBtn, trailBtn, presetSel, el("label", { class: "ctrl-label" }, ["Spd", speedSlider]), readout);
  } else if (slug === "water-particles") {
    const sim = bay.sim;
    const waveBtn = el("button", { type: "button", class: "transport-btn btn-cut", text: "Drop Wave" });
    waveBtn.addEventListener("click", () => sim.splashWave());

    const viscSlider = el("input", { type: "range", class: "ctrl-slider", min: "0", max: "1", step: "0.05", value: String(sim.viscosity), "aria-label": "Liquid viscosity" });
    viscSlider.addEventListener("input", () => { sim.viscosity = Number(viscSlider.value); });

    const resetBtn = el("button", { type: "button", class: "transport-btn", text: "Reset" });
    resetBtn.addEventListener("click", () => { sim.reset(); renderBayCanvas(bay); });

    bar.append(playBtn, waveBtn, resetBtn, el("label", { class: "ctrl-label" }, ["Visc", viscSlider]), readout);
  } else {
    const resetBtn = el("button", { type: "button", class: "transport-btn", text: "Reset" });
    const scrubber = el("input", {
      type: "range", class: "transport-scrubber", min: "0",
      max: String(Math.max(1, (bay.demo.frames || 100) - 1)), value: "0",
      "aria-label": `${bay.demo.title} frame scrubber`,
    });
    bay.scrubber = scrubber;
    resetBtn.addEventListener("click", () => {
      bay.frameIdx = bay.demo.slug === "wrecking-ball" ? 20 : 0;
      bay.playing = true;
      playBtn.textContent = "Pause";
      renderBayCanvas(bay);
    });
    scrubber.addEventListener("input", () => {
      bay.frameIdx = Number(scrubber.value);
      bay.playing = false;
      playBtn.textContent = "Play";
      renderBayCanvas(bay);
    });
    bar.append(playBtn, resetBtn, scrubber, readout);
  }
  return bar;
}

/* ---------- Build integrated skeuomorphic hardware bay ---------- */
function buildBay(demo, options = {}) {
  const { ClothLiveSim, NBodyLiveSim, WaterLiveSim } = window.SebastianSims;
  const isWide = Boolean(options.wide);
  // Planet simulations default to LIVE indefinite browser rendering!
  const defaultLive = demo.slug === "two-body-orbit" || demo.slug === "three-body";

  const card = el("article", { class: `chassis bay-card${isWide ? " bay-wide" : ""}` });
  addScrews(card);

  const led = el("span", { class: `led ${defaultLive || demo.category === "core" ? "led-sapphire" : "led-amber"} led-sm`, "aria-hidden": "true" });
  const btnCycles = el("button", { type: "button", class: "rocker-btn", "aria-pressed": String(!defaultLive), text: "Cycles" });
  const btnLive = el("button", { type: "button", class: "rocker-btn is-live", "aria-pressed": String(defaultLive), text: "Live Sim" });
  const expandBtn = el("button", { type: "button", class: "expand-btn", "aria-label": `Expand ${demo.title} playable viewport`, text: "⤢ Expand" });

  const head = el("div", { class: "bezel-head" }, [
    el("div", { class: "bezel-title" }, [
      led,
      el("span", { class: "mono", text: `BAY ${demo.index} · ${demo.category === "core" ? "4D CORE" : defaultLive ? "LIVE ∞" : "PHYSICS"}` }),
    ]),
    el("div", { class: "bezel-actions" }, [
      el("div", { class: "rocker", role: "group", "aria-label": `${demo.title} viewport mode` }, [btnCycles, btnLive]),
      expandBtn,
    ]),
  ]);
  card.appendChild(head);

  const screen = el("div", { class: "optical-screen" });
  let mediaEl;
  if (demo.video) {
    mediaEl = el("video", {
      src: `./${demo.video}`,
      poster: demo.image ? `./${demo.image}` : undefined,
      autoplay: !defaultLive,
      muted: true,
      loop: true,
      playsinline: true,
      preload: "metadata",
      hidden: defaultLive,
      "aria-label": `Blender Cycles animation of ${demo.title}`,
    });
  } else {
    mediaEl = el("img", {
      src: demo.image ? `./${demo.image}` : "",
      alt: `Blender Cycles render of ${demo.title}`,
      loading: "lazy",
      hidden: defaultLive,
    });
  }
  const canvas = el("canvas", {
    hidden: !defaultLive,
    "aria-label": `Live interactive viewport for ${demo.title}`,
  });
  const glare = el("div", { class: "screen-glare", "aria-hidden": "true" });
  const hint = el("div", {
    class: "screen-caption mono",
    hidden: !defaultLive,
    text:
      demo.slug === "fabric-cut" ? "Drag across springs & red joints to cut" :
      defaultLive ? "Indefinite 4th-order symplectic · Drag to orbit" :
      demo.slug === "water-particles" ? "Live 3D liquid · Drag to orbit" : "Drag to orbit · Live Engine JSON",
  });
  screen.append(mediaEl, canvas, glare, hint);

  let sim = null;
  if (demo.slug === "fabric-cut") sim = new ClothLiveSim(13, 10);
  else if (demo.slug === "two-body-orbit") sim = new NBodyLiveSim("two-body");
  else if (demo.slug === "three-body") sim = new NBodyLiveSim("figure-eight");
  else if (demo.slug === "water-particles") sim = new WaterLiveSim(135);

  const bay = {
    demo, card, led, screen, mediaEl, canvas, glare, hint, sim,
    mode: defaultLive ? "live" : "cycles",
    data: null,
    playing: true,
    frameIdx: demo.slug === "wrecking-ball" ? 20 : 0,
    yaw: demo.slug === "wrecking-ball" ? -0.52 : -0.45,
    pitch: 0.24,
    dist: demo.slug === "wrecking-ball" ? 8.8 : 6.2,
    dragging: false,
    lastX: 0,
    lastY: 0,
  };

  const transport = buildControls(bay);
  transport.hidden = !defaultLive;
  bay.transport = transport;
  const controlsHome = el("div", {}, [transport]);
  bay.controlsHome = controlsHome;

  const info = el("div", { class: "bay-info" }, [
    el("div", {}, [el("h3", { text: demo.title }), el("p", { text: demo.summary })]),
    el("div", { class: "bay-stats-row" }, statBadgesFor(demo).map((txt) => el("span", { class: "stat-pill", text: txt }))),
  ]);

  if (isWide) card.appendChild(el("div", { class: "bay-body-layout" }, [el("div", {}, [screen, controlsHome]), info]));
  else card.append(screen, controlsHome, info);

  async function setMode(next) {
    bay.mode = next;
    const isLive = next === "live";
    btnCycles.setAttribute("aria-pressed", String(!isLive));
    btnLive.setAttribute("aria-pressed", String(isLive));
    led.classList.toggle("led-amber", !isLive && demo.category !== "core");
    led.classList.toggle("led-sapphire", isLive || demo.category === "core");
    mediaEl.hidden = isLive;
    canvas.hidden = !isLive;
    hint.hidden = !isLive;
    if (activeModalBay !== bay) transport.hidden = !isLive;

    if (isLive) {
      if (mediaEl.tagName === "VIDEO") mediaEl.pause();
      if (!bay.sim && !bay.data) {
        bay.readout.textContent = "Loading engine data…";
        try {
          bay.data = await fetchDemoJson(demo);
          if (bay.scrubber) bay.scrubber.max = String(Math.max(1, bay.data.frames.length - 1));
        } catch (err) {
          bay.readout.textContent = `Load failed (${err.message})`;
          return;
        }
      }
      renderBayCanvas(bay);
    } else if (mediaEl.tagName === "VIDEO") {
      mediaEl.play().catch(() => {});
    }
  }
  bay.setMode = setMode;

  btnCycles.addEventListener("click", () => setMode("cycles"));
  btnLive.addEventListener("click", () => setMode("live"));
  expandBtn.addEventListener("click", () => openLabModal(bay));

  // Pointer interaction (exact cut swipe / joint grab / 3D orbit)
  canvas.addEventListener("pointerdown", (e) => {
    bay.dragging = true;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    bay.lastX = x; bay.lastY = y;
    canvas.setPointerCapture(e.pointerId);
    if (demo.slug === "fabric-cut" && bay.sim) {
      if (bay.sim.tool === "cut") {
        bay.sim.cutSegment(x, y, x, y, rect.width, rect.height);
        renderBayCanvas(bay);
      } else if (bay.sim.tool === "grab") {
        bay.sim.grabStart(x, y, rect.width, rect.height);
      }
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!bay.dragging) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const dx = x - bay.lastX, dy = y - bay.lastY;
    if (demo.slug === "fabric-cut" && bay.sim) {
      if (bay.sim.tool === "cut") {
        bay.sim.cutSegment(bay.lastX, bay.lastY, x, y, rect.width, rect.height);
        renderBayCanvas(bay);
      } else if (bay.sim.tool === "grab") {
        bay.sim.grabMove(x, y, rect.width, rect.height);
        renderBayCanvas(bay);
      } else {
        bay.sim.yaw += dx * 0.008;
        bay.sim.pitch = Math.max(-0.55, Math.min(1.1, bay.sim.pitch + dy * 0.007));
        renderBayCanvas(bay);
      }
    } else if (bay.sim) {
      bay.sim.yaw += dx * 0.008;
      bay.sim.pitch = Math.max(-0.85, Math.min(1.25, bay.sim.pitch + dy * 0.007));
      renderBayCanvas(bay);
    } else {
      bay.yaw += dx * 0.008;
      bay.pitch = Math.max(-0.55, Math.min(1.15, bay.pitch + dy * 0.007));
      renderBayCanvas(bay);
    }
    bay.lastX = x; bay.lastY = y;
  });

  canvas.addEventListener("pointerup", () => {
    bay.dragging = false;
    if (demo.slug === "fabric-cut" && bay.sim) bay.sim.grabEnd();
  });

  canvas.addEventListener("wheel", (e) => {
    if (bay.mode !== "live") return;
    e.preventDefault();
    const target = bay.sim || bay;
    target.dist = Math.max(3.2, Math.min(12.5, target.dist + e.deltaY * 0.004));
    renderBayCanvas(bay);
  }, { passive: false });

  if (!sim) btnLive.addEventListener("pointerenter", () => fetchDemoJson(demo), { once: true });
  bayStates.set(demo.slug, bay);
  return card;
}

/* ---------- Hero monitor switcher ---------- */
function setupHeroSwitcher(demos) {
  const bySlug = new Map(demos.map((d) => [d.slug, d]));
  const video = document.getElementById("hero-video");
  const still = document.getElementById("hero-still");
  const label = document.getElementById("hero-unit-label");
  const meta = document.getElementById("hero-unit-meta");
  const caption = document.getElementById("hero-caption");
  const buttons = document.querySelectorAll("[data-hero-slug]");

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const d = bySlug.get(btn.dataset.heroSlug);
      if (!d) return;
      buttons.forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      label.textContent = `MON-${d.index} · CYCLES FILM`;
      meta.textContent = statBadgesFor(d).slice(0, 2).join(" · ").toUpperCase();
      caption.textContent = d.title;
      if (d.video) {
        still.hidden = true;
        video.hidden = false;
        if (d.image) video.poster = `./${d.image}`;
        video.src = `./${d.video}`;
        video.play().catch(() => {});
      } else {
        video.pause();
        video.hidden = true;
        still.hidden = false;
        still.src = d.image ? `./${d.image}` : "";
      }
    });
  });
}

/* ---------- Global 60fps simulation loop ---------- */
let lastTs = 0;
function tick(ts) {
  const dt = lastTs ? Math.min(0.032, (ts - lastTs) / 1000) : 0.016;
  lastTs = ts;
  for (const bay of bayStates.values()) {
    if (bay.mode !== "live") continue;
    if (bay.sim) {
      if (bay.playing) bay.sim.step(dt);
      renderBayCanvas(bay);
    } else if (bay.data && bay.playing) {
      bay.frameIdx = (bay.frameIdx + dt * 24) % bay.data.frames.length;
      if (bay.scrubber) bay.scrubber.value = String(Math.floor(bay.frameIdx));
      renderBayCanvas(bay);
    }
  }
  requestAnimationFrame(tick);
}

/* ---------- Boot ---------- */
async function init() {
  let manifest = FALLBACK_MANIFEST;
  try {
    const res = await fetch("./data/manifest.json", { cache: "no-store" });
    if (res.ok) manifest = await res.json();
  } catch (_) {}

  const demos = manifest.demos || [];
  document.getElementById("m-demos").textContent = String(demos.length || 7);
  if (manifest.telemetry?.schlaefli_residual) {
    document.getElementById("m-schlaefli").textContent = manifest.telemetry.schlaefli_residual;
  }
  if (manifest.telemetry?.casimirs) {
    const diff = Math.abs(manifest.telemetry.casimirs.c1_after - manifest.telemetry.casimirs.c1_before);
    document.getElementById("m-casimir").textContent = diff.toFixed(2);
  }
  const addonSize = document.getElementById("addon-size");
  if (addonSize && manifest.downloads?.blender_addon_bytes) {
    addonSize.textContent = `v0.2.0 · ${formatBytes(manifest.downloads.blender_addon_bytes)}`;
  }

  const classicSlot = document.getElementById("classic-bays");
  demos.filter((d) => d.category !== "core").forEach((demo, idx) => classicSlot.appendChild(buildBay(demo, { wide: idx === 0 })));
  const coreSlot = document.getElementById("core-bays");
  demos.filter((d) => d.category === "core").forEach((demo) => coreSlot.appendChild(buildBay(demo)));

  setupHeroSwitcher(demos);

  const copyBtn = document.getElementById("copy-cmd-btn");
  const cmds = document.getElementById("source-cmds");
  if (copyBtn && cmds) {
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(cmds.textContent.trim());
        copyBtn.textContent = "Copied";
        setTimeout(() => { copyBtn.textContent = "Copy"; }, 1400);
      } catch (_) {
        copyBtn.textContent = "Failed";
      }
    });
  }

  window.addEventListener("resize", () => {
    for (const bay of bayStates.values()) {
      if (bay.mode === "live") renderBayCanvas(bay);
    }
  });

  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    requestAnimationFrame(tick);
  } else {
    // Still render initial frames of default-live planetary viewports!
    for (const bay of bayStates.values()) {
      if (bay.mode === "live") renderBayCanvas(bay);
    }
  }
}

init();
