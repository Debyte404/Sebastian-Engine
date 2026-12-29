/* Sebastian Engine — Real-Time Live Browser Physics Engines
 * Zero external deps. True continuous physics for:
 *  - ClothLiveSim  (teal panels + white structural/shear springs + red joints, exact swipe cutting)
 *  - NBodyLiveSim  (4th-order symplectic Yoshida orbital integrator, runs indefinitely)
 *  - WaterLiveSim  (live 3D SPH-like liquid particle tank with brass deflector & wave burst)
 */

(function (global) {
  "use strict";

  function proj3(p, yaw, pitch, dist, cx, cy, scale) {
    const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const x1 = p[0] * cyaw - p[2] * syaw;
    const z1 = p[0] * syaw + p[2] * cyaw;
    const y2 = p[1] * cp - z1 * sp;
    const z2 = p[1] * sp + z1 * cp + dist;
    const inv = scale / Math.max(0.45, z2);
    return [cx + x1 * inv, cy - y2 * inv, z2];
  }

  function segsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
    const ccw = (p1x, p1y, p2x, p2y, p3x, p3y) =>
      (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
    return (
      ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
      ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
    );
  }

  function distToSegmentSq(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay;
    const wx = px - ax, wy = py - ay;
    const l2 = vx * vx + vy * vy;
    if (l2 < 1e-6) return wx * wx + wy * wy;
    const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / l2));
    const dx = px - (ax + t * vx), dy = py - (ay + t * vy);
    return dx * dx + dy * dy;
  }

  function drawGridFloor(ctx, yaw, pitch, dist, cx, cy, scale, floorY, radius, alpha) {
    ctx.save();
    ctx.strokeStyle = `rgba(118, 148, 182, ${alpha})`;
    ctx.lineWidth = 1;
    const steps = 6;
    for (let i = -steps; i <= steps; i++) {
      const t = (i / steps) * radius;
      const a = proj3([-radius, floorY, t], yaw, pitch, dist, cx, cy, scale);
      const b = proj3([radius, floorY, t], yaw, pitch, dist, cx, cy, scale);
      const c = proj3([t, floorY, -radius], yaw, pitch, dist, cx, cy, scale);
      const d = proj3([t, floorY, radius], yaw, pitch, dist, cx, cy, scale);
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

  /* =========================================================
   * 1. PLAYABLE MASS-SPRING CLOTH WITH EXACT JOINT/SPRING CUTTING
   * ========================================================= */
  class ClothLiveSim {
    constructor(cols = 13, rows = 10) {
      this.cols = cols;
      this.rows = rows;
      this.yaw = -0.18;
      this.pitch = 0.14;
      this.dist = 5.4;
      this.windStrength = 1.25;
      this.gravityOn = true;
      this.pinMode = "top"; // "top" | "corners"
      this.tool = "cut";    // "cut" | "grab" | "orbit"
      this.cutTrail = [];
      this.sparks = [];
      this.grabIdx = -1;
      this.t = 0;
      this.reset();
    }

    reset() {
      const cols = this.cols, rows = this.rows;
      const width = 3.0, height = 2.25;
      this.nodes = [];
      this.springs = [];
      this.quads = [];
      this.sparks = [];
      this.cutTrail = [];
      this.grabIdx = -1;
      this.cutCount = 0;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const u = c / (cols - 1);
          const v = r / (rows - 1);
          const x = (u - 0.5) * width;
          const y = 1.18 - v * height;
          const z = (Math.sin(u * Math.PI * 2) * 0.04) * v;
          this.nodes.push({ x, y, z, ox: x, oy: y, oz: z, pinned: this._isPinned(r, c) });
        }
      }

      const idx = (r, c) => r * cols + c;
      const addSpring = (a, b, kind) => {
        const na = this.nodes[a], nb = this.nodes[b];
        this.springs.push({
          a, b, kind,
          rest: Math.hypot(nb.x - na.x, nb.y - na.y, nb.z - na.z),
          alive: true,
        });
      };

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (c + 1 < cols) addSpring(idx(r, c), idx(r, c + 1), "struct");
          if (r + 1 < rows) addSpring(idx(r, c), idx(r + 1, c), "struct");
          if (r + 1 < rows && c + 1 < cols) {
            const a = idx(r, c), b = idx(r, c + 1), d = idx(r + 1, c), e = idx(r + 1, c + 1);
            addSpring(a, e, "shear");
            addSpring(b, d, "shear");
            this.quads.push({ a, b, d, e, alive: true });
          }
        }
      }
      this.totalSprings = this.springs.length;
    }

    _isPinned(r, c) {
      if (r !== 0) return false;
      if (this.pinMode === "corners") return c === 0 || c === this.cols - 1 || c === Math.floor(this.cols / 2);
      return true;
    }

    setPinMode(mode) {
      this.pinMode = mode;
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          this.nodes[r * this.cols + c].pinned = this._isPinned(r, c);
        }
      }
    }

    step(dt) {
      const h = Math.min(0.02, Math.max(0.004, dt));
      this.t += h;
      const g = this.gravityOn ? -8.5 : 0.0;
      const breeze = this.windStrength;

      for (let i = 0; i < this.nodes.length; i++) {
        const n = this.nodes[i];
        if (n.pinned || i === this.grabIdx) continue;
        const vx = (n.x - n.ox) * 0.988;
        const vy = (n.y - n.oy) * 0.988;
        const vz = (n.z - n.oz) * 0.988;
        n.ox = n.x; n.oy = n.y; n.oz = n.z;
        const wForce = breeze * (0.75 + 0.65 * Math.sin(this.t * 2.2 + n.x * 1.6 + n.y * 0.9));
        n.x += vx + Math.sin(this.t * 1.1 + n.y * 1.4) * breeze * 0.14 * h * h;
        n.y += vy + g * h * h;
        n.z += vz + wForce * h * h;
        if (n.y < -1.25) {
          n.y = -1.25;
          n.oy = n.y;
          n.ox = n.x - (n.x - n.ox) * 0.4;
          n.oz = n.z - (n.z - n.oz) * 0.4;
        }
      }

      // 8 PBD distance constraint iterations keep cloth crisp & snappy
      for (let it = 0; it < 8; it++) {
        for (let i = 0; i < this.springs.length; i++) {
          const sp = this.springs[i];
          if (!sp.alive) continue;
          const a = this.nodes[sp.a], b = this.nodes[sp.b];
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
          const d = Math.hypot(dx, dy, dz) || 1e-6;
          const stiff = sp.kind === "struct" ? 1.0 : 0.82;
          const corr = ((d - sp.rest) / d) * stiff;
          const aFix = a.pinned || sp.a === this.grabIdx;
          const bFix = b.pinned || sp.b === this.grabIdx;
          if (aFix && !bFix) {
            b.x -= dx * corr; b.y -= dy * corr; b.z -= dz * corr;
          } else if (!aFix && bFix) {
            a.x += dx * corr; a.y += dy * corr; a.z += dz * corr;
          } else if (!aFix && !bFix) {
            a.x += dx * corr * 0.5; a.y += dy * corr * 0.5; a.z += dz * corr * 0.5;
            b.x -= dx * corr * 0.5; b.y -= dy * corr * 0.5; b.z -= dz * corr * 0.5;
          }
        }
      }

      // Decay cut trail and sparks
      for (let i = this.cutTrail.length - 1; i >= 0; i--) {
        this.cutTrail[i].life -= h * 4.5;
        if (this.cutTrail[i].life <= 0) this.cutTrail.splice(i, 1);
      }
      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const s = this.sparks[i];
        s.x += s.vx * h;
        s.y += s.vy * h;
        s.vy += 190 * h;
        s.life -= h * 2.6;
        if (s.life <= 0) this.sparks.splice(i, 1);
      }
    }

    _viewParams(w, h) {
      const cx = w * 0.5;
      const cy = h * 0.49;
      const scale = Math.min(w, h) * 1.48;
      return { cx, cy, scale };
    }

    cutSegment(x0, y0, x1, y1, w, h) {
      const { cx, cy, scale } = this._viewParams(w, h);
      this.cutTrail.push({ x0, y0, x1, y1, life: 1.0 });
      const projected = this.nodes.map((n) => proj3([n.x, n.y, n.z], this.yaw, this.pitch, this.dist, cx, cy, scale));
      let newlyCut = 0;

      for (const sp of this.springs) {
        if (!sp.alive) continue;
        const pa = projected[sp.a], pb = projected[sp.b];
        const hit =
          segsIntersect(x0, y0, x1, y1, pa[0], pa[1], pb[0], pb[1]) ||
          distToSegmentSq(x1, y1, pa[0], pa[1], pb[0], pb[1]) < 64;
        if (hit) {
          sp.alive = false;
          newlyCut++;
          const mx = 0.5 * (pa[0] + pb[0]), my = 0.5 * (pa[1] + pb[1]);
          for (let k = 0; k < 2; k++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 40 + Math.random() * 110;
            this.sparks.push({ x: mx, y: my, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 40, life: 1.0 });
          }
        }
      }

      if (newlyCut > 0) {
        this.cutCount += newlyCut;
        const aliveEdge = new Set();
        for (const sp of this.springs) {
          if (sp.alive) aliveEdge.add(sp.a < sp.b ? `${sp.a}_${sp.b}` : `${sp.b}_${sp.a}`);
        }
        const ok = (u, v) => aliveEdge.has(u < v ? `${u}_${v}` : `${v}_${u}`);
        for (const q of this.quads) {
          q.alive = ok(q.a, q.b) && ok(q.a, q.d) && ok(q.b, q.e) && ok(q.d, q.e);
        }
      }
      return newlyCut;
    }

    grabStart(sx, sy, w, h) {
      const { cx, cy, scale } = this._viewParams(w, h);
      let best = -1, bestD2 = 28 * 28;
      for (let i = 0; i < this.nodes.length; i++) {
        const n = this.nodes[i];
        const p = proj3([n.x, n.y, n.z], this.yaw, this.pitch, this.dist, cx, cy, scale);
        const d2 = (p[0] - sx) ** 2 + (p[1] - sy) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = i;
        }
      }
      this.grabIdx = best;
    }

    grabMove(sx, sy, w, h) {
      if (this.grabIdx < 0) return;
      const n = this.nodes[this.grabIdx];
      const { cx, cy, scale } = this._viewParams(w, h);
      const p = proj3([n.x, n.y, n.z], this.yaw, this.pitch, this.dist, cx, cy, scale);
      const invZ = p[2] / scale;
      const cyaw = Math.cos(this.yaw), syaw = Math.sin(this.yaw);
      const dx = (sx - cx) * invZ;
      const dy = -(sy - cy) * invZ;
      // Move roughly in the view plane
      n.x = dx * cyaw;
      n.y = dy + 0.12;
      n.z = -dx * syaw;
      n.ox = n.x; n.oy = n.y; n.oz = n.z;
    }

    grabEnd() {
      this.grabIdx = -1;
    }

    sliceHorizontal() {
      let cut = 0;
      const midRow = Math.floor(this.rows * 0.48);
      for (const sp of this.springs) {
        if (!sp.alive) continue;
        const ra = Math.floor(sp.a / this.cols), rb = Math.floor(sp.b / this.cols);
        const ca = sp.a % this.cols, cb = sp.b % this.cols;
        if ((ra === midRow && rb === midRow + 1) || (rb === midRow && ra === midRow + 1)) {
          if (ca >= 1 && ca <= this.cols - 3 && cb >= 1 && cb <= this.cols - 3) {
            sp.alive = false;
            cut++;
          }
        }
      }
      if (cut > 0) {
        this.cutCount += cut;
        const aliveEdge = new Set();
        for (const sp of this.springs) {
          if (sp.alive) aliveEdge.add(sp.a < sp.b ? `${sp.a}_${sp.b}` : `${sp.b}_${sp.a}`);
        }
        const ok = (u, v) => aliveEdge.has(u < v ? `${u}_${v}` : `${v}_${u}`);
        for (const q of this.quads) {
          q.alive = ok(q.a, q.b) && ok(q.a, q.d) && ok(q.b, q.e) && ok(q.d, q.e);
        }
      }
    }

    render(ctx, w, h) {
      const { cx, cy, scale } = this._viewParams(w, h);
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.36, 12, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      bg.addColorStop(0, "#10212b");
      bg.addColorStop(0.55, "#081017");
      bg.addColorStop(1, "#04070b");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      drawGridFloor(ctx, this.yaw, this.pitch, this.dist, cx, cy, scale, -1.25, 2.8, 0.16);

      // Brass support bar
      const bL = proj3([-1.72, 1.24, 0], this.yaw, this.pitch, this.dist, cx, cy, scale);
      const bR = proj3([1.72, 1.24, 0], this.yaw, this.pitch, this.dist, cx, cy, scale);
      const barGrad = ctx.createLinearGradient(bL[0], bL[1] - 4, bL[0], bL[1] + 4);
      barGrad.addColorStop(0, "#f5cc88");
      barGrad.addColorStop(0.5, "#d99543");
      barGrad.addColorStop(1, "#7b4910");
      ctx.strokeStyle = barGrad;
      ctx.lineWidth = 6.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(bL[0], bL[1]);
      ctx.lineTo(bR[0], bR[1]);
      ctx.stroke();

      const projected = this.nodes.map((n) => proj3([n.x, n.y, n.z], this.yaw, this.pitch, this.dist, cx, cy, scale));

      // Shaded teal-emerald cloth panels (depth-sorted)
      const qList = [];
      for (const q of this.quads) {
        if (!q.alive) continue;
        const z = (projected[q.a][2] + projected[q.b][2] + projected[q.d][2] + projected[q.e][2]) * 0.25;
        qList.push({ q, z });
      }
      qList.sort((u, v) => v.z - u.z);

      for (const { q } of qList) {
        const na = this.nodes[q.a], nb = this.nodes[q.b], nd = this.nodes[q.d];
        const ux = nb.x - na.x, uy = nb.y - na.y, uz = nb.z - na.z;
        const vx = nd.x - na.x, vy = nd.y - na.y, vz = nd.z - na.z;
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        const dot = Math.abs(nx * 0.35 + ny * 0.38 + nz * 0.85);
        const shade = 0.42 + dot * 0.58;
        const r = Math.round(12 * shade);
        const g = Math.round(138 * shade);
        const b = Math.round(134 * shade);
        ctx.fillStyle = `rgba(${r},${g},${b},0.88)`;
        const pa = projected[q.a], pb = projected[q.b], pe = projected[q.e], pd = projected[q.d];
        ctx.beginPath();
        ctx.moveTo(pa[0], pa[1]);
        ctx.lineTo(pb[0], pb[1]);
        ctx.lineTo(pe[0], pe[1]);
        ctx.lineTo(pd[0], pd[1]);
        ctx.closePath();
        ctx.fill();
      }

      // Crisp white structural + diagonal shear springs (directly matching user reference!)
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(232, 244, 248, 0.74)";
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      for (const sp of this.springs) {
        if (!sp.alive || sp.kind !== "shear") continue;
        const pa = projected[sp.a], pb = projected[sp.b];
        ctx.moveTo(pa[0], pa[1]);
        ctx.lineTo(pb[0], pb[1]);
      }
      ctx.stroke();

      ctx.strokeStyle = "rgba(255, 255, 255, 0.94)";
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      for (const sp of this.springs) {
        if (!sp.alive || sp.kind !== "struct") continue;
        const pa = projected[sp.a], pb = projected[sp.b];
        ctx.moveTo(pa[0], pa[1]);
        ctx.lineTo(pb[0], pb[1]);
      }
      ctx.stroke();

      // Vivid red spherical joint nodes (gold-ringed for pinned anchors)
      const nodeRad = Math.max(2.6, Math.min(5.2, scale / 138));
      for (let i = 0; i < this.nodes.length; i++) {
        const n = this.nodes[i];
        const p = projected[i];
        const rad = n.pinned ? nodeRad * 1.2 : i === this.grabIdx ? nodeRad * 1.45 : nodeRad;
        ctx.fillStyle = n.pinned ? "#f5be6b" : "#ff362e";
        ctx.beginPath();
        ctx.arc(p[0], p[1], rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.6)";
        ctx.beginPath();
        ctx.arc(p[0] - rad * 0.3, p[1] - rad * 0.3, rad * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }

      // Luminous laser cut trail
      for (const tr of this.cutTrail) {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 198, 102, ${Math.min(1, tr.life)})`;
        ctx.shadowColor = "#ff9d3b";
        ctx.shadowBlur = 14;
        ctx.lineWidth = 3.2 * tr.life;
        ctx.beginPath();
        ctx.moveTo(tr.x0, tr.y0);
        ctx.lineTo(tr.x1, tr.y1);
        ctx.stroke();
        ctx.restore();
      }

      for (const s of this.sparks) {
        ctx.fillStyle = `rgba(255, 224, 150, ${Math.max(0, s.life)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 2.2 * s.life, 0, Math.PI * 2);
        ctx.fill();
      }

      return `${this.nodes.length} joints · ${this.cutCount} springs cut · ${qList.length} intact quads`;
    }
  }

  /* =========================================================
   * 2. INDEFINITE 4TH-ORDER SYMPLECTIC YOSHIDA N-BODY PLANET SIM
   * ========================================================= */
  const Y_W1 = 1 / (2 - Math.pow(2, 1 / 3));
  const Y_W0 = -Math.pow(2, 1 / 3) * Y_W1;
  const Y_C = [Y_W1 * 0.5, (Y_W0 + Y_W1) * 0.5, (Y_W0 + Y_W1) * 0.5, Y_W1 * 0.5];
  const Y_D = [Y_W1, Y_W0, Y_W1];

  class NBodyLiveSim {
    constructor(preset = "two-body") {
      this.preset = preset;
      this.yaw = -0.45;
      this.pitch = 0.42;
      this.dist = preset === "two-body" ? 6.4 : 6.1;
      this.speed = 1.0;
      this.gravity = 1.0;
      this.showTrails = true;
      this.softening = 0.22;
      this.stars = Array.from({ length: 220 }, () => {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        return {
          x: Math.sin(phi) * Math.cos(theta) * 14,
          y: Math.cos(phi) * 14,
          z: Math.sin(phi) * Math.sin(theta) * 14,
          size: 0.6 + Math.random() * 1.4,
          phase: Math.random() * Math.PI * 2,
        };
      });
      this.reset(preset);
    }

    reset(preset = this.preset) {
      this.preset = preset;
      this.elapsed = 0;
      this.maxTrail = 240;

      if (preset === "two-body") {
        // Unequal-mass binary star & ice exoplanet around exact barycenter (0,0,0)
        const m1 = 2.4, m2 = 0.72, r = 2.25;
        const r1 = -r * (m2 / (m1 + m2));
        const r2 = r * (m1 / (m1 + m2));
        const vCirc = Math.sqrt((m1 + m2) / r);
        const v1 = -vCirc * (m2 / (m1 + m2)) * 0.94;
        const v2 = vCirc * (m1 / (m1 + m2)) * 0.94;
        this.bodies = [
          { m: m1, r: 0.36, pos: [r1, 0, 0], vel: [0, 0.08, v1], colors: ["#fff6d4", "#ffad42", "#d95f18"], glow: "rgba(255,168,66,0.45)", label: "Star A", trail: [] },
          { m: m2, r: 0.20, pos: [r2, 0, 0], vel: [0, -0.26, v2], colors: ["#eafaff", "#48b6f7", "#124c91"], glow: "rgba(72,182,247,0.45)", label: "Planet B", trail: [] },
        ];
      } else if (preset === "figure-eight") {
        // Chenciner-Montgomery 3-body figure-eight with gentle 3D inclination
        const vx = 0.466203685, vy = 0.43236573;
        this.bodies = [
          { m: 1, r: 0.21, pos: [-0.97000436, 0.24308753, 0.0], vel: [vx, vy, 0.03], colors: ["#fff4d6", "#ffb042", "#d96314"], glow: "rgba(255,172,62,0.45)", label: "Alpha", trail: [] },
          { m: 1, r: 0.19, pos: [0.97000436, -0.24308753, 0.0], vel: [vx, vy, -0.03], colors: ["#e6f8ff", "#49b8fa", "#145799"], glow: "rgba(73,184,250,0.45)", label: "Beta", trail: [] },
          { m: 1, r: 0.20, pos: [0.0, 0.0, 0.0], vel: [-2 * vx, -2 * vy, 0.0], colors: ["#ffe8e6", "#ff5f57", "#a81920"], glow: "rgba(255,95,87,0.45)", label: "Gamma", trail: [] },
        ];
        // Scale visually slightly larger for comfortable framing
        for (const b of this.bodies) {
          b.pos = b.pos.map((c) => c * 1.45);
          b.vel = b.vel.map((c) => c / Math.sqrt(1.45));
        }
      } else if (preset === "lagrange") {
        const R = 1.65, w = Math.sqrt(1.0 / (R * R * R * Math.sqrt(3) / 3)) * 0.96;
        const specs = [
          ["#fff4d6", "#ffb042", "#d96314", "rgba(255,172,62,0.45)"],
          ["#e6f8ff", "#49b8fa", "#145799", "rgba(73,184,250,0.45)"],
          ["#ffe8e6", "#ff5f57", "#a81920", "rgba(255,95,87,0.45)"],
        ];
        this.bodies = specs.map((s, i) => {
          const a = (i * 2 * Math.PI) / 3;
          return {
            m: 1.0, r: 0.22,
            pos: [Math.cos(a) * R, Math.sin(a * 2) * 0.05, Math.sin(a) * R],
            vel: [-Math.sin(a) * R * w, 0, Math.cos(a) * R * w],
            colors: s.slice(0, 3), glow: s[3], label: `B${i + 1}`, trail: [],
          };
        });
      } else {
        // Chaotic triple
        this.bodies = [
          { m: 1.25, r: 0.24, pos: [-1.45, 0.22, -0.35], vel: [0.18, 0.05, 0.62], colors: ["#fff4d6", "#ffb042", "#d96314"], glow: "rgba(255,172,62,0.45)", label: "Alpha", trail: [] },
          { m: 0.95, r: 0.20, pos: [1.35, -0.18, 0.42], vel: [-0.28, 0.14, -0.68], colors: ["#e6f8ff", "#49b8fa", "#145799"], glow: "rgba(73,184,250,0.45)", label: "Beta", trail: [] },
          { m: 1.0, r: 0.21, pos: [0.05, 0.65, -0.25], vel: [0.05, -0.20, -0.12], colors: ["#ffe8e6", "#ff5f57", "#a81920"], glow: "rgba(255,95,87,0.45)", label: "Gamma", trail: [] },
        ];
      }
      this.energy0 = this.computeEnergy();
      this.trailTick = 0;
    }

    _accel(bodies) {
      const G = this.gravity;
      const eps2 = this.softening * this.softening;
      const acc = bodies.map(() => [0, 0, 0]);
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          const dx = bodies[j].pos[0] - bodies[i].pos[0];
          const dy = bodies[j].pos[1] - bodies[i].pos[1];
          const dz = bodies[j].pos[2] - bodies[i].pos[2];
          const r2 = dx * dx + dy * dy + dz * dz + eps2;
          const invR3 = G / (r2 * Math.sqrt(r2));
          acc[i][0] += dx * invR3 * bodies[j].m;
          acc[i][1] += dy * invR3 * bodies[j].m;
          acc[i][2] += dz * invR3 * bodies[j].m;
          acc[j][0] -= dx * invR3 * bodies[i].m;
          acc[j][1] -= dy * invR3 * bodies[i].m;
          acc[j][2] -= dz * invR3 * bodies[i].m;
        }
      }
      return acc;
    }

    computeEnergy() {
      const G = this.gravity, eps2 = this.softening * this.softening;
      let K = 0, U = 0;
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        K += 0.5 * b.m * (b.vel[0] ** 2 + b.vel[1] ** 2 + b.vel[2] ** 2);
        for (let j = i + 1; j < this.bodies.length; j++) {
          const o = this.bodies[j];
          const d = Math.sqrt((o.pos[0] - b.pos[0]) ** 2 + (o.pos[1] - b.pos[1]) ** 2 + (o.pos[2] - b.pos[2]) ** 2 + eps2);
          U -= (G * b.m * o.m) / d;
        }
      }
      return K + U;
    }

    nudge() {
      for (const b of this.bodies) {
        b.vel[0] += (Math.random() - 0.5) * 0.22;
        b.vel[1] += (Math.random() - 0.5) * 0.14;
        b.vel[2] += (Math.random() - 0.5) * 0.22;
      }
      this.energy0 = this.computeEnergy();
    }

    step(dt) {
      const totalDt = Math.min(0.032, dt) * this.speed * 1.15;
      const substeps = 6;
      const h = totalDt / substeps;

      for (let s = 0; s < substeps; s++) {
        for (let k = 0; k < 3; k++) {
          for (const b of this.bodies) {
            b.pos[0] += Y_C[k] * b.vel[0] * h;
            b.pos[1] += Y_C[k] * b.vel[1] * h;
            b.pos[2] += Y_C[k] * b.vel[2] * h;
          }
          const acc = this._accel(this.bodies);
          for (let i = 0; i < this.bodies.length; i++) {
            this.bodies[i].vel[0] += Y_D[k] * acc[i][0] * h;
            this.bodies[i].vel[1] += Y_D[k] * acc[i][1] * h;
            this.bodies[i].vel[2] += Y_D[k] * acc[i][2] * h;
          }
        }
        for (const b of this.bodies) {
          b.pos[0] += Y_C[3] * b.vel[0] * h;
          b.pos[1] += Y_C[3] * b.vel[1] * h;
          b.pos[2] += Y_C[3] * b.vel[2] * h;
        }
      }

      // Soft recentering around barycenter keeps indefinite camera framing pristine
      let M = 0, bx = 0, by = 0, bz = 0;
      for (const b of this.bodies) {
        M += b.m; bx += b.m * b.pos[0]; by += b.m * b.pos[1]; bz += b.m * b.pos[2];
      }
      bx /= M; by /= M; bz /= M;
      for (const b of this.bodies) {
        b.pos[0] -= bx; b.pos[1] -= by; b.pos[2] -= bz;
      }

      // Guard only against chaotic runaway escapes after extreme nudges
      const maxR = Math.max(...this.bodies.map((b) => Math.hypot(b.pos[0], b.pos[1], b.pos[2])));
      if (maxR > 12.0) this.reset(this.preset);

      this.elapsed += totalDt;
      this.trailTick++;
      if (this.trailTick % 2 === 0) {
        for (const b of this.bodies) {
          b.trail.push([b.pos[0], b.pos[1], b.pos[2]]);
          if (b.trail.length > this.maxTrail) b.trail.shift();
        }
      }
      // Subtle slow cinema camera drift
      this.yaw += totalDt * 0.045;
    }

    render(ctx, w, h) {
      const cx = w * 0.5, cy = h * 0.5, scale = Math.min(w, h) * 1.16;

      // Graded deep cosmic backdrop
      const bg = ctx.createRadialGradient(cx, cy * 0.9, 10, cx, cy, Math.max(w, h) * 0.72);
      bg.addColorStop(0, "#101b2e");
      bg.addColorStop(0.55, "#070c17");
      bg.addColorStop(1, "#03050a");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Parallax 3D starfield
      for (const st of this.stars) {
        const p = proj3([st.x, st.y, st.z], this.yaw * 0.4, this.pitch * 0.4, 16, cx, cy, scale * 1.3);
        const tw = 0.45 + 0.45 * Math.sin(this.elapsed * 1.8 + st.phase);
        ctx.fillStyle = `rgba(218, 232, 255, ${tw * 0.72})`;
        ctx.fillRect(p[0], p[1], st.size, st.size);
      }

      // Reference orbital plane ring
      ctx.save();
      ctx.strokeStyle = "rgba(92, 146, 206, 0.22)";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const p = proj3([Math.cos(a) * 2.55, -0.9, Math.sin(a) * 2.55], this.yaw, this.pitch, this.dist, cx, cy, scale);
        if (i === 0) ctx.moveTo(p[0], p[1]);
        else ctx.lineTo(p[0], p[1]);
      }
      ctx.stroke();
      ctx.restore();

      // Luminous tapering orbital trails
      if (this.showTrails) {
        for (const b of this.bodies) {
          if (b.trail.length < 2) continue;
          ctx.lineCap = "round";
          for (let i = 1; i < b.trail.length; i++) {
            const frac = i / b.trail.length;
            const p0 = proj3(b.trail[i - 1], this.yaw, this.pitch, this.dist, cx, cy, scale);
            const p1 = proj3(b.trail[i], this.yaw, this.pitch, this.dist, cx, cy, scale);
            ctx.strokeStyle = b.colors[1];
            ctx.globalAlpha = frac * frac * 0.85;
            ctx.lineWidth = 1.0 + frac * 3.0;
            ctx.beginPath();
            ctx.moveTo(p0[0], p0[1]);
            ctx.lineTo(p1[0], p1[1]);
            ctx.stroke();
          }
          ctx.globalAlpha = 1.0;
        }
      }

      // Depth-sorted luminous bodies
      const sorted = this.bodies
        .map((b) => ({ b, p: proj3(b.pos, this.yaw, this.pitch, this.dist, cx, cy, scale) }))
        .sort((a, b) => b.p[2] - a.p[2]);

      for (const { b, p } of sorted) {
        const r = Math.max(5.5, (b.r * scale) / Math.max(1.2, p[2]));
        // Atmospheric corona glow
        const halo = ctx.createRadialGradient(p[0], p[1], r * 0.3, p[0], p[1], r * 3.4);
        halo.addColorStop(0, b.glow);
        halo.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(p[0], p[1], r * 3.4, 0, Math.PI * 2);
        ctx.fill();

        // Axial-lit solid sphere
        const grad = ctx.createRadialGradient(p[0] - r * 0.32, p[1] - r * 0.34, r * 0.08, p[0], p[1], r);
        grad.addColorStop(0, b.colors[0]);
        grad.addColorStop(0.45, b.colors[1]);
        grad.addColorStop(1, b.colors[2]);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
        ctx.fill();
      }

      const dE = Math.abs(this.computeEnergy() - this.energy0);
      return `LIVE ∞ · t=${this.elapsed.toFixed(1)}s · ΔE=${dE.toExponential(1)}`;
    }
  }

  /* =========================================================
   * 3. LIVE 3D WATER PARTICLE LIQUID TANK
   * ========================================================= */
  class WaterLiveSim {
    constructor(count = 135) {
      this.count = count;
      this.hx = 1.9;
      this.hz = 0.88;
      this.pillar = { x: 0.42, z: 0.0, r: 0.34 };
      this.pr = 0.135;
      this.yaw = -0.45;
      this.pitch = 0.24;
      this.dist = 5.4;
      this.viscosity = 0.22;
      this.reset();
    }

    reset() {
      this.particles = [];
      let i = 0;
      for (let y = 0; y < 9 && i < this.count; y++) {
        for (let x = 0; x < 5 && i < this.count; x++) {
          for (let z = 0; z < 3 && i < this.count; z++) {
            this.particles.push({
              x: -1.55 + x * 0.23 + (Math.random() - 0.5) * 0.04,
              y: 0.22 + y * 0.22,
              z: -0.34 + z * 0.34 + (Math.random() - 0.5) * 0.05,
              vx: 0.4 + Math.random() * 0.25,
              vy: 0,
              vz: (Math.random() - 0.5) * 0.2,
            });
            i++;
          }
        }
      }
      this.t = 0;
    }

    splashWave() {
      for (const p of this.particles) {
        if (p.x < -0.1) {
          p.vy += 3.2 + Math.random() * 1.4;
          p.vx += 2.6 + Math.random() * 1.2;
        }
      }
    }

    step(dt) {
      const h = Math.min(0.018, dt);
      this.t += h;
      const g = -11.5;
      const minD = this.pr * 2.02;
      const minD2 = minD * minD;
      const n = this.particles.length;

      for (const p of this.particles) {
        p.vy += g * h;
        p.vx *= 1 - this.viscosity * 0.035;
        p.vy *= 1 - this.viscosity * 0.02;
        p.vz *= 1 - this.viscosity * 0.035;
        p.x += p.vx * h;
        p.y += p.vy * h;
        p.z += p.vz * h;
      }

      // 2 passes of positional separation + mild velocity smoothing for silky incompressible liquid
      for (let it = 0; it < 2; it++) {
        for (let i = 0; i < n; i++) {
          const a = this.particles[i];
          for (let j = i + 1; j < n; j++) {
            const b = this.particles[j];
            const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > 1e-6 && d2 < minD2) {
              const d = Math.sqrt(d2);
              const nx = dx / d, ny = dy / d, nz = dz / d;
              const overlap = (minD - d) * 0.48;
              a.x -= nx * overlap; a.y -= ny * overlap; a.z -= nz * overlap;
              b.x += nx * overlap; b.y += ny * overlap; b.z += nz * overlap;
              const dv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny + (b.vz - a.vz) * nz;
              if (dv < 0) {
                const imp = dv * 0.45;
                a.vx += imp * nx; a.vy += imp * ny; a.vz += imp * nz;
                b.vx -= imp * nx; b.vy -= imp * ny; b.vz -= imp * nz;
              }
            }
          }
          // Tank walls
          if (a.y < this.pr) { a.y = this.pr; a.vy = Math.abs(a.vy) * 0.25; a.vx *= 0.96; a.vz *= 0.96; }
          if (a.y > 2.2) { a.y = 2.2; a.vy = -Math.abs(a.vy) * 0.2; }
          if (a.x < -this.hx + this.pr) { a.x = -this.hx + this.pr; a.vx = Math.abs(a.vx) * 0.45; }
          if (a.x > this.hx - this.pr) { a.x = this.hx - this.pr; a.vx = -Math.abs(a.vx) * 0.45; }
          if (a.z < -this.hz + this.pr) { a.z = -this.hz + this.pr; a.vz = Math.abs(a.vz) * 0.45; }
          if (a.z > this.hz - this.pr) { a.z = this.hz - this.pr; a.vz = -Math.abs(a.vz) * 0.45; }
          // Brass deflector pillar
          const px = a.x - this.pillar.x, pz = a.z - this.pillar.z;
          const pd = Math.hypot(px, pz);
          const prMin = this.pillar.r + this.pr;
          if (a.y < 1.35 && pd < prMin && pd > 1e-5) {
            const nx = px / pd, nz = pz / pd;
            a.x = this.pillar.x + nx * prMin;
            a.z = this.pillar.z + nz * prMin;
            const vn = a.vx * nx + a.vz * nz;
            if (vn < 0) {
              a.vx -= 1.5 * vn * nx;
              a.vz -= 1.5 * vn * nz;
            }
          }
        }
      }
    }

    render(ctx, w, h) {
      const cx = w * 0.5, cy = h * 0.67, scale = Math.min(w, h) * 1.15;
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.35, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      bg.addColorStop(0, "#10212e");
      bg.addColorStop(1, "#05090e");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      drawGridFloor(ctx, this.yaw, this.pitch, this.dist, cx, cy, scale, -0.55, 2.3, 0.16);
      const corners = [
        [-this.hx,-0.55,-this.hz],[this.hx,-0.55,-this.hz],[this.hx,-0.55,this.hz],[-this.hx,-0.55,this.hz],
        [-this.hx,1.45,-this.hz],[this.hx,1.45,-this.hz],[this.hx,1.45,this.hz],[-this.hx,1.45,this.hz],
      ].map((p) => proj3(p, this.yaw, this.pitch, this.dist, cx, cy, scale));
      const edges = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
      ctx.strokeStyle = "rgba(150, 178, 206, 0.36)";
      ctx.lineWidth = 1.3;
      for (const [a, b] of edges) {
        ctx.beginPath();
        ctx.moveTo(corners[a][0], corners[a][1]);
        ctx.lineTo(corners[b][0], corners[b][1]);
        ctx.stroke();
      }

      // Brass deflector pillar
      const pBot = proj3([this.pillar.x, -0.55, 0], this.yaw, this.pitch, this.dist, cx, cy, scale);
      const pTop = proj3([this.pillar.x, 0.78, 0], this.yaw, this.pitch, this.dist, cx, cy, scale);
      const pRad = (this.pillar.r * scale) / Math.max(1.2, pBot[2]);
      const pGrad = ctx.createLinearGradient(pBot[0] - pRad, 0, pBot[0] + pRad, 0);
      pGrad.addColorStop(0, "#6c3f0e");
      pGrad.addColorStop(0.35, "#f5cc88");
      pGrad.addColorStop(0.68, "#d99543");
      pGrad.addColorStop(1, "#5c340b");
      ctx.fillStyle = pGrad;
      ctx.fillRect(pBot[0] - pRad, pTop[1], pRad * 2, pBot[1] - pTop[1]);
      ctx.fillStyle = "#f3c57c";
      ctx.beginPath();
      ctx.ellipse(pTop[0], pTop[1], pRad, pRad * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();

      // Depth-sorted glossy sapphire spheres
      const list = this.particles
        .map((p) => proj3([p.x, p.y - 0.55, p.z], this.yaw, this.pitch, this.dist, cx, cy, scale))
        .sort((a, b) => b[2] - a[2]);
      for (const d of list) {
        const r = Math.max(3, (this.pr * 1.15 * scale) / Math.max(1.2, d[2]));
        const g = ctx.createRadialGradient(d[0] - r * 0.35, d[1] - r * 0.35, r * 0.08, d[0], d[1], r);
        g.addColorStop(0, "#dff7ff");
        g.addColorStop(0.38, "#31a6ee");
        g.addColorStop(1, "#0b3660");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(d[0], d[1], r, 0, Math.PI * 2);
        ctx.fill();
      }
      return `LIVE · ${this.count} spheres · Click Wave to splash`;
    }
  }

  global.SebastianSims = { proj3, drawGridFloor, ClothLiveSim, NBodyLiveSim, WaterLiveSim };
})(window);
