/* Sebastian Engine — Integrated Hardware Viewport Controller & Live 3D Sim Renderers */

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

const demoCache = new Map(); // slug -> Promise<object>
const bayStates = new Map(); // slug -> bay controller object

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
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function statBadgesFor(demo) {
  const s = demo.stats || {};
  const pills = [];
  if (demo.slug === "wrecking-ball") {
    pills.push(`${s.bricks ?? 33} bricks`, `${s.bricks_displaced ?? 33} displaced`, `${Number(s.ball_mass_kg ?? 36).toFixed(0)} kg ball`);
  } else if (demo.slug === "fabric-cut") {
    pills.push(`${s.severed_links ?? 122} links severed`, `${s.vertices ?? 192} nodes`, "Drag to cut");
  } else if (demo.slug === "water-particles") {
    pills.push(`${s.particles ?? 225} SPH spheres`, "Brass deflector", "Dam break");
  } else if (demo.slug === "two-body-orbit") {
    pills.push("2 bodies", `drift ${s.energy_drift ?? "1.99e-5"}`, "Symplectic");
  } else if (demo.slug === "three-body") {
    pills.push("3 bodies", `drift ${s.energy_drift ?? "1.02e-4"}`, "Figure-eight");
  } else if (demo.slug === "euler-arnold-4d") {
    pills.push("6-plane so(4)", `C1 drift ${s.casimir_1_drift ?? "1.38e-12"}`, `C2 drift ${s.pfaffian_c2_drift ?? "2.33e-13"}`);
  } else if (demo.slug === "regge-curvature-star") {
    pills.push("5 glued 4-simplices", "Squared edges", "SO(4) holonomy");
  } else if (demo.frames) {
    pills.push(`${demo.frames} frames`);
  }
  return pills;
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

/* ---------- Simple 3D camera projection helper ---------- */
function project3(p, yaw, pitch, dist, cx, cy, scale) {
  const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const x1 = p[0] * cyaw - p[2] * syaw;
  const z1 = p[0] * syaw + p[2] * cyaw;
  const y2 = p[1] * cp - z1 * sp;
  const z2 = p[1] * sp + z1 * cp + dist;
  const inv = scale / Math.max(0.4, z2);
  return [cx + x1 * inv, cy - y2 * inv, z2];
}

function drawGridFloor(ctx, yaw, pitch, dist, cx, cy, scale, floorY = 0, radius = 3.2) {
  ctx.save();
  ctx.strokeStyle = "rgba(130, 148, 175, 0.14)";
  ctx.lineWidth = 1;
  const steps = 6;
  for (let i = -steps; i <= steps; i++) {
    const t = (i / steps) * radius;
    const a = project3([-radius, floorY, t], yaw, pitch, dist, cx, cy, scale);
    const b = project3([radius, floorY, t], yaw, pitch, dist, cx, cy, scale);
    const c = project3([t, floorY, -radius], yaw, pitch, dist, cx, cy, scale);
    const d = project3([t, floorY, radius], yaw, pitch, dist, cx, cy, scale);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(c[0], c[1]);
    ctx.lineTo(d[0], d[1]);
    ctx.stroke();
  }
  ctx.restore();
}

/* ---------- Live interactive cloth cut mini-solver ---------- */
function createInteractiveCloth(restFrame) {
  const verts = restFrame.verts.map((v) => ({
    x: v[0], y: v[1], z: v[2],
    ox: v[0], oy: v[1], oz: v[2],
    pinned: v[1] > 2.48,
  }));
  const tris = restFrame.tris.map((t) => [t[0], t[1], t[2]]);
  const edgeMap = new Map();
  const addEdge = (a, b) => {
    const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (edgeMap.has(k)) return;
    const dx = verts[b].x - verts[a].x;
    const dy = verts[b].y - verts[a].y;
    const dz = verts[b].z - verts[a].z;
    edgeMap.set(k, { a, b, rest: Math.hypot(dx, dy, dz), alive: true });
  };
  for (const [a, b, c] of tris) {
    addEdge(a, b);
    addEdge(b, c);
    addEdge(c, a);
  }
  return { verts, tris, springs: Array.from(edgeMap.values()), cutCount: 0, t: 0 };
}

function stepInteractiveCloth(cloth, dt) {
  cloth.t += dt;
  const g = -6.8;
  const wind = Math.sin(cloth.t * 2.1) * 1.15;
  for (const v of cloth.verts) {
    if (v.pinned) continue;
    const vx = (v.x - v.ox) * 0.985;
    const vy = (v.y - v.oy) * 0.985;
    const vz = (v.z - v.oz) * 0.985;
    v.ox = v.x; v.oy = v.y; v.oz = v.z;
    v.x += vx;
    v.y += vy + g * dt * dt;
    v.z += vz + (wind + 0.35 * Math.cos(v.x * 2.0 + cloth.t * 2.7)) * dt * dt;
    if (v.y < 0.05) v.y = 0.05;
  }
  for (let it = 0; it < 6; it++) {
    for (const sp of cloth.springs) {
      if (!sp.alive) continue;
      const a = cloth.verts[sp.a], b = cloth.verts[sp.b];
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const d = Math.hypot(dx, dy, dz) || 1e-6;
      const corr = (d - sp.rest) / d;
      if (a.pinned && !b.pinned) {
        b.x -= dx * corr; b.y -= dy * corr; b.z -= dz * corr;
      } else if (!a.pinned && b.pinned) {
        a.x += dx * corr; a.y += dy * corr; a.z += dz * corr;
      } else if (!a.pinned && !b.pinned) {
        a.x += dx * corr * 0.5; a.y += dy * corr * 0.5; a.z += dz * corr * 0.5;
        b.x -= dx * corr * 0.5; b.y -= dy * corr * 0.5; b.z -= dz * corr * 0.5;
      }
    }
  }
}

function cutClothAtScreen(cloth, sx, sy, w, h, yaw, pitch, dist, scale, radiusPx = 18) {
  const cx = w * 0.5, cy = h * 0.62;
  let cut = 0;
  for (const sp of cloth.springs) {
    if (!sp.alive) continue;
    const va = cloth.verts[sp.a], vb = cloth.verts[sp.b];
    const mx = 0.5 * (va.x + vb.x), my = 0.5 * (va.y + vb.y), mz = 0.5 * (va.z + vb.z);
    const pr = project3([mx, my - 1.0, mz], yaw, pitch, dist, cx, cy, scale);
    if (Math.hypot(pr[0] - sx, pr[1] - sy) < radiusPx) {
      sp.alive = false;
      cut++;
    }
  }
  cloth.cutCount += cut;
  if (cut > 0) {
    const alive = new Set();
    for (const sp of cloth.springs) {
      if (sp.alive) alive.add(sp.a < sp.b ? `${sp.a}_${sp.b}` : `${sp.b}_${sp.a}`);
    }
    const edgeOk = (a, b) => alive.has(a < b ? `${a}_${b}` : `${b}_${a}`);
    cloth.tris = cloth.tris.filter(([a, b, c]) => edgeOk(a, b) && edgeOk(b, c) && edgeOk(c, a));
  }
  return cut;
}

/* ---------- Per-demo Canvas2D live renderers ---------- */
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

function drawWreckingBall(ctx, data, fi, state, w, h) {
  const frame = data.frames[fi];
  const cx = w * 0.44, cy = h * 0.64, scale = Math.min(w, h) * 0.94;
  drawGridFloor(ctx, state.yaw, state.pitch, state.dist, cx, cy, scale, -0.02, 4.0);

  const piv = data.pivot;
  const bp = frame.ball;
  const p0 = project3([piv[0], piv[1] - 1.15, piv[2]], state.yaw, state.pitch, state.dist, cx, cy, scale);
  const pb = project3([bp[0], bp[1] - 1.15, bp[2]], state.yaw, state.pitch, state.dist, cx, cy, scale);

  // Depth-sorted bricks
  const brickColors = ["#b54a33", "#9b3c2c", "#c4573a", "#8a3629"];
  const items = [];
  for (let i = 0; i < frame.bricks.length; i++) {
    const b = frame.bricks[i];
    const meta = data.brick_meta[i];
    const c = project3([b.p[0], b.p[1] - 1.15, b.p[2]], state.yaw, state.pitch, state.dist, cx, cy, scale);
    items.push({ z: c[2], b, meta, idx: i });
  }
  items.sort((a, b) => b.z - a.z);

  const cubeCorners = [
    [-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],
    [-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1],
  ];
  const faces = [
    [0,1,2,3], [4,5,6,7], [0,1,5,4], [2,3,7,6], [0,3,7,4], [1,2,6,5],
  ];

  for (const it of items) {
    const [hx, hy, hz] = it.meta.h;
    const pts = cubeCorners.map((cc) => {
      const rv = rotateVecByQuat([cc[0] * hx, cc[1] * hy, cc[2] * hz], it.b.q);
      return project3(
        [it.b.p[0] + rv[0], it.b.p[1] + rv[1] - 1.15, it.b.p[2] + rv[2]],
        state.yaw, state.pitch, state.dist, cx, cy, scale
      );
    });
    const base = brickColors[it.meta.c % brickColors.length];
    ctx.strokeStyle = "rgba(18, 10, 8, 0.72)";
    ctx.lineWidth = 0.8;
    for (let f = 0; f < faces.length; f++) {
      const face = faces[f];
      ctx.fillStyle = base;
      ctx.globalAlpha = f === 3 ? 1.0 : f === 0 || f === 1 ? 0.88 : 0.72;
      ctx.beginPath();
      ctx.moveTo(pts[face[0]][0], pts[face[0]][1]);
      for (let k = 1; k < 4; k++) ctx.lineTo(pts[face[k]][0], pts[face[k]][1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.globalAlpha = 1.0;
  }

  // Cable & pivot mount
  ctx.strokeStyle = "rgba(180, 192, 208, 0.85)";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.lineTo(pb[0], pb[1]);
  ctx.stroke();

  ctx.fillStyle = "#d99543";
  ctx.beginPath();
  ctx.arc(p0[0], p0[1], 5.5, 0, Math.PI * 2);
  ctx.fill();

  // Steel wrecking ball
  const br = (data.ball_radius * scale) / Math.max(1.2, pb[2]);
  const grad = ctx.createRadialGradient(pb[0] - br * 0.35, pb[1] - br * 0.35, br * 0.1, pb[0], pb[1], br);
  grad.addColorStop(0, "#eef2f7");
  grad.addColorStop(0.45, "#8f98a6");
  grad.addColorStop(1, "#272d36");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(pb[0], pb[1], br, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = 1;
  ctx.stroke();
  return `Frame ${fi + 1}/${data.frames.length} · ${data.brick_meta.length} bricks`;
}

function drawFabricCut(ctx, data, fi, state, w, h) {
  const cx = w * 0.5, cy = h * 0.62, scale = Math.min(w, h) * 1.15;
  drawGridFloor(ctx, state.yaw, state.pitch, state.dist, cx, cy, scale, -1.0, 2.8);

  // Support bar
  const bL = project3([-1.85, 1.58, 0], state.yaw, state.pitch, state.dist, cx, cy, scale);
  const bR = project3([1.85, 1.58, 0], state.yaw, state.pitch, state.dist, cx, cy, scale);
  ctx.strokeStyle = "#d99543";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(bL[0], bL[1]);
  ctx.lineTo(bR[0], bR[1]);
  ctx.stroke();

  let verts, tris, blade = null, bladeActive = false;
  if (state.liveCloth) {
    verts = state.liveCloth.verts.map((v) => [v.x, v.y, v.z]);
    tris = state.liveCloth.tris;
  } else {
    const fr = data.frames[fi];
    verts = fr.verts;
    tris = fr.tris;
    blade = fr.blade;
    bladeActive = fr.blade_active;
  }

  const proj = verts.map((v) => project3([v[0], v[1] - 1.0, v[2]], state.yaw, state.pitch, state.dist, cx, cy, scale));
  const sorted = tris
    .map((t) => ({ t, z: (proj[t[0]][2] + proj[t[1]][2] + proj[t[2]][2]) / 3 }))
    .sort((a, b) => b.z - a.z);

  for (const { t } of sorted) {
    const a = proj[t[0]], b = proj[t[1]], c = proj[t[2]];
    const ux = b[0] - a[0], uy = b[1] - a[1];
    const vx = c[0] - a[0], vy = c[1] - a[1];
    const shade = Math.min(1, Math.max(0.28, 0.52 + (ux * vy - uy * vx) * 0.002));
    const r = Math.round(215 * shade);
    const g = Math.round(118 * shade);
    const bl = Math.round(62 * shade);
    ctx.fillStyle = `rgb(${r},${g},${bl})`;
    ctx.strokeStyle = "rgba(42, 18, 8, 0.35)";
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(c[0], c[1]);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  if (blade && bladeActive) {
    const bp = project3([blade[0], blade[1] - 1.0, blade[2]], state.yaw, state.pitch, state.dist, cx, cy, scale);
    ctx.save();
    ctx.strokeStyle = "#f7cc83";
    ctx.fillStyle = "rgba(255, 224, 166, 0.85)";
    ctx.shadowColor = "#d99543";
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(bp[0], bp[1], 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  if (state.liveCloth) {
    return `LIVE TEAR · ${state.liveCloth.cutCount} cut · ${tris.length} tris`;
  }
  return `Frame ${fi + 1}/${data.frames.length} · ${tris.length} tris (drag to slice)`;
}

function drawWater(ctx, data, fi, state, w, h) {
  const frame = data.frames[fi];
  const cx = w * 0.5, cy = h * 0.66, scale = Math.min(w, h) * 1.12;
  const [hx, hz] = data.tank_half;
  drawGridFloor(ctx, state.yaw, state.pitch, state.dist, cx, cy, scale, -0.58, 2.3);

  // Tank wireframe edges
  const corners = [
    [-hx,-0.55,-hz],[hx,-0.55,-hz],[hx,-0.55,hz],[-hx,-0.55,hz],
    [-hx,1.45,-hz],[hx,1.45,-hz],[hx,1.45,hz],[-hx,1.45,hz],
  ].map((p) => project3(p, state.yaw, state.pitch, state.dist, cx, cy, scale));
  const edges = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
  ctx.strokeStyle = "rgba(138, 156, 178, 0.35)";
  ctx.lineWidth = 1.2;
  for (const [a, b] of edges) {
    ctx.beginPath();
    ctx.moveTo(corners[a][0], corners[a][1]);
    ctx.lineTo(corners[b][0], corners[b][1]);
    ctx.stroke();
  }

  // Brass deflector pillar
  const [px, , pr] = data.pillar;
  const pBot = project3([px, -0.55, 0], state.yaw, state.pitch, state.dist, cx, cy, scale);
  const pTop = project3([px, 0.72, 0], state.yaw, state.pitch, state.dist, cx, cy, scale);
  const pRad = (pr * scale) / Math.max(1.2, pBot[2]);
  ctx.save();
  ctx.fillStyle = "rgba(217, 149, 67, 0.25)";
  ctx.strokeStyle = "#d99543";
  ctx.lineWidth = 1.6;
  ctx.fillRect(pBot[0] - pRad, pTop[1], pRad * 2, pBot[1] - pTop[1]);
  ctx.beginPath();
  ctx.ellipse(pTop[0], pTop[1], pRad, pRad * 0.35, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Depth-sorted water spheres
  const drops = frame.particles
    .map((p) => project3([p[0], p[1] - 0.55, p[2]], state.yaw, state.pitch, state.dist, cx, cy, scale))
    .sort((a, b) => b[2] - a[2]);
  for (const d of drops) {
    const r = Math.max(2.6, (data.particle_radius * 1.15 * scale) / Math.max(1.2, d[2]));
    const grad = ctx.createRadialGradient(d[0] - r * 0.35, d[1] - r * 0.35, r * 0.1, d[0], d[1], r);
    grad.addColorStop(0, "#d8f5ff");
    grad.addColorStop(0.42, "#389fdf");
    grad.addColorStop(1, "#0d3962");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(d[0], d[1], r, 0, Math.PI * 2);
    ctx.fill();
  }
  return `Frame ${fi + 1}/${data.frames.length} · ${drops.length} SPH spheres`;
}

function drawOrbits(ctx, data, fi, state, w, h) {
  const cx = w * 0.5, cy = h * 0.52, scale = Math.min(w, h) * 1.05;
  drawGridFloor(ctx, state.yaw, state.pitch, state.dist, cx, cy, scale, -1.25, 2.8);
  const colors = [
    ["#f6b868", "#d99543"],
    ["#8dd3fa", "#3d95cf"],
    ["#f28478", "#d44d41"],
  ];
  const nBodies = data.radii.length;
  for (let b = 0; b < nBodies; b++) {
    const [hi, mid] = colors[b % colors.length];
    ctx.strokeStyle = mid;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    for (let k = 0; k <= fi; k++) {
      const p = project3(data.frames[k].bodies[b], state.yaw, state.pitch, state.dist, cx, cy, scale);
      if (k === 0) ctx.moveTo(p[0], p[1]);
      else ctx.lineTo(p[0], p[1]);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    const head = project3(data.frames[fi].bodies[b], state.yaw, state.pitch, state.dist, cx, cy, scale);
    const r = Math.max(5, (data.radii[b] * scale) / Math.max(1.2, head[2]));
    const grad = ctx.createRadialGradient(head[0] - r * 0.3, head[1] - r * 0.3, r * 0.1, head[0], head[1], r * 1.5);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.35, hi);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(head[0], head[1], r * 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  return `Frame ${fi + 1}/${data.frames.length} · ${nBodies} bodies · drift ${data.stats?.energy_drift ?? ""}`;
}

function drawTesseract(ctx, data, fi, state, w, h) {
  const frame = data.frames[fi];
  const cx = w * 0.5, cy = h * 0.52, scale = Math.min(w, h) * 1.05;
  drawGridFloor(ctx, state.yaw, state.pitch, state.dist, cx, cy, scale, -1.65, 2.8);
  const pts = frame.verts3.map((v) => project3(v, state.yaw, state.pitch, state.dist, cx, cy, scale));
  for (const [a, b] of data.edges) {
    const wd = 0.5 * (frame.w[a] + frame.w[b]);
    ctx.strokeStyle = wd < 0 ? "rgba(217, 149, 67, 0.92)" : "rgba(130, 190, 232, 0.65)";
    ctx.lineWidth = wd < 0 ? 2.1 : 1.3;
    ctx.beginPath();
    ctx.moveTo(pts[a][0], pts[a][1]);
    ctx.lineTo(pts[b][0], pts[b][1]);
    ctx.stroke();
  }
  for (const sp of frame.slice || []) {
    const p = project3(sp, state.yaw, state.pitch, state.dist, cx, cy, scale);
    ctx.fillStyle = "#f4be75";
    ctx.beginPath();
    ctx.arc(p[0], p[1], 4.2, 0, Math.PI * 2);
    ctx.fill();
  }
  return `Frame ${fi + 1}/${data.frames.length} · C1 ${frame.c1?.toFixed?.(3) ?? "18.38"}`;
}

function drawRegge(ctx, data, fi, state, w, h) {
  const frame = data.frames[fi];
  const cx = w * 0.5, cy = h * 0.52, scale = Math.min(w, h) * 1.25;
  drawGridFloor(ctx, state.yaw, state.pitch, state.dist, cx, cy, scale, -1.15, 2.2);
  const pts = frame.pts3.map((v) => project3(v, state.yaw, state.pitch, state.dist, cx, cy, scale));
  for (const [u, v, fx] of data.edges) {
    ctx.strokeStyle = fx ? "rgba(140, 154, 174, 0.42)" : "rgba(235, 166, 78, 0.95)";
    ctx.lineWidth = fx ? 1.1 : 2.6;
    ctx.beginPath();
    ctx.moveTo(pts[u][0], pts[u][1]);
    ctx.lineTo(pts[v][0], pts[v][1]);
    ctx.stroke();
  }
  const [hr, hg, hb] = frame.hinge_rgb || [217, 149, 67];
  const [h0, h1, h2] = data.hinge;
  ctx.fillStyle = `rgba(${hr},${hg},${hb},0.35)`;
  ctx.beginPath();
  ctx.moveTo(pts[h0][0], pts[h0][1]);
  ctx.lineTo(pts[h1][0], pts[h1][1]);
  ctx.lineTo(pts[h2][0], pts[h2][1]);
  ctx.closePath();
  ctx.fill();
  return `Frame ${fi + 1}/${data.frames.length} · deficit ${frame.deficit?.toFixed?.(4) ?? ""}`;
}

function renderBayCanvas(bay) {
  if (!bay.data || !bay.canvas) return;
  const rect = bay.canvas.getBoundingClientRect();
  const w = Math.max(320, Math.round(rect.width || 640));
  const h = Math.max(180, Math.round(rect.height || 360));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (bay.canvas.width !== Math.round(w * dpr) || bay.canvas.height !== Math.round(h * dpr)) {
    bay.canvas.width = Math.round(w * dpr);
    bay.canvas.height = Math.round(h * dpr);
  }
  const ctx = bay.canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.35, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  bg.addColorStop(0, "#151a22");
  bg.addColorStop(1, "#07090d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const fi = Math.max(0, Math.min(bay.data.frames.length - 1, Math.floor(bay.frameIdx)));
  let status = "";
  const slug = bay.demo.slug;
  if (slug === "wrecking-ball") status = drawWreckingBall(ctx, bay.data, fi, bay, w, h);
  else if (slug === "fabric-cut") status = drawFabricCut(ctx, bay.data, fi, bay, w, h);
  else if (slug === "water-particles") status = drawWater(ctx, bay.data, fi, bay, w, h);
  else if (slug === "two-body-orbit" || slug === "three-body") status = drawOrbits(ctx, bay.data, fi, bay, w, h);
  else if (slug === "euler-arnold-4d") status = drawTesseract(ctx, bay.data, fi, bay, w, h);
  else if (slug === "regge-curvature-star") status = drawRegge(ctx, bay.data, fi, bay, w, h);
  bay.readout.textContent = status;
}

/* ---------- Build a single integrated skeuomorphic hardware bay ---------- */
function buildBay(demo, options = {}) {
  const isWide = Boolean(options.wide);
  const card = el("article", { class: `chassis bay-card${isWide ? " bay-wide" : ""}` });
  addScrews(card);

  const led = el("span", { class: `led ${demo.category === "core" ? "led-sapphire" : "led-amber"} led-sm`, "aria-hidden": "true" });
  const btnCycles = el("button", { type: "button", class: "rocker-btn", "aria-pressed": "true", text: "Cycles" });
  const btnLive = el("button", { type: "button", class: "rocker-btn is-live", "aria-pressed": "false", text: "Live Sim" });

  const head = el("div", { class: "bezel-head" }, [
    el("div", { class: "bezel-title" }, [
      led,
      el("span", { class: "mono", text: `BAY ${demo.index} · ${demo.category === "core" ? "4D CORE" : "PHYSICS"}` }),
    ]),
    el("div", { class: "rocker", role: "group", "aria-label": `${demo.title} viewport mode` }, [btnCycles, btnLive]),
  ]);
  card.appendChild(head);

  const screen = el("div", { class: "optical-screen" });
  let mediaEl;
  if (demo.video) {
    mediaEl = el("video", {
      src: `./${demo.video}`,
      poster: demo.image ? `./${demo.image}` : undefined,
      autoplay: true,
      muted: true,
      loop: true,
      playsinline: true,
      preload: "metadata",
      "aria-label": `Blender Cycles animation of ${demo.title}`,
    });
  } else {
    mediaEl = el("img", {
      src: demo.image ? `./${demo.image}` : "",
      alt: `Blender Cycles render of ${demo.title}`,
      loading: "lazy",
    });
  }
  const canvas = el("canvas", {
    class: demo.slug === "fabric-cut" ? "cut-cursor" : "",
    hidden: true,
    "aria-label": `Interactive simulation viewport for ${demo.title}`,
  });
  const glare = el("div", { class: "screen-glare", "aria-hidden": "true" });
  const hint = el("div", {
    class: "screen-caption mono",
    hidden: true,
    text: demo.slug === "fabric-cut" ? "Drag across fabric to slice · Live PBD" : "Drag to orbit · Live Engine JSON",
  });
  screen.append(mediaEl, canvas, glare, hint);

  // Transport deck (active in Live Sim mode)
  const playBtn = el("button", { type: "button", class: "transport-btn", text: "Pause", "aria-label": "Play or pause simulation" });
  const resetBtn = el("button", { type: "button", class: "transport-btn", text: "Reset", "aria-label": "Reset simulation" });
  const cutBtn = demo.slug === "fabric-cut"
    ? el("button", { type: "button", class: "transport-btn btn-cut", text: "Interactive Cut", "aria-pressed": "false" })
    : null;
  const scrubber = el("input", {
    type: "range",
    class: "transport-scrubber",
    min: "0",
    max: String(Math.max(1, (demo.frames || 100) - 1)),
    value: "0",
    "aria-label": `${demo.title} frame scrubber`,
  });
  const readout = el("span", { class: "transport-readout", text: `${demo.frames || 0} frames · Cycles ready` });

  const transport = el("div", { class: "transport-deck", hidden: true }, [
    playBtn,
    resetBtn,
    ...(cutBtn ? [cutBtn] : []),
    scrubber,
    readout,
  ]);

  const info = el("div", { class: "bay-info" }, [
    el("div", {}, [
      el("h3", { text: demo.title }),
      el("p", { text: demo.summary }),
    ]),
    el("div", { class: "bay-stats-row" }, statBadgesFor(demo).map((txt) => el("span", { class: "stat-pill", text: txt }))),
  ]);

  if (isWide) {
    const mediaCol = el("div", {}, [screen, transport]);
    card.appendChild(el("div", { class: "bay-body-layout" }, [mediaCol, info]));
  } else {
    card.append(screen, transport, info);
  }

  const bay = {
    demo,
    card,
    led,
    mediaEl,
    canvas,
    hint,
    transport,
    playBtn,
    scrubber,
    readout,
    cutBtn,
    mode: "cycles",
    data: null,
    playing: true,
    frameIdx: 0,
    yaw: demo.slug === "wrecking-ball" ? -0.52 : demo.slug === "fabric-cut" ? -0.22 : -0.45,
    pitch: demo.slug === "two-body-orbit" || demo.slug === "three-body" ? 0.56 : 0.24,
    dist: demo.slug === "wrecking-ball" ? 8.8 : demo.slug === "water-particles" ? 5.6 : 6.2,
    dragging: false,
    lastX: 0,
    lastY: 0,
    liveCloth: null,
  };
  bayStates.set(demo.slug, bay);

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
    transport.hidden = !isLive;

    if (isLive) {
      if (mediaEl.tagName === "VIDEO") mediaEl.pause();
      if (!bay.data) {
        readout.textContent = "Loading simulation…";
        try {
          bay.data = await fetchDemoJson(demo);
          scrubber.max = String(Math.max(1, bay.data.frames.length - 1));
          if (demo.slug === "fabric-cut") bay.frameIdx = 0;
          else if (demo.slug === "wrecking-ball") bay.frameIdx = 26;
          else bay.frameIdx = 0;
        } catch (err) {
          readout.textContent = `Load failed (${err.message})`;
          return;
        }
      }
      renderBayCanvas(bay);
    } else if (mediaEl.tagName === "VIDEO") {
      mediaEl.play().catch(() => {});
    }
  }

  btnCycles.addEventListener("click", () => setMode("cycles"));
  btnLive.addEventListener("click", () => setMode("live"));

  playBtn.addEventListener("click", () => {
    bay.playing = !bay.playing;
    playBtn.textContent = bay.playing ? "Pause" : "Play";
  });

  resetBtn.addEventListener("click", () => {
    bay.frameIdx = 0;
    bay.liveCloth = null;
    if (cutBtn) cutBtn.setAttribute("aria-pressed", "false");
    scrubber.value = "0";
    bay.playing = true;
    playBtn.textContent = "Pause";
    renderBayCanvas(bay);
  });

  if (cutBtn) {
    cutBtn.addEventListener("click", () => {
      if (!bay.data) return;
      if (!bay.liveCloth) {
        bay.liveCloth = createInteractiveCloth(bay.data.frames[0]);
        cutBtn.setAttribute("aria-pressed", "true");
        hint.textContent = "Drag anywhere to tear fabric open · Reset for Rust playback";
      } else {
        bay.liveCloth = null;
        cutBtn.setAttribute("aria-pressed", "false");
        hint.textContent = "Drag across fabric to slice · Live PBD";
      }
      renderBayCanvas(bay);
    });
  }

  scrubber.addEventListener("input", () => {
    bay.liveCloth = null;
    if (cutBtn) cutBtn.setAttribute("aria-pressed", "false");
    bay.frameIdx = Number(scrubber.value);
    bay.playing = false;
    playBtn.textContent = "Play";
    renderBayCanvas(bay);
  });

  canvas.addEventListener("pointerdown", (e) => {
    bay.dragging = true;
    bay.lastX = e.clientX;
    bay.lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    if (demo.slug === "fabric-cut" && bay.data) {
      if (!bay.liveCloth) {
        bay.liveCloth = createInteractiveCloth(bay.data.frames[0]);
        if (cutBtn) cutBtn.setAttribute("aria-pressed", "true");
      }
      const rect = canvas.getBoundingClientRect();
      cutClothAtScreen(bay.liveCloth, e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height, bay.yaw, bay.pitch, bay.dist, Math.min(rect.width, rect.height) * 1.15);
      renderBayCanvas(bay);
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!bay.dragging) return;
    if (demo.slug === "fabric-cut" && bay.liveCloth) {
      const rect = canvas.getBoundingClientRect();
      cutClothAtScreen(bay.liveCloth, e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height, bay.yaw, bay.pitch, bay.dist, Math.min(rect.width, rect.height) * 1.15, 22);
      renderBayCanvas(bay);
      return;
    }
    const dx = e.clientX - bay.lastX;
    const dy = e.clientY - bay.lastY;
    bay.lastX = e.clientX;
    bay.lastY = e.clientY;
    bay.yaw += dx * 0.008;
    bay.pitch = Math.max(-0.55, Math.min(1.15, bay.pitch + dy * 0.007));
    renderBayCanvas(bay);
  });

  canvas.addEventListener("pointerup", () => {
    bay.dragging = false;
  });

  // Pre-warm JSON on hover so Live Sim switches feel instant
  btnLive.addEventListener("pointerenter", () => fetchDemoJson(demo), { once: true });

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
      const slug = btn.dataset.heroSlug;
      const d = bySlug.get(slug);
      if (!d) return;
      buttons.forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      label.textContent = `MON-${d.index} · CYCLES PATH TRACE`;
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
        still.alt = `Blender Cycles render of ${d.title}`;
      }
    });
  });
}

/* ---------- Global animation loop for active Live Sim viewports ---------- */
let lastTs = 0;
function tick(ts) {
  const dt = lastTs ? Math.min(0.04, (ts - lastTs) / 1000) : 0.016;
  lastTs = ts;
  for (const bay of bayStates.values()) {
    if (bay.mode !== "live" || !bay.data) continue;
    if (bay.liveCloth) {
      stepInteractiveCloth(bay.liveCloth, Math.min(0.018, dt));
      renderBayCanvas(bay);
    } else if (bay.playing) {
      const fps = bay.demo.slug === "two-body-orbit" || bay.demo.slug === "three-body" ? 28 : 22;
      bay.frameIdx = (bay.frameIdx + dt * fps) % bay.data.frames.length;
      bay.scrubber.value = String(Math.floor(bay.frameIdx));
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
  } catch (_) {
    /* keep fallback */
  }

  const demos = manifest.demos || [];
  const classic = demos.filter((d) => d.category !== "core");
  const core = demos.filter((d) => d.category === "core");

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
  classic.forEach((demo, idx) => classicSlot.appendChild(buildBay(demo, { wide: idx === 0 })));

  const coreSlot = document.getElementById("core-bays");
  core.forEach((demo) => coreSlot.appendChild(buildBay(demo, { wide: false })));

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
      if (bay.mode === "live" && bay.data) renderBayCanvas(bay);
    }
  });

  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    requestAnimationFrame(tick);
  }
}

init();
