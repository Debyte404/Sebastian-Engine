/* Sebastian Engine promotional site runtime.
   Reads ./data/manifest.json (auto-generated on every push) and renders:
   - verified live metrics
   - Blender Cycles demo gallery (auto-discovers new demos)
   - interactive Canvas2D 3D frame inspector driven by real engine JSON exports
   - live Git commit log and crate inventory */

const state = {
  manifest: null,
  demosData: new Map(),
  activeSlug: null,
  frame: 0,
  playing: true,
  yaw: 0.62,
  pitch: 0.34,
  dragging: false,
  lastX: 0,
  lastY: 0,
};

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) node.setAttribute(k, v);
  }
  for (const c of children) {
    if (c) node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

function formatStatKey(key) {
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch);
}

function formatStatVal(val) {
  if (typeof val === "number") {
    return Number.isInteger(val) ? String(val) : val.toFixed(4);
  }
  return String(val);
}

function renderMetrics(m) {
  const t = m.telemetry;
  if (!t) return;
  if (t.schlaefli_residual) document.getElementById("m-schlaefli").textContent = t.schlaefli_residual;
  if (t.holonomy && t.holonomy.diff) document.getElementById("m-holonomy").textContent = t.holonomy.diff;
  if (t.casimirs && typeof t.casimirs.c1_after === "number") {
    document.getElementById("m-casimir").textContent = t.casimirs.c1_after.toFixed(6);
  }
  document.getElementById("m-deps").textContent = "0";
}

function makeMedia(demo, autoplay = false) {
  const wrap = el("div", { class: "demo-media-wrap" });
  if (demo.video && autoplay) {
    const vid = el("video", {
      src: "./" + demo.video,
      poster: demo.image ? "./" + demo.image : null,
      autoplay: "",
      loop: "",
      muted: "",
      playsinline: "",
      controls: "",
      "aria-label": demo.title,
    });
    wrap.appendChild(vid);
  } else if (demo.image) {
    wrap.appendChild(
      el("img", {
        src: "./" + demo.image,
        alt: demo.title + " rendered in Blender Cycles",
        loading: autoplay ? "eager" : "lazy",
      })
    );
  }
  return wrap;
}

function renderDemos(m) {
  const featuredSlot = document.getElementById("demo-featured-slot");
  const gridSlot = document.getElementById("demo-grid-slot");
  featuredSlot.replaceChildren();
  gridSlot.replaceChildren();

  const demos = m.demos || [];
  const featured = demos.find((d) => d.featured) || demos[0];
  const rest = demos.filter((d) => d !== featured);

  if (featured) {
    const statsRows = Object.entries(featured.stats || {})
      .slice(0, 4)
      .map(([k, v]) =>
        el("div", {}, [
          el("div", { class: "demo-stat-key", text: formatStatKey(k) }),
          el("div", { class: "demo-stat-val", text: formatStatVal(v) }),
        ])
      );
    featuredSlot.appendChild(
      el("article", { class: "demo-featured" }, [
        makeMedia(featured, Boolean(featured.video)),
        el("div", { class: "demo-body" }, [
          el("div", {}, [
            el("div", { class: "demo-meta" }, [
              el("span", { text: featured.index || "01" }),
              el("span", { text: (featured.crates || []).join(" · ") }),
            ]),
            el("h3", { text: featured.title }),
            el("p", { text: featured.summary }),
            el("div", { class: "demo-stats-row" }, statsRows),
          ]),
          el("div", { style: "display:flex; gap:12px; flex-wrap:wrap; align-items:center;" }, [
            el("button", {
              type: "button",
              class: "btn-primary",
              text: "Inspect exported frames",
              onclick: () => {
                selectInspectorDemo(featured.slug);
                document.getElementById("inspector").scrollIntoView({ behavior: "smooth" });
              },
            }),
            featured.data_available
              ? el("a", {
                  class: "btn-secondary",
                  href: "./" + featured.data,
                  text: "Raw JSON",
                })
              : null,
          ]),
        ]),
      ])
    );
  }

  for (const demo of rest) {
    gridSlot.appendChild(
      el("article", { class: "demo-card" }, [
        makeMedia(demo, false),
        el("div", { class: "demo-body" }, [
          el("div", {}, [
            el("div", { class: "demo-meta" }, [
              el("span", { text: demo.index || "" }),
              el("span", { text: (demo.crates || []).join(" · ") }),
            ]),
            el("h3", { text: demo.title }),
            el("p", { text: demo.summary }),
          ]),
          demo.data_available
            ? el("button", {
                type: "button",
                class: "inspect-link",
                text: "Inspect in viewer →",
                onclick: () => {
                  selectInspectorDemo(demo.slug);
                  document.getElementById("inspector").scrollIntoView({ behavior: "smooth" });
                },
              })
            : null,
        ]),
      ])
    );
  }
}

function renderUpdates(m) {
  const status = document.getElementById("sync-status");
  if (m.git && m.git.sha) {
    status.textContent = `${m.git.branch} @ ${m.git.sha} · ${m.generated_at}`;
  }
  const list = document.getElementById("commit-list");
  list.replaceChildren();
  for (const c of (m.git && m.git.commits) || []) {
    list.appendChild(
      el("div", { class: "commit-row" }, [
        el("span", { class: "commit-sha", text: c.sha }),
        el("span", { class: "commit-date", text: c.date }),
        el("span", { class: "commit-msg", text: c.message }),
      ])
    );
  }

  const crates = document.getElementById("crate-list");
  crates.replaceChildren();
  for (const name of m.crates || []) {
    crates.appendChild(el("span", { class: "crate-chip", text: name }));
  }
}

async function selectInspectorDemo(slug) {
  state.activeSlug = slug;
  state.frame = 0;

  for (const btn of document.querySelectorAll(".inspector-tab")) {
    btn.classList.toggle("active", btn.dataset.slug === slug);
  }

  const entry = (state.manifest.demos || []).find((d) => d.slug === slug);
  if (!entry || !entry.data_available) return;

  if (!state.demosData.has(slug)) {
    const res = await fetch("./" + entry.data);
    const json = await res.json();
    state.demosData.set(slug, json);
  }

  const data = state.demosData.get(slug);
  const scrubber = document.getElementById("frame-scrubber");
  const scrubberBlock = document.getElementById("scrubber-block");
  const source = document.getElementById("inspector-source");
  source.textContent = `Source: site/${entry.data}`;

  if (Array.isArray(data.frames) && data.frames.length > 0) {
    scrubberBlock.style.display = "block";
    scrubber.max = String(data.frames.length - 1);
    scrubber.value = "0";
  } else {
    scrubberBlock.style.display = "none";
  }
  drawInspector();
}

function project3d(p, w, h, scale) {
  const cy = Math.cos(state.yaw);
  const sy = Math.sin(state.yaw);
  const cp = Math.cos(state.pitch);
  const sp = Math.sin(state.pitch);
  const x1 = cy * p[0] + sy * p[2];
  const z1 = -sy * p[0] + cy * p[2];
  const y2 = cp * p[1] - sp * z1;
  const z2 = sp * p[1] + cp * z1;
  const d = 5.4;
  const k = d / Math.max(0.35, d - z2);
  return [w * 0.5 + x1 * k * scale, h * 0.5 - y2 * k * scale];
}

function drawInspector() {
  const canvas = document.getElementById("inspector-canvas");
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = rect.width;
  const h = rect.height;

  ctx.fillStyle = "#0c0d10";
  ctx.fillRect(0, 0, w, h);

  const data = state.demosData.get(state.activeSlug);
  if (!data) return;

  const readouts = document.getElementById("inspector-readouts");
  const frameLabel = document.getElementById("frame-label");
  readouts.replaceChildren();
  const addReadout = (k, v) => {
    readouts.appendChild(
      el("div", { class: "readout-row" }, [el("span", { text: k }), el("span", { text: v })])
    );
  };

  if (data.slug === "euler-arnold-4d") {
    const f = data.frames[state.frame % data.frames.length];
    frameLabel.textContent = `Frame ${f.frame} / ${data.frames.length - 1}`;
    const scale = Math.min(w, h) * 0.25;

    // Curved orbital trail.
    ctx.beginPath();
    ctx.strokeStyle = "rgba(104, 178, 192, 0.55)";
    ctx.lineWidth = 1.6;
    data.orbit_trail.forEach((p, idx) => {
      const [x, y] = project3d(p, w, h, scale);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Tesseract edges split by w-depth.
    for (const [a, b] of data.edges) {
      const wAvg = 0.5 * (f.w[a] + f.w[b]);
      const p0 = project3d(f.verts3[a], w, h, scale);
      const p1 = project3d(f.verts3[b], w, h, scale);
      ctx.beginPath();
      ctx.strokeStyle = wAvg < 0 ? "#d49b54" : "rgba(182, 188, 198, 0.72)";
      ctx.lineWidth = wAvg < 0 ? 1.8 : 1.25;
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.stroke();
    }

    // w-slice points.
    ctx.fillStyle = "#f0be70";
    for (const s of f.slice || []) {
      const [x, y] = project3d(s, w, h, scale);
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    addReadout("Time t", f.t.toFixed(3));
    addReadout("Casimir C₁", f.c1.toFixed(6));
    addReadout("Pfaffian C₂", f.c2.toFixed(6));
    addReadout("Rot. energy T", f.energy.toFixed(6));
    addReadout("w = 0 slice pts", String((f.slice || []).length));
  } else if (data.slug === "regge-curvature-star") {
    const f = data.frames[state.frame % data.frames.length];
    frameLabel.textContent = `Frame ${f.frame} / ${data.frames.length - 1}`;
    const scale = Math.min(w, h) * 0.34;
    const pts = f.pts3.map((p) => project3d(p, w, h, scale));

    for (const [u, v, fixed] of data.edges) {
      ctx.beginPath();
      ctx.strokeStyle = fixed ? "rgba(145, 154, 168, 0.38)" : "#d49b54";
      ctx.lineWidth = fixed ? 1.0 : 2.6;
      ctx.moveTo(pts[u][0], pts[u][1]);
      ctx.lineTo(pts[v][0], pts[v][1]);
      ctx.stroke();
    }

    const [hr, hg, hb] = f.hinge_rgb;
    const [h0, h1, h2] = data.hinge;
    ctx.beginPath();
    ctx.moveTo(pts[h0][0], pts[h0][1]);
    ctx.lineTo(pts[h1][0], pts[h1][1]);
    ctx.lineTo(pts[h2][0], pts[h2][1]);
    ctx.closePath();
    ctx.fillStyle = `rgba(${hr}, ${hg}, ${hb}, 0.34)`;
    ctx.fill();
    ctx.strokeStyle = `rgb(${hr}, ${hg}, ${hb})`;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    addReadout("Cosmological Λ", f.lambda.toFixed(3));
    addReadout("Deficit ε", `${f.deficit.toFixed(4)} rad`);
    addReadout("Holonomy α", `${f.holonomy_angle.toFixed(4)} rad`);
    addReadout("S_reg", f.action.toFixed(5));
    addReadout("||∇S_R||", f.grad_norm.toExponential(2));
  } else if (data.slug === "curvature-dial-ga4") {
    const scale = Math.min(w, h) * 0.145;
    const groups = [
      { key: "hyperbolic", offset: -2.95, color: "#9c94b8", label: "σ = -1  H⁴" },
      { key: "euclidean", offset: 0, color: "#b6bcc6", label: "σ = 0  E⁴" },
      { key: "spherical", offset: 2.95, color: "#d49b54", label: "σ = +1  S⁴" },
    ];
    for (const g of groups) {
      const raw = data.lattices[g.key];
      const pts = raw.map((p) =>
        project3d([p[0] * 0.56 + g.offset, p[1] * 0.56, p[2] * 0.56], w, h, scale)
      );
      ctx.strokeStyle = g.color;
      ctx.globalAlpha = 0.58;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (const [a, b] of data.edges) {
        ctx.moveTo(pts[a][0], pts[a][1]);
        ctx.lineTo(pts[b][0], pts[b][1]);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      const lbl = project3d([g.offset, -1.55, 0], w, h, scale);
      ctx.fillStyle = g.color;
      ctx.font = '12px "IBM Plex Mono", monospace';
      ctx.textAlign = "center";
      ctx.fillText(g.label, lbl[0], lbl[1]);
    }
    addReadout("Nodes / lattice", String(data.stats.nodes_per_lattice));
    addReadout("tanh(1)", Number(data.stats.tanh_1).toFixed(6));
    addReadout("Euclidean(1)", "1.000000");
    addReadout("tan(1)", Number(data.stats.tan_1).toFixed(6));
  } else if (data.slug === "contact-ehrenfest-orbits") {
    const scale = Math.min(w, h) * 0.21;
    const tracks = [
      { key: "inverse_cube", color: "#e06d4d", label: "1/r³ unstable" },
      { key: "curved_confined", color: "#68b2c0", label: "σ-curved" },
      { key: "contact_damped", color: "#c2c4c9", label: "contact γ=0.22" },
    ];
    for (const t of tracks) {
      const pts = data.tracks[t.key];
      ctx.beginPath();
      ctx.strokeStyle = t.color;
      ctx.lineWidth = 1.9;
      pts.forEach((p, idx) => {
        const [x, y] = project3d(p, w, h, scale);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
    const [cx, cy] = project3d([0, 0, 0], w, h, scale);
    ctx.fillStyle = "#d49b54";
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();

    addReadout("1/r³ E₀ → E₁", `${data.stats.inverse_cube_e0.toFixed(3)} → ${data.stats.inverse_cube_e1.toFixed(3)}`);
    addReadout("Curved E₀ → E₁", `${data.stats.curved_e0.toFixed(3)} → ${data.stats.curved_e1.toFixed(3)}`);
    addReadout("Contact E₀ → E₁", `${data.stats.damped_e0.toFixed(3)} → ${data.stats.damped_e1.toFixed(3)}`);
  }
}

function setupCanvasControls() {
  const canvas = document.getElementById("inspector-canvas");
  canvas.addEventListener("pointerdown", (e) => {
    state.dragging = true;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!state.dragging) return;
    state.yaw += (e.clientX - state.lastX) * 0.008;
    state.pitch = Math.max(-1.35, Math.min(1.35, state.pitch + (e.clientY - state.lastY) * 0.008));
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    drawInspector();
  });
  canvas.addEventListener("pointerup", () => {
    state.dragging = false;
  });

  const scrubber = document.getElementById("frame-scrubber");
  scrubber.addEventListener("input", () => {
    state.frame = Number(scrubber.value);
    state.playing = false;
    document.getElementById("play-toggle").textContent = "Play";
    drawInspector();
  });

  document.getElementById("play-toggle").addEventListener("click", (e) => {
    state.playing = !state.playing;
    e.currentTarget.textContent = state.playing ? "Pause" : "Play";
  });

  window.addEventListener("resize", () => drawInspector());

  let lastTick = 0;
  function loop(ts) {
    if (state.playing && ts - lastTick > 48) {
      lastTick = ts;
      const data = state.demosData.get(state.activeSlug);
      if (data && Array.isArray(data.frames) && data.frames.length > 0) {
        state.frame = (state.frame + 1) % data.frames.length;
        scrubber.value = String(state.frame);
      }
      drawInspector();
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}

async function init() {
  setupCanvasControls();
  try {
    const res = await fetch("./data/manifest.json", { cache: "no-store" });
    state.manifest = await res.json();
    renderMetrics(state.manifest);
    renderDemos(state.manifest);
    renderUpdates(state.manifest);

    const tabs = document.getElementById("inspector-tabs");
    tabs.replaceChildren();
    for (const demo of state.manifest.demos || []) {
      if (!demo.data_available) continue;
      tabs.appendChild(
        el("button", {
          type: "button",
          class: "inspector-tab",
          "data-slug": demo.slug,
          onclick: () => selectInspectorDemo(demo.slug),
        }, [el("span", { text: demo.title }), el("span", { class: "mono", text: demo.index || "" })])
      );
    }
    const first = (state.manifest.demos || []).find((d) => d.data_available);
    if (first) await selectInspectorDemo(first.slug);
  } catch (err) {
    console.error("Failed to load manifest.json:", err);
  }
}

init();
