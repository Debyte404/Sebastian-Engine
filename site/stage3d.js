/* Sebastian Engine — Real-Time 60fps Three.js r172 PBR Physics Engine
 * Powers all 6 interactive 3D scenes with:
 *  - HDR studio environment reflections (RoomEnvironment + PMREMGenerator)
 *  - ACESFilmic cinematic tone mapping & soft PCF shadows
 *  - Procedural canvas textures (masonry clay, brushed slate, radial star coronas)
 *  - Long choreographed & infinite real-time simulations (zero choppy MP4 loops)
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* ---------- Procedural textures (zero external requests) ---------- */
function makeGlowTexture(innerHex, midHex) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0.0, innerHex);
  g.addColorStop(0.28, midHex);
  g.addColorStop(0.65, 'rgba(0,0,0,0.08)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSlateFloorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#14171c';
  ctx.fillRect(0, 0, 512, 512);
  // Subtle organic micro-grain so the studio deck never looks flat
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 16 + Math.floor(Math.random() * 18);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

function makeBrickTexture(baseHex, darkHex) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const s = 1 + Math.random() * 3;
    ctx.fillStyle = Math.random() > 0.45 ? 'rgba(255,220,190,0.06)' : darkHex;
    ctx.fillRect(x, y, s, s);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function disposeGroup(group) {
  group.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m.map && !m.userData?.sharedTex) m.map.dispose();
        if (m.bumpMap && !m.userData?.sharedTex) m.bumpMap.dispose();
        m.dispose();
      }
    }
  });
}

/* ---------- Exact 2D segment intersection for swipe cutting ---------- */
function segsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const ccw = (p1x, p1y, p2x, p2y, p3x, p3y) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

function distSqToSeg(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const wx = px - ax, wy = py - ay;
  const l2 = vx * vx + vy * vy;
  if (l2 < 1e-6) return wx * wx + wy * wy;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / l2));
  return (px - (ax + t * vx)) ** 2 + (py - (ay + t * vy)) ** 2;
}

/* =====================================================================
 * 1. WRECKING BALL VS BRICK WALL (Real 3D Rigid Impulse + 10s Cycle)
 * ===================================================================== */
class WreckingBallScene {
  constructor(shared) {
    this.group = new THREE.Group();
    this.shared = shared;
    this.pullAngle = 1.05; // radians
    this.ballMass = 42;
    this.slowMo = false;
    this.autoLoop = true;
    this.elapsed = 0;
    this.impactBoostTimer = 0;

    // Studio floor with soft shadows
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(18, 64),
      new THREE.MeshStandardMaterial({
        color: 0x3b424d,
        map: shared.slateTex,
        bumpMap: shared.slateTex,
        bumpScale: 0.015,
        roughness: 0.62,
        metalness: 0.18,
        envMapIntensity: 0.32,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.material.userData = { sharedTex: true };
    this.group.add(floor);

    // Subtle steel gantry arch holding the pivot mount
    const gantryMat = new THREE.MeshStandardMaterial({ color: 0x2a303a, metalness: 0.88, roughness: 0.34 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xe2a24c, metalness: 0.94, roughness: 0.20 });
    this.pivotPos = new THREE.Vector3(-0.2, 5.1, 0);
    this.ropeLen = 3.85;

    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 6.2), gantryMat);
    beam.position.set(-0.2, 5.22, 0);
    beam.castShadow = true;
    this.group.add(beam);

    for (const zSide of [-3.0, 3.0]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 5.3, 18), gantryMat);
      leg.position.set(-0.2, 2.65, zSide);
      leg.castShadow = true;
      this.group.add(leg);
    }

    const mount = new THREE.Mesh(new THREE.SphereGeometry(0.18, 24, 16), brassMat);
    mount.position.copy(this.pivotPos);
    this.group.add(mount);

    // Steel cable
    this.cable = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 1, 12),
      new THREE.MeshStandardMaterial({ color: 0x8e98a8, metalness: 0.95, roughness: 0.24 })
    );
    this.cable.castShadow = true;
    this.group.add(this.cable);

    // Heavy chrome wrecking ball
    this.ballRadius = 0.54;
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(this.ballRadius, 40, 28),
      new THREE.MeshPhysicalMaterial({
        color: 0xdce2ea,
        metalness: 0.98,
        roughness: 0.10,
        clearcoat: 0.6,
        clearcoatRoughness: 0.08,
      })
    );
    this.ballMesh.castShadow = true;
    this.ballMesh.receiveShadow = true;
    this.group.add(this.ballMesh);

    // Dust/impact puff particles (pooled sprites)
    this.debris = [];
    this.brickGeo = new RoundedBoxGeometry(0.46, 0.30, 0.58, 3, 0.028);
    this.brickMats = [
      new THREE.MeshStandardMaterial({ map: makeBrickTexture('#b54b30', 'rgba(40,12,6,0.2)'), roughness: 0.74, metalness: 0.04 }),
      new THREE.MeshStandardMaterial({ map: makeBrickTexture('#9e3e27', 'rgba(30,8,4,0.22)'), roughness: 0.78, metalness: 0.04 }),
      new THREE.MeshStandardMaterial({ map: makeBrickTexture('#c75b39', 'rgba(45,16,8,0.18)'), roughness: 0.70, metalness: 0.04 }),
      new THREE.MeshStandardMaterial({ map: makeBrickTexture('#8b3524', 'rgba(26,8,4,0.24)'), roughness: 0.80, metalness: 0.04 }),
    ];

    this.bricks = [];
    this.brickMeshes = [];
    const sparkGeo = new THREE.SphereGeometry(0.045, 6, 6);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xf4c37b });
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(sparkGeo, sparkMat);
      m.visible = false;
      this.group.add(m);
      this.debris.push({ mesh: m, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0 });
    }

    this.reset();
  }

  reset() {
    for (const m of this.brickMeshes) this.group.remove(m);
    this.brickMeshes = [];
    this.bricks = [];

    const rows = 6;
    const bh = 0.304;
    const bz = 0.60;
    for (let r = 0; r < rows; r++) {
      const count = r % 2 === 0 ? 6 : 5;
      const startZ = -((count - 1) * bz) * 0.5;
      for (let c = 0; c < count; c++) {
        const mesh = new THREE.Mesh(this.brickGeo, this.brickMats[(r * 7 + c) % this.brickMats.length]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const pos = new THREE.Vector3(0.0, 0.152 + r * bh, startZ + c * bz);
        mesh.position.copy(pos);
        this.group.add(mesh);
        this.brickMeshes.push(mesh);
        this.bricks.push({
          mesh,
          pos,
          vel: new THREE.Vector3(),
          rot: new THREE.Quaternion(),
          angVel: new THREE.Vector3(),
          asleep: true,
          mass: 1.8,
        });
      }
    }

    this.theta = -this.pullAngle;
    this.omega = 0;
    this.elapsed = 0;
    this.impactDone = false;
    this.impactBoostTimer = 0;
    this._syncPendulum();
    for (const d of this.debris) { d.life = 0; d.mesh.visible = false; }
  }

  launch() {
    this.reset();
    this.omega = 0.25;
  }

  _syncPendulum() {
    const bx = this.pivotPos.x + Math.sin(this.theta) * this.ropeLen;
    const by = this.pivotPos.y - Math.cos(this.theta) * this.ropeLen;
    this.ballMesh.position.set(bx, by, 0);

    const diff = new THREE.Vector3().subVectors(this.ballMesh.position, this.pivotPos);
    this.cable.position.copy(this.pivotPos).addScaledVector(diff, 0.5);
    this.cable.scale.set(1, diff.length(), 1);
    this.cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.clone().normalize());
  }

  _spawnSparks(origin) {
    for (const d of this.debris) {
      d.pos.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.6));
      d.vel.set(1.5 + Math.random() * 4.5, 1.0 + Math.random() * 3.8, (Math.random() - 0.5) * 4.8);
      d.life = 0.6 + Math.random() * 0.8;
      d.mesh.visible = true;
    }
  }

  step(rawDt) {
    this.elapsed += rawDt;
    // Long dramatic 9.5-second choreographed loop with automatic brief slow-mo on impact!
    if (this.autoLoop && this.elapsed > 9.5) {
      this.reset();
      return;
    }
    const impactFactor = this.impactBoostTimer > 0 ? 0.34 : 1.0;
    if (this.impactBoostTimer > 0) this.impactBoostTimer -= rawDt;
    const speedScale = (this.slowMo ? 0.3 : 1.0) * impactFactor;
    const dt = Math.min(0.025, rawDt) * speedScale;
    const sub = 3;
    const h = dt / sub;
    const g = 10.2;

    for (let s = 0; s < sub; s++) {
      // Pendulum ODE
      const alpha = -(g / this.ropeLen) * Math.sin(this.theta) - 0.14 * this.omega;
      this.omega += alpha * h;
      this.theta += this.omega * h;
      this._syncPendulum();

      const bp = this.ballMesh.position;
      const bVel = new THREE.Vector3(
        Math.cos(this.theta) * this.ropeLen * this.omega,
        Math.sin(this.theta) * this.ropeLen * this.omega,
        0
      );

      // Ball vs brick collisions
      for (const b of this.bricks) {
        const diff = new THREE.Vector3().subVectors(b.pos, bp);
        const dist = diff.length();
        const minD = this.ballRadius + 0.34;
        if (dist < minD && dist > 1e-4) {
          if (!this.impactDone) {
            this.impactDone = true;
            this.impactBoostTimer = 0.85; // signature cinema slow-mo moment on shatter!
            this._spawnSparks(bp.clone().addScaledVector(diff.normalize(), this.ballRadius));
          }
          const n = diff.normalize();
          const pen = minD - dist;
          b.pos.addScaledVector(n, pen * 0.92);
          b.asleep = false;
          const relV = new THREE.Vector3().subVectors(b.vel, bVel);
          const vn = relV.dot(n);
          if (vn < 0) {
            const j = (-(1 + 0.35) * vn) / (1 / b.mass + 1 / this.ballMass);
            b.vel.addScaledVector(n, j / b.mass);
            b.vel.x += Math.max(0, bVel.x) * 0.25;
            b.vel.y += 0.3 + Math.random() * 0.55;
            b.angVel.set((Math.random() - 0.5) * 6.5, (Math.random() - 0.5) * 7.5, -4.5 - Math.random() * 4.5);
            this.omega -= (j / (this.ballMass * this.ropeLen)) * 0.65;
          }
        }
      }

      // Brick integration + brick-to-brick knockback + floor contact
      for (let i = 0; i < this.bricks.length; i++) {
        const b = this.bricks[i];
        if (!b.asleep) {
          b.vel.y -= 13.5 * h;
          b.pos.addScaledVector(b.vel, h);
          const dq = new THREE.Quaternion().setFromEuler(new THREE.Euler(b.angVel.x * h, b.angVel.y * h, b.angVel.z * h));
          b.rot.premultiply(dq).normalize();
          b.angVel.multiplyScalar(0.992);

          if (b.pos.y < 0.16) {
            b.pos.y = 0.16;
            if (b.vel.y < -0.5) b.vel.y = -b.vel.y * 0.28;
            else b.vel.y = 0;
            b.vel.x *= 0.90;
            b.vel.z *= 0.90;
            b.angVel.multiplyScalar(0.86);
          }
        }
        // Simple brick-vs-brick chain reaction propagation
        for (let j = i + 1; j < this.bricks.length; j++) {
          const o = this.bricks[j];
          if (b.asleep && o.asleep) continue;
          const dx = o.pos.x - b.pos.x;
          const dy = o.pos.y - b.pos.y;
          const dz = o.pos.z - b.pos.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < 0.25 && d2 > 1e-5) {
            const d = Math.sqrt(d2);
            const nx = dx / d, ny = dy / d, nz = dz / d;
            const ov = (0.50 - d) * 0.42;
            if (!b.asleep) { b.pos.x -= nx * ov; b.pos.y -= ny * ov * 0.4; b.pos.z -= nz * ov; }
            if (!o.asleep) { o.pos.x += nx * ov; o.pos.y += ny * ov * 0.4; o.pos.z += nz * ov; }
            const rvx = o.vel.x - b.vel.x, rvy = o.vel.y - b.vel.y, rvz = o.vel.z - b.vel.z;
            const vn = rvx * nx + rvy * ny + rvz * nz;
            if (vn < -0.2) {
              b.asleep = false;
              o.asleep = false;
              const imp = -vn * 0.52;
              b.vel.x -= nx * imp; b.vel.y -= ny * imp; b.vel.z -= nz * imp;
              o.vel.x += nx * imp; o.vel.y += ny * imp; o.vel.z += nz * imp;
              o.angVel.y += (Math.random() - 0.5) * 3.5;
              o.angVel.z += (Math.random() - 0.5) * 3.5;
            }
          }
        }
        b.mesh.position.copy(b.pos);
        b.mesh.quaternion.copy(b.rot);
      }
    }

    for (const d of this.debris) {
      if (d.life <= 0) continue;
      d.life -= rawDt;
      d.vel.y -= 11 * rawDt;
      d.pos.addScaledVector(d.vel, rawDt);
      if (d.pos.y < 0.04) { d.pos.y = 0.04; d.vel.y = Math.abs(d.vel.y) * 0.3; }
      d.mesh.position.copy(d.pos);
      d.mesh.scale.setScalar(Math.max(0.01, d.life));
      if (d.life <= 0) d.mesh.visible = false;
    }
  }

  getReadout() {
    const moved = this.bricks.filter((b) => !b.asleep).length;
    return `${moved}/${this.bricks.length} bricks active · ${this.ballMass} kg`;
  }

  cameraPreset() {
    return { pos: [5.4, 2.75, 6.2], target: [0.45, 1.35, 0] };
  }
}

/* =====================================================================
 * 2. CUTTABLE FABRIC MESH (Teal Cloth + White Springs + Red Joints)
 * ===================================================================== */
class FabricCutScene {
  constructor(shared) {
    this.group = new THREE.Group();
    this.cols = 15;
    this.rows = 11;
    this.wind = 1.35;
    this.gravityOn = true;
    this.pinMode = 'top';
    this.tool = 'cut'; // 'cut' | 'grab' | 'orbit'
    this.grabIdx = -1;
    this.t = 0;

    // Ground plane
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(14, 48),
      new THREE.MeshStandardMaterial({ color: 0x262f3b, map: shared.slateTex, roughness: 0.72, metalness: 0.12, envMapIntensity: 0.25 })
    );
    floor.position.y = -1.35;
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.material.userData = { sharedTex: true };
    this.group.add(floor);

    // Brass support bar
    const rail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 4.1, 20),
      new THREE.MeshStandardMaterial({ color: 0xe2a24c, metalness: 0.94, roughness: 0.20 })
    );
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, 1.38, 0);
    rail.castShadow = true;
    this.group.add(rail);

    // Teal woven cloth geometry (dynamic index buffer)
    this.clothGeo = new THREE.BufferGeometry();
    this.clothMat = new THREE.MeshPhysicalMaterial({
      color: 0x0a7c7b,
      roughness: 0.42,
      metalness: 0.08,
      clearcoat: 0.14,
      side: THREE.DoubleSide,
    });
    this.clothMesh = new THREE.Mesh(this.clothGeo, this.clothMat);
    this.clothMesh.castShadow = true;
    this.clothMesh.receiveShadow = true;
    this.group.add(this.clothMesh);

    // Crisp white structural & diagonal shear springs
    this.lineGeo = new THREE.BufferGeometry();
    this.lineMat = new THREE.LineBasicMaterial({ color: 0xeaf4f8, transparent: true, opacity: 0.92 });
    this.lineMesh = new THREE.LineSegments(this.lineGeo, this.lineMat);
    this.group.add(this.lineMesh);

    // Vivid glossy red joint spheres (gold for pinned anchors)
    this.jointGeo = new THREE.SphereGeometry(0.044, 12, 10);
    this.jointMat = new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 0.18 });
    this.jointMesh = new THREE.InstancedMesh(this.jointGeo, this.jointMat, this.cols * this.rows);
    this.jointMesh.castShadow = true;
    this.group.add(this.jointMesh);

    this.cutLines = [];
    this.reset();
  }

  _isPinned(r, c) {
    if (r !== 0) return false;
    return this.pinMode === 'corners' ? (c === 0 || c === this.cols - 1 || c === Math.floor(this.cols / 2)) : true;
  }

  setPinMode(mode) {
    this.pinMode = mode;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        this.nodes[r * this.cols + c].pinned = this._isPinned(r, c);
      }
    }
    this._updateJointColors();
  }

  _updateJointColors() {
    const colPinned = new THREE.Color(0xf4be6a);
    const colFree = new THREE.Color(0xff3830);
    for (let i = 0; i < this.nodes.length; i++) {
      this.jointMesh.setColorAt(i, this.nodes[i].pinned ? colPinned : colFree);
    }
    if (this.jointMesh.instanceColor) this.jointMesh.instanceColor.needsUpdate = true;
  }

  reset() {
    this.nodes = [];
    this.springs = [];
    this.quads = [];
    this.cutCount = 0;
    this.grabIdx = -1;
    const w = 3.55, h = 2.48;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const u = c / (this.cols - 1), v = r / (this.rows - 1);
        const x = (u - 0.5) * w;
        const y = 1.32 - v * h;
        const z = Math.sin(u * Math.PI * 2) * 0.05 * v;
        this.nodes.push({ x, y, z, ox: x, oy: y, oz: z, pinned: this._isPinned(r, c) });
      }
    }
    const idx = (r, c) => r * this.cols + c;
    const addSp = (a, b, kind) => {
      const na = this.nodes[a], nb = this.nodes[b];
      this.springs.push({ a, b, kind, rest: Math.hypot(nb.x - na.x, nb.y - na.y, nb.z - na.z), alive: true });
    };
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (c + 1 < this.cols) addSp(idx(r, c), idx(r, c + 1), 'struct');
        if (r + 1 < this.rows) addSp(idx(r, c), idx(r + 1, c), 'struct');
        if (r + 1 < this.rows && c + 1 < this.cols) {
          const a = idx(r, c), b = idx(r, c + 1), d = idx(r + 1, c), e = idx(r + 1, c + 1);
          addSp(a, e, 'shear');
          addSp(b, d, 'shear');
          this.quads.push({ a, b, d, e, alive: true });
        }
      }
    }

    this.posArr = new Float32Array(this.nodes.length * 3);
    this.clothGeo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3));
    this.linePosArr = new Float32Array(this.springs.length * 6);
    this.lineGeo.setAttribute('position', new THREE.BufferAttribute(this.linePosArr, 3));
    this._rebuildTopology();
    this._updateJointColors();
    this._syncBuffers();
  }

  _rebuildTopology() {
    const aliveSet = new Set();
    for (const sp of this.springs) {
      if (sp.alive) aliveSet.add(sp.a < sp.b ? `${sp.a}_${sp.b}` : `${sp.b}_${sp.a}`);
    }
    const ok = (u, v) => aliveSet.has(u < v ? `${u}_${v}` : `${v}_${u}`);
    const indices = [];
    this.intactQuads = 0;
    for (const q of this.quads) {
      q.alive = ok(q.a, q.b) && ok(q.a, q.d) && ok(q.b, q.e) && ok(q.d, q.e);
      if (q.alive) {
        indices.push(q.a, q.d, q.b, q.b, q.d, q.e);
        this.intactQuads++;
      }
    }
    this.clothGeo.setIndex(indices);
  }

  autoSlice() {
    const mid = Math.floor(this.rows * 0.45);
    let cut = 0;
    for (const sp of this.springs) {
      if (!sp.alive) continue;
      const ra = Math.floor(sp.a / this.cols), rb = Math.floor(sp.b / this.cols);
      const ca = sp.a % this.cols, cb = sp.b % this.cols;
      if ((ra === mid && rb === mid + 1) || (rb === mid && ra === mid + 1)) {
        if (ca >= 1 && ca <= this.cols - 3 && cb >= 1 && cb <= this.cols - 3) {
          sp.alive = false; cut++;
        }
      }
    }
    if (cut > 0) {
      this.cutCount += cut;
      this._rebuildTopology();
    }
  }

  _projectToScreen(camera, w, h) {
    const v = new THREE.Vector3();
    return this.nodes.map((n) => {
      v.set(n.x, n.y, n.z).project(camera);
      return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h];
    });
  }

  cutScreenSegment(x0, y0, x1, y1, camera, w, h) {
    const pts = this._projectToScreen(camera, w, h);
    let cut = 0;
    for (const sp of this.springs) {
      if (!sp.alive) continue;
      const pa = pts[sp.a], pb = pts[sp.b];
      if (segsIntersect(x0, y0, x1, y1, pa[0], pa[1], pb[0], pb[1]) || distSqToSeg(x1, y1, pa[0], pa[1], pb[0], pb[1]) < 80) {
        sp.alive = false;
        cut++;
      }
    }
    if (cut > 0) {
      this.cutCount += cut;
      this._rebuildTopology();
    }
    return cut;
  }

  grabStart(x, y, camera, w, h) {
    const pts = this._projectToScreen(camera, w, h);
    let best = -1, bestD = 30 * 30;
    for (let i = 0; i < pts.length; i++) {
      const d = (pts[i][0] - x) ** 2 + (pts[i][1] - y) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
    this.grabIdx = best;
    return best >= 0;
  }

  grabMove(x, y, camera, w, h) {
    if (this.grabIdx < 0) return;
    const n = this.nodes[this.grabIdx];
    const ndc = new THREE.Vector3((x / w) * 2 - 1, -(y / h) * 2 + 1, 0.5);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera({ x: ndc.x, y: ndc.y }, camera);
    const normal = new THREE.Vector3();
    camera.getWorldDirection(normal);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(n.x, n.y, n.z));
    const hit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(plane, hit)) {
      n.x = hit.x; n.y = Math.max(-1.3, hit.y); n.z = hit.z;
      n.ox = n.x; n.oy = n.y; n.oz = n.z;
    }
  }

  grabEnd() { this.grabIdx = -1; }

  step(rawDt) {
    const h = Math.min(0.02, Math.max(0.004, rawDt));
    this.t += h;
    const g = this.gravityOn ? -8.8 : 0;

    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.pinned || i === this.grabIdx) continue;
      const vx = (n.x - n.ox) * 0.986;
      const vy = (n.y - n.oy) * 0.986;
      const vz = (n.z - n.oz) * 0.986;
      n.ox = n.x; n.oy = n.y; n.oz = n.z;
      const wF = this.wind * (0.7 + 0.65 * Math.sin(this.t * 2.1 + n.x * 1.4 + n.y * 0.8));
      n.x += vx + Math.sin(this.t * 1.2 + n.y) * this.wind * 0.16 * h * h;
      n.y += vy + g * h * h;
      n.z += vz + wF * h * h;
      if (n.y < -1.30) {
        n.y = -1.30;
        n.oy = n.y;
        n.ox = n.x - (n.x - n.ox) * 0.42;
        n.oz = n.z - (n.z - n.oz) * 0.42;
      }
    }

    for (let it = 0; it < 8; it++) {
      for (const sp of this.springs) {
        if (!sp.alive) continue;
        const a = this.nodes[sp.a], b = this.nodes[sp.b];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        const stiff = sp.kind === 'struct' ? 1.0 : 0.85;
        const corr = ((d - sp.rest) / d) * stiff;
        const aF = a.pinned || sp.a === this.grabIdx;
        const bF = b.pinned || sp.b === this.grabIdx;
        if (aF && !bF) { b.x -= dx * corr; b.y -= dy * corr; b.z -= dz * corr; }
        else if (!aF && bF) { a.x += dx * corr; a.y += dy * corr; a.z += dz * corr; }
        else if (!aF && !bF) {
          a.x += dx * corr * 0.5; a.y += dy * corr * 0.5; a.z += dz * corr * 0.5;
          b.x -= dx * corr * 0.5; b.y -= dy * corr * 0.5; b.z -= dz * corr * 0.5;
        }
      }
    }
    this._syncBuffers();
  }

  _syncBuffers() {
    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      this.posArr[i * 3] = n.x;
      this.posArr[i * 3 + 1] = n.y;
      this.posArr[i * 3 + 2] = n.z;
      dummy.position.set(n.x, n.y, n.z);
      dummy.scale.setScalar(n.pinned ? 1.18 : i === this.grabIdx ? 1.4 : 1.0);
      dummy.updateMatrix();
      this.jointMesh.setMatrixAt(i, dummy.matrix);
    }
    this.clothGeo.attributes.position.needsUpdate = true;
    this.clothGeo.computeVertexNormals();
    this.jointMesh.instanceMatrix.needsUpdate = true;

    let lp = 0;
    for (const sp of this.springs) {
      if (!sp.alive) continue;
      const a = this.nodes[sp.a], b = this.nodes[sp.b];
      this.linePosArr[lp++] = a.x; this.linePosArr[lp++] = a.y; this.linePosArr[lp++] = a.z;
      this.linePosArr[lp++] = b.x; this.linePosArr[lp++] = b.y; this.linePosArr[lp++] = b.z;
    }
    this.lineGeo.setDrawRange(0, lp / 3);
    this.lineGeo.attributes.position.needsUpdate = true;
  }

  getReadout() {
    return `${this.nodes.length} joints · ${this.cutCount} cut · ${this.intactQuads} quads`;
  }

  cameraPreset() {
    return { pos: [1.5, 0.55, 5.2], target: [0, 0.08, 0] };
  }
}

/* =====================================================================
 * 3. WATER PARTICLE LIQUID (180 Glossy Sapphire Drops + Brass Deflector)
 * ===================================================================== */
class WaterTankScene {
  constructor(shared) {
    this.group = new THREE.Group();
    this.count = 180;
    this.hx = 2.15;
    this.hz = 0.98;
    this.pillar = { x: 0.48, z: 0.0, r: 0.36 };
    this.pr = 0.14;
    this.viscosity = 0.22;
    this.autoWaveTimer = 4.5;

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(14, 48),
      new THREE.MeshStandardMaterial({ color: 0x28323e, map: shared.slateTex, roughness: 0.62, metalness: 0.18, envMapIntensity: 0.28 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.material.userData = { sharedTex: true };
    this.group.add(floor);

    // Sleek steel-rail frame around tank
    const corners = [
      [-this.hx, 0.03, -this.hz], [this.hx, 0.03, -this.hz], [this.hx, 0.03, this.hz], [-this.hx, 0.03, this.hz],
      [-this.hx, 2.25, -this.hz], [this.hx, 2.25, -this.hz], [this.hx, 2.25, this.hz], [-this.hx, 2.25, this.hz],
    ];
    const edges = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
    const railMat = new THREE.MeshStandardMaterial({ color: 0xaab4c4, metalness: 0.94, roughness: 0.20 });
    const railGeo = new THREE.CylinderGeometry(0.025, 0.025, 1, 10);
    for (const [a, b] of edges) {
      const va = new THREE.Vector3(...corners[a]), vb = new THREE.Vector3(...corners[b]);
      const diff = new THREE.Vector3().subVectors(vb, va);
      const m = new THREE.Mesh(railGeo, railMat);
      m.position.copy(va).addScaledVector(diff, 0.5);
      m.scale.set(1, diff.length(), 1);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.clone().normalize());
      m.castShadow = true;
      this.group.add(m);
    }

    // Machined brushed brass deflector pillar
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(this.pillar.r, this.pillar.r, 1.55, 36),
      new THREE.MeshPhysicalMaterial({ color: 0xe6a64c, metalness: 0.95, roughness: 0.18, clearcoat: 0.35 })
    );
    pillar.position.set(this.pillar.x, 0.775, this.pillar.z);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    this.group.add(pillar);

    // Glossy sapphire water spheres
    this.dropMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(this.pr, 16, 12),
      new THREE.MeshPhysicalMaterial({
        color: 0x1e8fe8,
        emissive: 0x06254a,
        emissiveIntensity: 0.35,
        metalness: 0.05,
        roughness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
      }),
      this.count
    );
    this.dropMesh.castShadow = true;
    this.dropMesh.receiveShadow = true;
    this.group.add(this.dropMesh);
    this.reset();
  }

  reset() {
    this.drops = [];
    let i = 0;
    for (let y = 0; y < 9 && i < this.count; y++) {
      for (let x = 0; x < 5 && i < this.count; x++) {
        for (let z = 0; z < 4 && i < this.count; z++) {
          this.drops.push({
            x: -1.78 + x * 0.25 + (Math.random() - 0.5) * 0.04,
            y: 0.24 + y * 0.24,
            z: -0.45 + z * 0.30 + (Math.random() - 0.5) * 0.05,
            vx: 0.75 + Math.random() * 0.4,
            vy: 0,
            vz: (Math.random() - 0.5) * 0.25,
          });
          i++;
        }
      }
    }
    this.autoWaveTimer = 4.2;
    this._sync();
  }

  triggerWave() {
    for (const p of this.drops) {
      if (p.x < 0.1) {
        p.vy += 3.2 + Math.random() * 1.5;
        p.vx += 2.9 + Math.random() * 1.3;
      } else {
        p.vy += 1.4 + Math.random() * 0.8;
        p.vx -= 1.8;
      }
    }
  }

  pourBurst() {
    for (let i = 0; i < 36; i++) {
      const p = this.drops[i];
      p.x = -1.6 + Math.random() * 0.6;
      p.y = 1.9 + Math.random() * 0.35;
      p.z = (Math.random() - 0.5) * 0.8;
      p.vx = 2.6 + Math.random() * 1.2;
      p.vy = -0.5;
    }
  }

  step(rawDt) {
    const dt = Math.min(0.02, rawDt);
    this.autoWaveTimer -= rawDt;
    if (this.autoWaveTimer <= 0) {
      this.autoWaveTimer = 5.0;
      this.triggerWave();
    }
    const minD = this.pr * 2.02, minD2 = minD * minD;
    const n = this.drops.length;
    for (const p of this.drops) {
      p.vy -= 11.8 * dt;
      const damp = 1 - this.viscosity * 0.032;
      p.vx *= damp; p.vy *= (1 - this.viscosity * 0.015); p.vz *= damp;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    for (let it = 0; it < 2; it++) {
      for (let i = 0; i < n; i++) {
        const a = this.drops[i];
        for (let j = i + 1; j < n; j++) {
          const b = this.drops[j];
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > 1e-6 && d2 < minD2) {
            const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, nz = dz / d;
            const ov = (minD - d) * 0.48;
            a.x -= nx * ov; a.y -= ny * ov; a.z -= nz * ov;
            b.x += nx * ov; b.y += ny * ov; b.z += nz * ov;
            const dv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny + (b.vz - a.vz) * nz;
            if (dv < 0) {
              const imp = dv * 0.45;
              a.vx += imp * nx; a.vy += imp * ny; a.vz += imp * nz;
              b.vx -= imp * nx; b.vy -= imp * ny; b.vz -= imp * nz;
            }
          }
        }
        if (a.y < this.pr) { a.y = this.pr; a.vy = Math.abs(a.vy) * 0.25; a.vx *= 0.96; a.vz *= 0.96; }
        if (a.y > 2.25) { a.y = 2.25; a.vy = -Math.abs(a.vy) * 0.2; }
        if (a.x < -this.hx + this.pr) { a.x = -this.hx + this.pr; a.vx = Math.abs(a.vx) * 0.48; }
        if (a.x > this.hx - this.pr) { a.x = this.hx - this.pr; a.vx = -Math.abs(a.vx) * 0.48; }
        if (a.z < -this.hz + this.pr) { a.z = -this.hz + this.pr; a.vz = Math.abs(a.vz) * 0.48; }
        if (a.z > this.hz - this.pr) { a.z = this.hz - this.pr; a.vz = -Math.abs(a.vz) * 0.48; }
        const px = a.x - this.pillar.x, pz = a.z - this.pillar.z;
        const pd = Math.hypot(px, pz), prMin = this.pillar.r + this.pr;
        if (a.y < 1.55 && pd < prMin && pd > 1e-5) {
          const nx = px / pd, nz = pz / pd;
          a.x = this.pillar.x + nx * prMin; a.z = this.pillar.z + nz * prMin;
          const vn = a.vx * nx + a.vz * nz;
          if (vn < 0) { a.vx -= 1.55 * vn * nx; a.vz -= 1.55 * vn * nz; }
        }
      }
    }
    this._sync();
  }

  _sync() {
    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.drops.length; i++) {
      const p = this.drops[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.updateMatrix();
      this.dropMesh.setMatrixAt(i, dummy.matrix);
    }
    this.dropMesh.instanceMatrix.needsUpdate = true;
  }

  getReadout() {
    return `${this.count} liquid spheres · viscosity ${this.viscosity.toFixed(2)}`;
  }

  cameraPreset() {
    return { pos: [3.8, 2.7, 5.4], target: [0.05, 0.85, 0] };
  }
}

/* =====================================================================
 * 4. INDEFINITE 4TH-ORDER SYMPLECTIC N-BODY PLANETS (2-Body & 3-Body)
 * ===================================================================== */
const Y_W1 = 1 / (2 - Math.pow(2, 1 / 3));
const Y_W0 = -Math.pow(2, 1 / 3) * Y_W1;
const Y_C = [Y_W1 * 0.5, (Y_W0 + Y_W1) * 0.5, (Y_W0 + Y_W1) * 0.5, Y_W1 * 0.5];
const Y_D = [Y_W1, Y_W0, Y_W1];

class OrbitsScene {
  constructor(preset = 'figure-eight') {
    this.group = new THREE.Group();
    this.preset = preset;
    this.speed = 1.0;
    this.gravity = 1.0;
    this.showTrails = true;
    this.softening = 0.22;
    this.maxTrail = 240;

    // 3D Starfield sphere
    const starCount = 700;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const t = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const r = 16 + Math.random() * 14;
      starPos[i * 3] = Math.sin(ph) * Math.cos(t) * r;
      starPos[i * 3 + 1] = Math.cos(ph) * r;
      starPos[i * 3 + 2] = Math.sin(ph) * Math.sin(t) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.group.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xcfe2ff, size: 0.085, transparent: true, opacity: 0.72 })));

    // Subtle orbital reference ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.65, 0.008, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0x3f6fa6, transparent: true, opacity: 0.35 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -1.05;
    this.group.add(ring);

    this.bodyMeshes = [];
    this.trailLines = [];
    this.reset(preset);
  }

  reset(preset = this.preset) {
    this.preset = preset;
    this.elapsed = 0;
    this.tickCount = 0;
    for (const m of this.bodyMeshes) this.group.remove(m);
    for (const l of this.trailLines) this.group.remove(l);
    this.bodyMeshes = [];
    this.trailLines = [];

    const specs = preset === 'two-body'
      ? (() => {
          const m1 = 2.4, m2 = 0.72, r = 2.25;
          const r1 = -r * (m2 / (m1 + m2)), r2 = r * (m1 / (m1 + m2));
          const vc = Math.sqrt((m1 + m2) / r) * 0.94;
          return [
            { m: m1, rad: 0.38, pos: [r1, 0, 0], vel: [0, 0.08, -vc * (m2 / (m1 + m2))], color: 0xffa83e, glow: 'rgba(255,168,66,0.9)', mid: 'rgba(255,120,20,0.35)' },
            { m: m2, rad: 0.22, pos: [r2, 0, 0], vel: [0, -0.25, vc * (m1 / (m1 + m2))], color: 0x4db8ff, glow: 'rgba(90,196,255,0.9)', mid: 'rgba(30,120,240,0.35)' },
          ];
        })()
      : preset === 'lagrange'
      ? [0, 1, 2].map((i) => {
          const R = 1.68, w = Math.sqrt(1 / (R * R * R * Math.sqrt(3) / 3)) * 0.97;
          const a = (i * 2 * Math.PI) / 3;
          const cols = [
            [0xffa83e, 'rgba(255,168,66,0.9)', 'rgba(255,120,20,0.35)'],
            [0x4db8ff, 'rgba(90,196,255,0.9)', 'rgba(30,120,240,0.35)'],
            [0xff5b52, 'rgba(255,95,87,0.9)', 'rgba(220,40,40,0.35)'],
          ][i];
          return { m: 1, rad: 0.23, pos: [Math.cos(a) * R, Math.sin(a * 2) * 0.06, Math.sin(a) * R], vel: [-Math.sin(a) * R * w, 0, Math.cos(a) * R * w], color: cols[0], glow: cols[1], mid: cols[2] };
        })
      : preset === 'chaotic-triple'
      ? [
          { m: 1.25, rad: 0.24, pos: [-1.45, 0.22, -0.35], vel: [0.18, 0.05, 0.62], color: 0xffa83e, glow: 'rgba(255,168,66,0.9)', mid: 'rgba(255,120,20,0.35)' },
          { m: 0.95, rad: 0.21, pos: [1.35, -0.18, 0.42], vel: [-0.28, 0.14, -0.68], color: 0x4db8ff, glow: 'rgba(90,196,255,0.9)', mid: 'rgba(30,120,240,0.35)' },
          { m: 1.0, rad: 0.22, pos: [0.05, 0.65, -0.25], vel: [0.05, -0.20, -0.12], color: 0xff5b52, glow: 'rgba(255,95,87,0.9)', mid: 'rgba(220,40,40,0.35)' },
        ]
      : (() => {
          const vx = 0.466203685, vy = 0.43236573, sc = 1.48;
          return [
            { m: 1, rad: 0.22, pos: [-0.97000436 * sc, 0.24308753 * sc, 0], vel: [vx / Math.sqrt(sc), vy / Math.sqrt(sc), 0.028], color: 0xffa83e, glow: 'rgba(255,168,66,0.9)', mid: 'rgba(255,120,20,0.35)' },
            { m: 1, rad: 0.20, pos: [0.97000436 * sc, -0.24308753 * sc, 0], vel: [vx / Math.sqrt(sc), vy / Math.sqrt(sc), -0.028], color: 0x4db8ff, glow: 'rgba(90,196,255,0.9)', mid: 'rgba(30,120,240,0.35)' },
            { m: 1, rad: 0.21, pos: [0, 0, 0], vel: [-2 * vx / Math.sqrt(sc), -2 * vy / Math.sqrt(sc), 0], color: 0xff5b52, glow: 'rgba(255,95,87,0.9)', mid: 'rgba(220,40,40,0.35)' },
          ];
        })();

    this.bodies = specs.map((s, idx) => {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(s.rad, 32, 24),
        new THREE.MeshPhysicalMaterial({
          color: s.color,
          emissive: s.color,
          emissiveIntensity: idx === 0 && preset === 'two-body' ? 1.1 : 0.72,
          roughness: 0.16,
          metalness: 0.15,
          clearcoat: 0.85,
        })
      );
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: makeGlowTexture(s.glow, s.mid), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })
      );
      halo.scale.setScalar(s.rad * 6.5);
      mesh.add(halo);
      if (idx === 0) {
        const pl = new THREE.PointLight(s.color, preset === 'two-body' ? 24 : 10, 18);
        mesh.add(pl);
      }
      mesh.position.set(...s.pos);
      this.group.add(mesh);
      this.bodyMeshes.push(mesh);

      const tGeo = new THREE.BufferGeometry();
      const tPos = new Float32Array(this.maxTrail * 3);
      tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
      tGeo.setDrawRange(0, 0);
      const tLine = new THREE.Line(tGeo, new THREE.LineBasicMaterial({ color: s.color, transparent: true, opacity: 0.85 }));
      this.group.add(tLine);
      this.trailLines.push(tLine);

      return { m: s.m, pos: [...s.pos], vel: [...s.vel], mesh, trail: [], tPos, tGeo, tLine };
    });
    this.energy0 = this._energy();
  }

  _accel() {
    const G = this.gravity, eps2 = this.softening * this.softening;
    const acc = this.bodies.map(() => [0, 0, 0]);
    for (let i = 0; i < this.bodies.length; i++) {
      for (let j = i + 1; j < this.bodies.length; j++) {
        const dx = this.bodies[j].pos[0] - this.bodies[i].pos[0];
        const dy = this.bodies[j].pos[1] - this.bodies[i].pos[1];
        const dz = this.bodies[j].pos[2] - this.bodies[i].pos[2];
        const r2 = dx * dx + dy * dy + dz * dz + eps2;
        const inv = G / (r2 * Math.sqrt(r2));
        acc[i][0] += dx * inv * this.bodies[j].m; acc[i][1] += dy * inv * this.bodies[j].m; acc[i][2] += dz * inv * this.bodies[j].m;
        acc[j][0] -= dx * inv * this.bodies[i].m; acc[j][1] -= dy * inv * this.bodies[i].m; acc[j][2] -= dz * inv * this.bodies[i].m;
      }
    }
    return acc;
  }

  _energy() {
    const G = this.gravity, eps2 = this.softening * this.softening;
    let K = 0, U = 0;
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i];
      K += 0.5 * b.m * (b.vel[0] ** 2 + b.vel[1] ** 2 + b.vel[2] ** 2);
      for (let j = i + 1; j < this.bodies.length; j++) {
        const o = this.bodies[j];
        U -= (G * b.m * o.m) / Math.sqrt((o.pos[0] - b.pos[0]) ** 2 + (o.pos[1] - b.pos[1]) ** 2 + (o.pos[2] - b.pos[2]) ** 2 + eps2);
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
    this.energy0 = this._energy();
  }

  step(rawDt) {
    const total = Math.min(0.032, rawDt) * this.speed * 1.15;
    const h = total / 6;
    for (let s = 0; s < 6; s++) {
      for (let k = 0; k < 3; k++) {
        for (const b of this.bodies) {
          b.pos[0] += Y_C[k] * b.vel[0] * h; b.pos[1] += Y_C[k] * b.vel[1] * h; b.pos[2] += Y_C[k] * b.vel[2] * h;
        }
        const acc = this._accel();
        for (let i = 0; i < this.bodies.length; i++) {
          this.bodies[i].vel[0] += Y_D[k] * acc[i][0] * h;
          this.bodies[i].vel[1] += Y_D[k] * acc[i][1] * h;
          this.bodies[i].vel[2] += Y_D[k] * acc[i][2] * h;
        }
      }
      for (const b of this.bodies) {
        b.pos[0] += Y_C[3] * b.vel[0] * h; b.pos[1] += Y_C[3] * b.vel[1] * h; b.pos[2] += Y_C[3] * b.vel[2] * h;
      }
    }

    let M = 0, cx = 0, cy = 0, cz = 0;
    for (const b of this.bodies) { M += b.m; cx += b.m * b.pos[0]; cy += b.m * b.pos[1]; cz += b.m * b.pos[2]; }
    cx /= M; cy /= M; cz /= M;
    for (const b of this.bodies) {
      b.pos[0] -= cx; b.pos[1] -= cy; b.pos[2] -= cz;
      b.mesh.position.set(b.pos[0], b.pos[1], b.pos[2]);
    }

    if (Math.max(...this.bodies.map((b) => Math.hypot(...b.pos))) > 11.5) this.reset(this.preset);

    this.elapsed += total;
    this.tickCount++;
    if (this.tickCount % 2 === 0) {
      for (const b of this.bodies) {
        b.trail.push([b.pos[0], b.pos[1], b.pos[2]]);
        if (b.trail.length > this.maxTrail) b.trail.shift();
        for (let i = 0; i < b.trail.length; i++) {
          b.tPos[i * 3] = b.trail[i][0];
          b.tPos[i * 3 + 1] = b.trail[i][1];
          b.tPos[i * 3 + 2] = b.trail[i][2];
        }
        b.tGeo.setDrawRange(0, b.trail.length);
        b.tGeo.attributes.position.needsUpdate = true;
      }
    }
    for (const b of this.bodies) b.tLine.visible = this.showTrails;
  }

  getReadout() {
    const dE = Math.abs(this._energy() - this.energy0);
    return `LIVE ∞ · t=${this.elapsed.toFixed(1)}s · ΔE ${dE.toExponential(1)}`;
  }

  cameraPreset() {
    return this.preset === 'two-body'
      ? { pos: [3.2, 2.8, 5.2], target: [0, 0, 0] }
      : { pos: [3.4, 2.4, 5.0], target: [0, 0, 0] };
  }
}

/* =====================================================================
 * 5. 4D EULER-ARNOLD TESSERACT (Driven by real Rust JSON export!)
 * ===================================================================== */
class TesseractScene {
  constructor(data) {
    this.group = new THREE.Group();
    this.data = data;
    this.frameIdx = 0;
    this.speed = 1.0;

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 32, 24),
      new THREE.MeshPhysicalMaterial({ color: 0x0b0d12, metalness: 0.9, roughness: 0.08, clearcoat: 1.0 })
    );
    this.group.add(core);

    this.strutGeo = new THREE.CylinderGeometry(0.032, 0.032, 1, 10);
    this.innerMat = new THREE.MeshStandardMaterial({ color: 0xe6a64c, metalness: 0.94, roughness: 0.18 });
    this.outerMat = new THREE.MeshStandardMaterial({ color: 0x8ea4be, metalness: 0.92, roughness: 0.24 });
    this.struts = this.data.edges.map(() => {
      const m = new THREE.Mesh(this.strutGeo, this.outerMat);
      this.group.add(m);
      return m;
    });

    this.nodeGeo = new THREE.SphereGeometry(0.075, 14, 10);
    this.nodes = Array.from({ length: 16 }, () => {
      const m = new THREE.Mesh(this.nodeGeo, this.outerMat);
      this.group.add(m);
      return m;
    });

    if (this.data.orbit_trail?.length) {
      const pts = this.data.orbit_trail.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      this.group.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x5bb8e8, transparent: true, opacity: 0.72 })));
    }
    this._sync();
  }

  step(rawDt) {
    this.frameIdx = (this.frameIdx + rawDt * 22 * this.speed) % this.data.frames.length;
    this._sync();
  }

  _sync() {
    const f = this.data.frames[Math.floor(this.frameIdx)];
    const v3 = f.verts3.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    for (let i = 0; i < 16; i++) {
      this.nodes[i].position.copy(v3[i]);
      this.nodes[i].material = f.w[i] < 0 ? this.innerMat : this.outerMat;
    }
    const up = new THREE.Vector3(0, 1, 0);
    this.data.edges.forEach(([a, b], idx) => {
      const diff = new THREE.Vector3().subVectors(v3[b], v3[a]);
      const m = this.struts[idx];
      m.position.copy(v3[a]).addScaledVector(diff, 0.5);
      m.scale.set(1, Math.max(0.01, diff.length()), 1);
      m.quaternion.setFromUnitVectors(up, diff.clone().normalize());
      m.material = (f.w[a] + f.w[b]) < 0 ? this.innerMat : this.outerMat;
    });
  }

  getReadout() {
    const f = this.data.frames[Math.floor(this.frameIdx)];
    return `Frame ${Math.floor(this.frameIdx) + 1}/${this.data.frames.length} · C1 ${Number(f.c1 ?? 18.38).toFixed(3)}`;
  }

  cameraPreset() {
    return { pos: [4.2, 2.2, 4.9], target: [0, 0, 0] };
  }
}

/* =====================================================================
 * PUBLIC STAGE CONTROLLER (Single WebGL Context Per Container!)
 * ===================================================================== */
export function createStage(container, options = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07090d);
  scene.fog = new THREE.FogExp2(0x07090d, 0.042);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 80);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enableZoom = !options.heroMode;
  controls.enablePan = !options.heroMode;
  controls.maxDistance = 16;
  controls.minDistance = 2.4;
  controls.maxPolarAngle = Math.PI * 0.49;
  if (options.heroMode) renderer.domElement.style.touchAction = 'pan-y';

  // Cinematic studio light rig
  const key = new THREE.DirectionalLight(0xffe4c2, 2.8);
  key.position.set(6, 9, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 26;
  const sc = 6.5;
  key.shadow.camera.left = -sc; key.shadow.camera.right = sc; key.shadow.camera.top = sc; key.shadow.camera.bottom = -sc;
  key.shadow.bias = -0.0005;
  scene.add(key);

  const rim = new THREE.DirectionalLight(0x7ac0ff, 1.35);
  rim.position.set(-7, 5, -6);
  scene.add(rim);

  const hemi = new THREE.HemisphereLight(0xbcd8ff, 0x161920, 0.45);
  scene.add(hemi);

  const shared = { slateTex: makeSlateFloorTexture() };
  let active = null;
  let activeSlug = null;
  let playing = true;
  let autoOrbit = Boolean(options.autoOrbit);
  let visible = true;
  let disposed = false;
  let pointerDown = false;
  let lastX = 0, lastY = 0;

  function resize() {
    const r = container.getBoundingClientRect();
    const w = Math.max(200, Math.floor(r.width));
    const h = Math.max(160, Math.floor(r.height));
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  const io = new IntersectionObserver((entries) => {
    visible = entries[0]?.isIntersecting ?? true;
  }, { threshold: 0.02 });
  io.observe(container);

  function setScene(slug, extraData = null) {
    if (active) {
      scene.remove(active.group);
      disposeGroup(active.group);
    }
    activeSlug = slug;
    if (slug === 'wrecking-ball') {
      active = new WreckingBallScene(shared);
      scene.background.set(0x090b10);
      scene.fog.color.set(0x090b10);
      scene.fog.density = 0.042;
      controls.maxPolarAngle = Math.PI * 0.49;
    } else if (slug === 'fabric-cut') {
      active = new FabricCutScene(shared);
      scene.background.set(0x071016);
      scene.fog.color.set(0x071016);
      scene.fog.density = 0.036;
      controls.maxPolarAngle = Math.PI * 0.65;
    } else if (slug === 'water-particles') {
      active = new WaterTankScene(shared);
      scene.background.set(0x070d14);
      scene.fog.color.set(0x070d14);
      scene.fog.density = 0.038;
      controls.maxPolarAngle = Math.PI * 0.49;
    } else if (slug === 'two-body-orbit') {
      active = new OrbitsScene('two-body');
      scene.background.set(0x040710);
      scene.fog.color.set(0x040710);
      scene.fog.density = 0.012;
      controls.maxPolarAngle = Math.PI;
    } else if (slug === 'three-body') {
      active = new OrbitsScene('figure-eight');
      scene.background.set(0x040710);
      scene.fog.color.set(0x040710);
      scene.fog.density = 0.012;
      controls.maxPolarAngle = Math.PI;
    } else if (slug === 'euler-arnold-4d' && extraData) {
      active = new TesseractScene(extraData);
      scene.background.set(0x07090e);
      scene.fog.color.set(0x07090e);
      scene.fog.density = 0.03;
      controls.maxPolarAngle = Math.PI;
    }

    if (active) {
      scene.add(active.group);
      resetCamera();
      _syncControlMode();
    }
    return active;
  }

  function resetCamera() {
    if (!active) return;
    const p = active.cameraPreset();
    camera.position.set(...p.pos);
    controls.target.set(...p.target);
    controls.update();
  }

  function _syncControlMode() {
    const isClothInteract = activeSlug === 'fabric-cut' && active && active.tool !== 'orbit' && !options.heroMode;
    controls.enabled = !isClothInteract && (options.interactive !== false);
    renderer.domElement.style.cursor =
      isClothInteract ? (active.tool === 'cut' ? 'crosshair' : 'grab') : (options.interactive === false ? 'default' : 'grab');
  }

  // Pointer hooks for live cloth cutting / joint grabbing
  const dom = renderer.domElement;
  dom.addEventListener('pointerdown', (e) => {
    if (activeSlug !== 'fabric-cut' || !active || active.tool === 'orbit' || options.heroMode) return;
    pointerDown = true;
    const r = dom.getBoundingClientRect();
    lastX = e.clientX - r.left; lastY = e.clientY - r.top;
    dom.setPointerCapture(e.pointerId);
    if (active.tool === 'cut') active.cutScreenSegment(lastX, lastY, lastX, lastY, camera, r.width, r.height);
    else if (active.tool === 'grab') active.grabStart(lastX, lastY, camera, r.width, r.height);
  });
  dom.addEventListener('pointermove', (e) => {
    if (!pointerDown || activeSlug !== 'fabric-cut' || !active) return;
    const r = dom.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (active.tool === 'cut') active.cutScreenSegment(lastX, lastY, x, y, camera, r.width, r.height);
    else if (active.tool === 'grab') active.grabMove(x, y, camera, r.width, r.height);
    lastX = x; lastY = y;
  });
  dom.addEventListener('pointerup', () => {
    pointerDown = false;
    if (activeSlug === 'fabric-cut' && active) active.grabEnd();
  });

  // Main render loop (pauses cleanly when scrolled offscreen or reduced motion)
  let lastT = performance.now();
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) playing = false;

  let onReadout = options.onReadout || null;
  let readoutTick = 0;

  function loop(now) {
    if (disposed) return;
    requestAnimationFrame(loop);
    if (!visible || !active) { lastT = now; return; }
    const dt = Math.min(0.04, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;

    if (playing) active.step(dt);
    if (autoOrbit && activeSlug !== 'fabric-cut') {
      const a = dt * 0.14;
      const dx = camera.position.x - controls.target.x;
      const dz = camera.position.z - controls.target.z;
      camera.position.x = controls.target.x + dx * Math.cos(a) - dz * Math.sin(a);
      camera.position.z = controls.target.z + dx * Math.sin(a) + dz * Math.cos(a);
    }
    controls.update();
    renderer.render(scene, camera);

    if (onReadout && ++readoutTick % 6 === 0) onReadout(active.getReadout());
  }
  requestAnimationFrame(loop);

  return {
    setScene,
    getActive: () => active,
    getSlug: () => activeSlug,
    setPlaying: (v) => { playing = v; },
    isPlaying: () => playing,
    setAutoOrbit: (v) => { autoOrbit = v; },
    setOnReadout: (fn) => { onReadout = fn; },
    resetCamera,
    syncControlMode: _syncControlMode,
    resize,
    dispose: () => {
      disposed = true;
      ro.disconnect();
      io.disconnect();
      controls.dispose();
      pmrem.dispose();
      renderer.dispose();
      dom.remove();
    },
  };
}
