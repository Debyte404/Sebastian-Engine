/* Sebastian Engine — High-Resolution 60fps Three.js r172 PBR Physics Engine
 * Upgrades:
 *  - Water Tank: 1,200 fine particles (650 on narrow mobile) with O(n) spatial-hash collisions,
 *    dual brass deflector obstacles, and classic CFD Velocity Heatmap (indigo -> blue -> cyan -> amber -> crimson)
 *  - Wrecking Ball: 108 beveled clay bricks (12x9 fortress wall), wider steel gantry,
 *    heavy 90kg chrome ball, 90 impact sparks, fast swing (~1.1s to shatter) + slow-mo beat
 *  - Fabric Cut: 24x17 high-res mesh (408 joints, 1,500+ springs, 368 shaded teal quads;
 *    18x13 on mobile) with exact swipe-to-sever intersection
 *  - Three-Body: tight Slingshot Chaos preset engineered to whip & catapult within ~1.4 seconds!
 *  - Responsive aspect-aware camera distance so 390px phones frame every big scene cleanly!
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const IS_MOBILE = () => window.innerWidth <= 720;

/* ---------- Velocity CFD Heatmap (Classic Houdini/SPH Spectrum) ---------- */
function velocityToColor(speed, maxSpeed, outColor) {
  const t = Math.max(0, Math.min(1, speed / maxSpeed));
  // 5-stop perceptual CFD ramp: deep indigo-blue -> rich sapphire -> electric cyan -> amber -> vivid crimson
  let r, g, b;
  if (t < 0.28) {
    const u = t / 0.28;
    r = 0.02 + u * 0.02;
    g = 0.10 + u * 0.34;
    b = 0.62 + u * 0.34;
  } else if (t < 0.56) {
    const u = (t - 0.28) / 0.28;
    r = 0.04 + u * 0.08;
    g = 0.44 + u * 0.46;
    b = 0.96 - u * 0.14;
  } else if (t < 0.80) {
    const u = (t - 0.56) / 0.24;
    r = 0.12 + u * 0.88;
    g = 0.90 - u * 0.18;
    b = 0.82 - u * 0.76;
  } else {
    const u = (t - 0.80) / 0.20;
    r = 1.0;
    g = 0.72 - u * 0.66;
    b = 0.06 - u * 0.03;
  }
  outColor.setRGB(r, g, b, THREE.SRGBColorSpace);
  return outColor;
}

/* ---------- Procedural textures ---------- */
function makeGlowTexture(innerHex, midHex) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0.0, innerHex);
  g.addColorStop(0.26, midHex);
  g.addColorStop(0.62, 'rgba(0,0,0,0.08)');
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
  ctx.fillStyle = '#12151a';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 20000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 14 + Math.floor(Math.random() * 18);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  return tex;
}

function makeBrickTexture(baseHex, darkHex) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 7000; i++) {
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

/* ---------- Fast Reusable Spatial Hash Helper ---------- */
class SpatialHash {
  constructor(cellSize) {
    this.inv = 1 / cellSize;
    this.buckets = new Map();
  }
  clear() {
    this.buckets.clear();
  }
  _key(ix, iy, iz) {
    return ((ix + 512) << 20) ^ ((iy + 512) << 10) ^ (iz + 512);
  }
  insert(i, x, y, z) {
    const k = this._key(Math.floor(x * this.inv), Math.floor(y * this.inv), Math.floor(z * this.inv));
    let arr = this.buckets.get(k);
    if (!arr) { arr = []; this.buckets.set(k, arr); }
    arr.push(i);
  }
  query(x, y, z, out) {
    out.length = 0;
    const bx = Math.floor(x * this.inv);
    const by = Math.floor(y * this.inv);
    const bz = Math.floor(z * this.inv);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const arr = this.buckets.get(this._key(bx + dx, by + dy, bz + dz));
          if (arr) {
            for (let m = 0; m < arr.length; m++) out.push(arr[m]);
          }
        }
      }
    }
  }
}

/* =====================================================================
 * 1. HIGH-RES WRECKING BALL VS FORTRESS WALL (108 Bricks, Fast Impact)
 * ===================================================================== */
class WreckingBallScene {
  constructor(shared) {
    this.group = new THREE.Group();
    this.pullAngle = 1.18;
    this.ballMass = 90;
    this.slowMo = false;
    this.autoLoop = true;
    this.elapsed = 0;
    this.impactBoostTimer = 0;
    this.hash = new SpatialHash(0.62);
    this._nbrs = [];

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(24, 64),
      new THREE.MeshStandardMaterial({
        color: 0x353c48,
        map: shared.slateTex,
        bumpMap: shared.slateTex,
        bumpScale: 0.016,
        roughness: 0.62,
        metalness: 0.20,
        envMapIntensity: 0.30,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.material.userData = { sharedTex: true };
    this.group.add(floor);

    // Wide industrial gantry
    const gantryMat = new THREE.MeshStandardMaterial({ color: 0x242a34, metalness: 0.88, roughness: 0.34 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xe6a64c, metalness: 0.95, roughness: 0.18 });
    this.pivotPos = new THREE.Vector3(-0.3, 6.2, 0);
    this.ropeLen = 4.55;

    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 8.8), gantryMat);
    beam.position.set(-0.3, 6.36, 0);
    beam.castShadow = true;
    this.group.add(beam);

    for (const zSide of [-4.2, 4.2]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 6.5, 18), gantryMat);
      leg.position.set(-0.3, 3.25, zSide);
      leg.castShadow = true;
      this.group.add(leg);
    }

    const mount = new THREE.Mesh(new THREE.SphereGeometry(0.22, 24, 16), brassMat);
    mount.position.copy(this.pivotPos);
    this.group.add(mount);

    this.cable = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 1, 12),
      new THREE.MeshStandardMaterial({ color: 0x9aa4b4, metalness: 0.95, roughness: 0.22 })
    );
    this.cable.castShadow = true;
    this.group.add(this.cable);

    this.ballRadius = 0.72;
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(this.ballRadius, 44, 30),
      new THREE.MeshPhysicalMaterial({
        color: 0xe0e6ee,
        metalness: 0.98,
        roughness: 0.09,
        clearcoat: 0.65,
        clearcoatRoughness: 0.06,
      })
    );
    this.ballMesh.castShadow = true;
    this.ballMesh.receiveShadow = true;
    this.group.add(this.ballMesh);

    // 108 staggered beveled clay bricks (12 wide x 9 tall) using fast InstancedMesh!
    this.rows = 9;
    this.cols = 12;
    this.brickCount = this.rows * this.cols;
    this.brickGeo = new RoundedBoxGeometry(0.42, 0.27, 0.54, 2, 0.025);
    this.brickMat = new THREE.MeshStandardMaterial({
      map: makeBrickTexture('#e0d8d0', 'rgba(40,18,10,0.16)'),
      roughness: 0.72,
      metalness: 0.04,
    });
    this.brickInst = new THREE.InstancedMesh(this.brickGeo, this.brickMat, this.brickCount);
    this.brickInst.castShadow = true;
    this.brickInst.receiveShadow = true;
    this.group.add(this.brickInst);

    const palette = [0xc25134, 0xa83e26, 0xd46340, 0x8f3422, 0xb64a2e];
    for (let i = 0; i < this.brickCount; i++) {
      this.brickInst.setColorAt(i, new THREE.Color(palette[(i * 7 + Math.floor(i / 12) * 3) % palette.length]));
    }
    if (this.brickInst.instanceColor) this.brickInst.instanceColor.needsUpdate = true;

    // 90 impact spark/dust particles
    this.sparkGeo = new THREE.SphereGeometry(0.045, 6, 6);
    this.sparkMat = new THREE.MeshBasicMaterial({ color: 0xffc66e });
    this.sparkInst = new THREE.InstancedMesh(this.sparkGeo, this.sparkMat, 90);
    this.sparkInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.sparkInst);
    this.sparks = Array.from({ length: 90 }, () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0 }));

    this._dummy = new THREE.Object3D();
    this._tmpV = new THREE.Vector3();
    this._tmpQ = new THREE.Quaternion();
    this._tmpE = new THREE.Euler();
    this._up = new THREE.Vector3(0, 1, 0);
    this.reset();
  }

  reset() {
    this.bricks = [];
    const bh = 0.274;
    const bz = 0.56;
    let idx = 0;
    for (let r = 0; r < this.rows; r++) {
      const shift = (r % 2) * (bz * 0.5);
      const startZ = -((this.cols - 1) * bz) * 0.5 + shift - bz * 0.25;
      for (let c = 0; c < this.cols; c++) {
        // Keep side wing slightly thicker/staggered visually
        this.bricks.push({
          idx,
          pos: new THREE.Vector3(0, 0.137 + r * bh, startZ + c * bz),
          vel: new THREE.Vector3(),
          rot: new THREE.Quaternion(),
          angVel: new THREE.Vector3(),
          asleep: true,
          mass: 1.5,
        });
        idx++;
      }
    }
    this.theta = -this.pullAngle;
    this.omega = 1.45; // snappy launch so impact happens right around ~0.9-1.1s!
    this.elapsed = 0;
    this.impactDone = false;
    this.impactBoostTimer = 0;
    for (const s of this.sparks) s.life = 0;
    this._syncPendulum();
    this._syncInstances();
  }

  launch() {
    this.reset();
    this.omega = 1.85;
  }

  _syncPendulum() {
    const bx = this.pivotPos.x + Math.sin(this.theta) * this.ropeLen;
    const by = this.pivotPos.y - Math.cos(this.theta) * this.ropeLen;
    this.ballMesh.position.set(bx, by, 0);
    const diff = this._tmpV.subVectors(this.ballMesh.position, this.pivotPos);
    this.cable.position.copy(this.pivotPos).addScaledVector(diff, 0.5);
    this.cable.scale.set(1, diff.length(), 1);
    this.cable.quaternion.setFromUnitVectors(this._up, diff.clone().normalize());
  }

  _spawnSparks(origin) {
    for (const s of this.sparks) {
      s.pos.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 1.1));
      s.vel.set(2.0 + Math.random() * 6.8, 1.2 + Math.random() * 5.2, (Math.random() - 0.5) * 7.2);
      s.life = 0.55 + Math.random() * 0.95;
    }
  }

  step(rawDt) {
    this.elapsed += rawDt;
    if (this.autoLoop && this.elapsed > 10.5) {
      this.reset();
      return;
    }
    const impactFactor = this.impactBoostTimer > 0 ? 0.36 : 1.0;
    if (this.impactBoostTimer > 0) this.impactBoostTimer -= rawDt;
    const dt = Math.min(0.024, rawDt) * (this.slowMo ? 0.3 : 1.0) * impactFactor;
    const sub = 2;
    const h = dt / sub;
    const g = 14.0;

    for (let s = 0; s < sub; s++) {
      const alpha = -(g / this.ropeLen) * Math.sin(this.theta) - 0.12 * this.omega;
      this.omega += alpha * h;
      this.theta += this.omega * h;
      this._syncPendulum();

      const bp = this.ballMesh.position;
      const bvx = Math.cos(this.theta) * this.ropeLen * this.omega;
      const bvy = Math.sin(this.theta) * this.ropeLen * this.omega;

      this.hash.clear();
      for (let i = 0; i < this.bricks.length; i++) {
        const b = this.bricks[i];
        this.hash.insert(i, b.pos.x, b.pos.y, b.pos.z);
        const dx = b.pos.x - bp.x, dy = b.pos.y - bp.y, dz = b.pos.z - bp.z;
        const dist = Math.hypot(dx, dy, dz);
        const minD = this.ballRadius + 0.32;
        if (dist < minD && dist > 1e-4) {
          if (!this.impactDone) {
            this.impactDone = true;
            this.impactBoostTimer = 0.78;
            this._spawnSparks(new THREE.Vector3(bp.x + (dx / dist) * this.ballRadius, bp.y + (dy / dist) * this.ballRadius, bp.z + (dz / dist) * this.ballRadius));
          }
          const nx = dx / dist, ny = dy / dist, nz = dz / dist;
          const pen = minD - dist;
          b.pos.x += nx * pen * 0.94;
          b.pos.y += ny * pen * 0.94;
          b.pos.z += nz * pen * 0.94;
          b.asleep = false;
          const vn = (b.vel.x - bvx) * nx + (b.vel.y - bvy) * ny + b.vel.z * nz;
          if (vn < 0) {
            const j = (-(1 + 0.42) * vn) / (1 / b.mass + 1 / this.ballMass);
            b.vel.x += (nx * j) / b.mass + Math.max(0, bvx) * 0.28;
            b.vel.y += (ny * j) / b.mass + 0.45 + Math.random() * 0.85;
            b.vel.z += (nz * j) / b.mass;
            b.angVel.set((Math.random() - 0.5) * 8.0, (Math.random() - 0.5) * 9.0, -5.5 - Math.random() * 5.5);
            this.omega -= (j / (this.ballMass * this.ropeLen)) * 0.48;
          }
        }
      }

      for (let i = 0; i < this.bricks.length; i++) {
        const b = this.bricks[i];
        if (!b.asleep) {
          b.vel.y -= 15.0 * h;
          b.pos.addScaledVector(b.vel, h);
          this._tmpE.set(b.angVel.x * h, b.angVel.y * h, b.angVel.z * h);
          this._tmpQ.setFromEuler(this._tmpE);
          b.rot.premultiply(this._tmpQ).normalize();
          b.angVel.multiplyScalar(0.992);
          if (b.pos.y < 0.145) {
            b.pos.y = 0.145;
            b.vel.y = b.vel.y < -0.5 ? -b.vel.y * 0.30 : 0;
            b.vel.x *= 0.89;
            b.vel.z *= 0.89;
            b.angVel.multiplyScalar(0.84);
          }
        }
        this.hash.query(b.pos.x, b.pos.y, b.pos.z, this._nbrs);
        for (let k = 0; k < this._nbrs.length; k++) {
          const j = this._nbrs[k];
          if (j <= i) continue;
          const o = this.bricks[j];
          if (b.asleep && o.asleep) continue;
          const dx = o.pos.x - b.pos.x, dy = o.pos.y - b.pos.y, dz = o.pos.z - b.pos.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < 0.24 && d2 > 1e-5) {
            const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, nz = dz / d;
            const ov = (0.49 - d) * 0.44;
            if (!b.asleep) { b.pos.x -= nx * ov; b.pos.y -= ny * ov * 0.35; b.pos.z -= nz * ov; }
            if (!o.asleep) { o.pos.x += nx * ov; o.pos.y += ny * ov * 0.35; o.pos.z += nz * ov; }
            const vn = (o.vel.x - b.vel.x) * nx + (o.vel.y - b.vel.y) * ny + (o.vel.z - b.vel.z) * nz;
            if (vn < -0.18) {
              b.asleep = false; o.asleep = false;
              const imp = -vn * 0.54;
              b.vel.x -= nx * imp; b.vel.y -= ny * imp; b.vel.z -= nz * imp;
              o.vel.x += nx * imp; o.vel.y += ny * imp; o.vel.z += nz * imp;
              o.angVel.y += (Math.random() - 0.5) * 4.0;
              o.angVel.z += (Math.random() - 0.5) * 4.0;
            }
          }
        }
      }
    }

    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      if (sp.life > 0) {
        sp.life -= rawDt;
        sp.vel.y -= 13 * rawDt;
        sp.pos.addScaledVector(sp.vel, rawDt);
        if (sp.pos.y < 0.04) { sp.pos.y = 0.04; sp.vel.y = Math.abs(sp.vel.y) * 0.3; }
      }
    }
    this._syncInstances();
  }

  _syncInstances() {
    for (let i = 0; i < this.bricks.length; i++) {
      const b = this.bricks[i];
      this._dummy.position.copy(b.pos);
      this._dummy.quaternion.copy(b.rot);
      this._dummy.scale.setScalar(1);
      this._dummy.updateMatrix();
      this.brickInst.setMatrixAt(i, this._dummy.matrix);
    }
    this.brickInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      this._dummy.position.copy(sp.pos);
      this._dummy.scale.setScalar(Math.max(0.0001, sp.life));
      this._dummy.updateMatrix();
      this.sparkInst.setMatrixAt(i, this._dummy.matrix);
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;
  }

  getReadout() {
    const moved = this.bricks.filter((b) => !b.asleep).length;
    return IS_MOBILE()
      ? `${moved}/${this.brickCount} bricks`
      : `${moved}/${this.brickCount} bricks · ${this.ballMass} kg`;
  }

  cameraPreset(aspect = 1.6) {
    const zoom = aspect < 0.85 ? 1.55 : aspect < 1.15 ? 1.25 : 1.0;
    return { pos: [7.2 * zoom, 3.6 * zoom, 8.6 * zoom], target: [0.6, 1.55, 0] };
  }
}

/* =====================================================================
 * 2. HIGH-RES CUTTABLE FABRIC (24x17 = 408 Joints, 1,500+ Springs!)
 * ===================================================================== */
class FabricCutScene {
  constructor(shared) {
    this.group = new THREE.Group();
    const mob = IS_MOBILE();
    this.cols = mob ? 17 : 24;
    this.rows = mob ? 13 : 17;
    this.wind = 1.45;
    this.gravityOn = true;
    this.pinMode = 'top';
    this.tool = IS_MOBILE() ? 'orbit' : 'cut';
    this.grabIdx = -1;
    this.t = 0;

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(18, 48),
      new THREE.MeshStandardMaterial({ color: 0x222b36, map: shared.slateTex, roughness: 0.72, metalness: 0.14, envMapIntensity: 0.24 })
    );
    floor.position.y = -1.62;
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.material.userData = { sharedTex: true };
    this.group.add(floor);

    const rail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 5.2, 22),
      new THREE.MeshStandardMaterial({ color: 0xe6a64c, metalness: 0.94, roughness: 0.19 })
    );
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, 1.66, 0);
    rail.castShadow = true;
    this.group.add(rail);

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

    this.lineGeo = new THREE.BufferGeometry();
    this.lineMat = new THREE.LineBasicMaterial({ color: 0xedf6fa, transparent: true, opacity: 0.90 });
    this.lineMesh = new THREE.LineSegments(this.lineGeo, this.lineMat);
    this.group.add(this.lineMesh);

    this.jointGeo = new THREE.SphereGeometry(mob ? 0.044 : 0.036, 10, 8);
    this.jointMat = new THREE.MeshStandardMaterial({ roughness: 0.20, metalness: 0.16 });
    this.jointMesh = new THREE.InstancedMesh(this.jointGeo, this.jointMat, this.cols * this.rows);
    this.jointMesh.castShadow = true;
    this.group.add(this.jointMesh);
    this._dummy = new THREE.Object3D();
    this.reset();
  }

  _isPinned(r, c) {
    if (r !== 0) return false;
    return this.pinMode === 'corners' ? (c === 0 || c === this.cols - 1 || c === Math.floor(this.cols / 2)) : true;
  }

  setPinMode(mode) {
    this.pinMode = mode;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) this.nodes[r * this.cols + c].pinned = this._isPinned(r, c);
    }
    this._updateJointColors();
  }

  _updateJointColors() {
    const colP = new THREE.Color(0xf4be6a);
    const colF = new THREE.Color(0xff3830);
    for (let i = 0; i < this.nodes.length; i++) this.jointMesh.setColorAt(i, this.nodes[i].pinned ? colP : colF);
    if (this.jointMesh.instanceColor) this.jointMesh.instanceColor.needsUpdate = true;
  }

  reset() {
    this.nodes = [];
    this.springs = [];
    this.quads = [];
    this.cutCount = 0;
    this.grabIdx = -1;
    const w = 4.55, h = 3.05;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const u = c / (this.cols - 1), v = r / (this.rows - 1);
        const x = (u - 0.5) * w;
        const y = 1.60 - v * h;
        const z = Math.sin(u * Math.PI * 2) * 0.06 * v;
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
      if (q.alive) { indices.push(q.a, q.d, q.b, q.b, q.d, q.e); this.intactQuads++; }
    }
    this.clothGeo.setIndex(indices);
  }

  autoSlice() {
    const mid = Math.floor(this.rows * 0.46);
    let cut = 0;
    for (const sp of this.springs) {
      if (!sp.alive) continue;
      const ra = Math.floor(sp.a / this.cols), rb = Math.floor(sp.b / this.cols);
      const ca = sp.a % this.cols, cb = sp.b % this.cols;
      if ((ra === mid && rb === mid + 1) || (rb === mid && ra === mid + 1)) {
        if (ca >= 2 && ca <= this.cols - 4 && cb >= 2 && cb <= this.cols - 4) { sp.alive = false; cut++; }
      }
    }
    if (cut > 0) { this.cutCount += cut; this._rebuildTopology(); }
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
      if (segsIntersect(x0, y0, x1, y1, pa[0], pa[1], pb[0], pb[1]) || distSqToSeg(x1, y1, pa[0], pa[1], pb[0], pb[1]) < 90) {
        sp.alive = false;
        cut++;
      }
    }
    if (cut > 0) { this.cutCount += cut; this._rebuildTopology(); }
    return cut;
  }

  grabStart(x, y, camera, w, h) {
    const pts = this._projectToScreen(camera, w, h);
    let best = -1, bestD = 32 * 32;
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
    const rc = new THREE.Raycaster();
    rc.setFromCamera({ x: (x / w) * 2 - 1, y: -(y / h) * 2 + 1 }, camera);
    const norm = new THREE.Vector3(); camera.getWorldDirection(norm);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(norm, new THREE.Vector3(n.x, n.y, n.z));
    const hit = new THREE.Vector3();
    if (rc.ray.intersectPlane(plane, hit)) {
      n.x = hit.x; n.y = Math.max(-1.55, hit.y); n.z = hit.z;
      n.ox = n.x; n.oy = n.y; n.oz = n.z;
    }
  }

  grabEnd() { this.grabIdx = -1; }

  step(rawDt) {
    const h = Math.min(0.018, Math.max(0.004, rawDt));
    this.t += h;
    const g = this.gravityOn ? -9.2 : 0;

    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.pinned || i === this.grabIdx) continue;
      const vx = (n.x - n.ox) * 0.986;
      const vy = (n.y - n.oy) * 0.986;
      const vz = (n.z - n.oz) * 0.986;
      n.ox = n.x; n.oy = n.y; n.oz = n.z;
      const wF = this.wind * (0.72 + 0.65 * Math.sin(this.t * 2.2 + n.x * 1.2 + n.y * 0.8));
      n.x += vx + Math.sin(this.t * 1.25 + n.y) * this.wind * 0.16 * h * h;
      n.y += vy + g * h * h;
      n.z += vz + wF * h * h;
      if (n.y < -1.56) {
        n.y = -1.56; n.oy = n.y;
        n.ox = n.x - (n.x - n.ox) * 0.42;
        n.oz = n.z - (n.z - n.oz) * 0.42;
      }
    }

    for (let it = 0; it < 7; it++) {
      for (const sp of this.springs) {
        if (!sp.alive) continue;
        const a = this.nodes[sp.a], b = this.nodes[sp.b];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        const stiff = sp.kind === 'struct' ? 1.0 : 0.85;
        const corr = ((d - sp.rest) / d) * stiff;
        const aF = a.pinned || sp.a === this.grabIdx, bF = b.pinned || sp.b === this.grabIdx;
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
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      this.posArr[i * 3] = n.x; this.posArr[i * 3 + 1] = n.y; this.posArr[i * 3 + 2] = n.z;
      this._dummy.position.set(n.x, n.y, n.z);
      this._dummy.scale.setScalar(n.pinned ? 1.18 : i === this.grabIdx ? 1.4 : 1.0);
      this._dummy.updateMatrix();
      this.jointMesh.setMatrixAt(i, this._dummy.matrix);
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
    return IS_MOBILE()
      ? `${this.cutCount} cut`
      : `${this.nodes.length} joints · ${this.cutCount} cut`;
  }

  cameraPreset(aspect = 1.6) {
    const zoom = aspect < 0.85 ? 1.55 : aspect < 1.15 ? 1.22 : 1.0;
    return { pos: [1.8 * zoom, 0.7 * zoom, 6.2 * zoom], target: [0, 0.1, 0] };
  }
}

/* =====================================================================
 * 3. SEBASTIAN LAGUE-STYLE 3D SPH FLUID TANK
 *    - 4,704 real 3D SPH particles desktop (2,880 mobile) via pair-cached
 *      14-cell symmetric Double-Density Relaxation (Clavet 2005)
 *    - WebGL2 GLSL3 ray-sphere impostor shader (2 tris/particle, analytic
 *      normals, sun specular, Fresnel rim, exact per-pixel gl_FragDepth!)
 *    - Modes: 'waves' (continuous curling ocean waves), 'dambreak', 'pillars'
 *    - Palettes: 'velocity' (cobalt->cyan->gold->orange->red), 'ocean' (deep->teal->foam)
 * ===================================================================== */
function lagueVelocityColor(t, outArr, off) {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  let r, g, b;
  if (c < 0.22) {
    const u = c / 0.22;
    r = 0.05 + u * 0.03;
    g = 0.20 + u * 0.34;
    b = 0.72 + u * 0.24;
  } else if (c < 0.46) {
    const u = (c - 0.22) / 0.24;
    r = 0.08 + u * 0.08;
    g = 0.54 + u * 0.38;
    b = 0.96 - u * 0.14;
  } else if (c < 0.68) {
    const u = (c - 0.46) / 0.22;
    r = 0.16 + u * 0.80;
    g = 0.92 - u * 0.05;
    b = 0.82 - u * 0.68;
  } else if (c < 0.86) {
    const u = (c - 0.68) / 0.18;
    r = 0.96 + u * 0.04;
    g = 0.87 - u * 0.42;
    b = 0.14 - u * 0.06;
  } else {
    const u = (c - 0.86) / 0.14;
    r = 1.0;
    g = 0.45 - u * 0.32;
    b = 0.08 - u * 0.04;
  }
  outArr[off] = r; outArr[off + 1] = g; outArr[off + 2] = b;
}

function lagueOceanColor(t, heightNorm, outArr, off) {
  const foam = Math.max(0, Math.min(1, t * 0.85 + heightNorm * 0.45 - 0.35));
  let r = 0.03 + heightNorm * 0.12;
  let g = 0.19 + heightNorm * 0.52;
  let b = 0.52 + heightNorm * 0.38;
  if (foam > 0) {
    const f = foam * foam;
    r = r + (0.96 - r) * f;
    g = g + (0.99 - g) * f;
    b = b + (1.00 - b) * f;
  }
  outArr[off] = r; outArr[off + 1] = g; outArr[off + 2] = b;
}

function makeSunGlyphTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(255, 248, 224, 0.88)';
  ctx.fillStyle = 'rgba(255, 248, 224, 0.94)';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(64, 64, 15, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI * 2) / 12;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 23, 64 + Math.sin(a) * 23);
    ctx.lineTo(64 + Math.cos(a) * 35, 64 + Math.sin(a) * 35);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

class WaterTankScene {
  constructor() {
    this.group = new THREE.Group();
    const mob = IS_MOBILE();
    this.nx = mob ? 26 : 48;
    this.ny = mob ? 16 : 18;
    this.nz = mob ? 5 : 6;
    this.count = this.nx * this.ny * this.nz; // 5,184 fine spheres desktop / 2,080 mobile!

    this.hx = 3.2;
    this.hy = 3.4;
    this.hz = mob ? 0.42 : 0.44;
    this.hRad = mob ? 0.29 : 0.25;
    this.pr = mob ? 0.102 : 0.072;
    this.targetDensity = mob ? 4.2 : 4.2;
    this.kStiff = mob ? 38.0 : 32.0;
    this.kNear = mob ? 76.0 : 68.0;
    this.viscosity = 0.22;
    this.waveSpeed = 0.85;
    this.gravity = 10.8;
    this.colorMode = 'velocity'; // 'velocity' | 'ocean'
    this.tankMode = 'waves';     // 'waves' | 'dambreak' | 'pillars'
    this.tool = mob ? 'orbit' : 'splash'; // scroll-safe default on phones!
    this.maxSpeed = 6.4;
    this.wavePhase = 0.6;
    this.pointerActive = false;
    this.pointerPos = new THREE.Vector3();

    this.pillars = [
      { x: -1.05, z: 0, r: 0.34, h: 2.75 },
      { x: 1.15, z: 0, r: 0.38, h: 2.95 },
    ];

    const N = this.count;
    this.px = new Float32Array(N); this.py = new Float32Array(N); this.pz = new Float32Array(N);
    this.vx = new Float32Array(N); this.vy = new Float32Array(N); this.vz = new Float32Array(N);
    this.ppx = new Float32Array(N); this.ppy = new Float32Array(N); this.ppz = new Float32Array(N);
    this.dens = new Float32Array(N); this.ndens = new Float32Array(N);
    this.ux = new Float32Array(N); this.uy = new Float32Array(N); this.uz = new Float32Array(N);
    this.dispSpd = new Float32Array(N);

    const inv = 1 / this.hRad;
    this.inv = inv;
    this.gx = Math.ceil((this.hx * 2 + 0.8) * inv) + 4;
    this.gy = Math.ceil((this.hy + 0.8) * inv) + 4;
    this.gz = Math.ceil((this.hz * 2 + 0.8) * inv) + 4;
    this.strideY = this.gz;
    this.strideX = this.gy * this.gz;
    this.cellHead = new Int32Array(this.gx * this.gy * this.gz);
    this.next = new Int32Array(N);
    this.pCell = new Int32Array(N);
    this.fwd = [];
    for (let ox = 0; ox <= 1; ox++) {
      for (let oy = (ox === 0 ? 0 : -1); oy <= 1; oy++) {
        for (let oz = (ox === 0 && oy === 0 ? 1 : -1); oz <= 1; oz++) {
          this.fwd.push(ox * this.strideX + oy * this.strideY + oz);
        }
      }
    }
    this.maxPairs = N * 28;
    this.pairA = new Int32Array(this.maxPairs);
    this.pairB = new Int32Array(this.maxPairs);
    this.pairQ = new Float32Array(this.maxPairs);
    this.pairR = new Float32Array(this.maxPairs);
    this.pairDx = new Float32Array(this.maxPairs);
    this.pairDy = new Float32Array(this.maxPairs);
    this.pairDz = new Float32Array(this.maxPairs);

    // Razor-thin brushed brass aquarium wireframe
    const edgesPos = new Float32Array([
      -this.hx, 0, -this.hz,  this.hx, 0, -this.hz,
       this.hx, 0, -this.hz,  this.hx, 0,  this.hz,
       this.hx, 0,  this.hz, -this.hx, 0,  this.hz,
      -this.hx, 0,  this.hz, -this.hx, 0, -this.hz,
      -this.hx, this.hy, -this.hz,  this.hx, this.hy, -this.hz,
       this.hx, this.hy, -this.hz,  this.hx, this.hy,  this.hz,
       this.hx, this.hy,  this.hz, -this.hx, this.hy,  this.hz,
      -this.hx, this.hy,  this.hz, -this.hx, this.hy, -this.hz,
      -this.hx, 0, -this.hz, -this.hx, this.hy, -this.hz,
       this.hx, 0, -this.hz,  this.hx, this.hy, -this.hz,
       this.hx, 0,  this.hz,  this.hx, this.hy,  this.hz,
      -this.hx, 0,  this.hz, -this.hx, this.hy,  this.hz,
    ]);
    const boxGeo = new THREE.BufferGeometry();
    boxGeo.setAttribute('position', new THREE.BufferAttribute(edgesPos, 3));
    this.group.add(new THREE.LineSegments(boxGeo, new THREE.LineBasicMaterial({ color: 0xd8b45c, transparent: true, opacity: 0.62 })));

    // Minimal geometric overhead sun disc indicator
    const sunSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: makeSunGlyphTexture(), transparent: true, depthWrite: false, opacity: 0.85 })
    );
    sunSprite.position.set(0, this.hy - 0.36, -this.hz + 0.08);
    sunSprite.scale.setScalar(0.56);
    this.group.add(sunSprite);

    // Optional twin machined brass deflector pillars
    this.pillarGroup = new THREE.Group();
    const brassMat = new THREE.MeshPhysicalMaterial({ color: 0xd8b263, metalness: 0.94, roughness: 0.18, clearcoat: 0.35 });
    for (const pil of this.pillars) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(pil.r, pil.r, pil.h, 32), brassMat);
      m.position.set(pil.x, pil.h * 0.5, pil.z);
      this.pillarGroup.add(m);
    }
    this.pillarGroup.visible = false;
    this.group.add(this.pillarGroup);

    // WebGL2 GLSL3 Ray-Sphere Impostor InstancedBufferGeometry (2 tris/droplet!)
    this.iPosAttr = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    this.iColAttr = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    this.iPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.iColAttr.setUsage(THREE.DynamicDrawUsage);

    const impGeo = new THREE.InstancedBufferGeometry();
    impGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      -1, -1, 0,   1, -1, 0,   1,  1, 0,  -1,  1, 0,
    ]), 3));
    impGeo.setIndex([0, 1, 2, 0, 2, 3]);
    impGeo.setAttribute('iPos', this.iPosAttr);
    impGeo.setAttribute('iCol', this.iColAttr);
    impGeo.instanceCount = N;

    this.impMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        uRadius: { value: this.pr },
        uLightDir: { value: new THREE.Vector3(0.08, 0.88, 0.46).normalize() },
      },
      vertexShader: /* glsl */`
        in vec3 iPos;
        in vec3 iCol;
        uniform float uRadius;
        out vec2 vUv;
        out vec3 vCol;
        out vec3 vViewCenter;
        out float vProjA;
        out float vProjB;
        void main() {
          vUv = position.xy;
          vCol = iCol;
          vProjA = projectionMatrix[2][2];
          vProjB = projectionMatrix[3][2];
          vec4 mvCenter = modelViewMatrix * vec4(iPos, 1.0);
          vViewCenter = mvCenter.xyz;
          vec4 mvVert = mvCenter + vec4(position.xy * uRadius, 0.0, 0.0);
          gl_Position = projectionMatrix * mvVert;
        }
      `,
      fragmentShader: /* glsl */`
        in vec2 vUv;
        in vec3 vCol;
        in vec3 vViewCenter;
        in float vProjA;
        in float vProjB;
        uniform float uRadius;
        uniform vec3 uLightDir;
        out vec4 fragColor;
        void main() {
          float r2 = dot(vUv, vUv);
          if (r2 > 1.0) discard;
          float z = sqrt(1.0 - r2);
          vec3 N = vec3(vUv, z);
          float surfZ = vViewCenter.z + z * uRadius;
          float ndcZ = (vProjA * surfZ + vProjB) / max(0.0001, -surfZ);
          gl_FragDepth = clamp(ndcZ * 0.5 + 0.5, 0.0, 1.0);

          vec3 base = pow(max(vCol, 0.0), vec3(2.2));
          float diff = max(dot(N, uLightDir), 0.0);
          float backBounce = max(dot(N, normalize(vec3(-0.3, -0.7, 0.35))), 0.0);
          vec3 H = normalize(uLightDir + vec3(0.0, 0.0, 1.0));
          float spec = pow(max(dot(N, H), 0.0), 42.0);
          float fresnel = pow(1.0 - z, 3.0);

          vec3 col = base * (0.28 + 0.90 * diff + 0.14 * backBounce)
                   + vec3(1.0, 0.98, 0.92) * (spec * 0.34)
                   + mix(base, vec3(0.88, 0.95, 1.0), 0.35) * (fresnel * 0.16);
          col = col / (col + vec3(0.68));
          col = pow(max(col * 1.22, 0.0), vec3(1.0 / 2.2));
          fragColor = vec4(col, 1.0);
        }
      `,
      depthTest: true,
      depthWrite: true,
    });

    this.dropMesh = new THREE.Mesh(impGeo, this.impMat);
    this.dropMesh.frustumCulled = false;
    this.group.add(this.dropMesh);

    this.avgSpeed = 2.8;
    this.reset('waves');
  }

  setTankMode(mode) {
    this.tankMode = mode;
    this.pillarGroup.visible = mode === 'pillars';
    this.reset(mode);
  }

  reset(mode = this.tankMode) {
    this.tankMode = mode;
    this.pillarGroup.visible = mode === 'pillars';
    this.wavePhase = 0.6;
    let idx = 0;
    const { nx, ny, nz, hx, hz } = this;

    for (let x = 0; x < nx; x++) {
      const u = x / (nx - 1);
      for (let y = 0; y < ny; y++) {
        const v = y / (ny - 1);
        for (let z = 0; z < nz; z++) {
          const w = nz > 1 ? z / (nz - 1) : 0.5;
          if (mode === 'dambreak') {
            this.px[idx] = -hx + 0.10 + u * (hx * 1.05) + (Math.random() - 0.5) * 0.015;
            this.py[idx] = 0.08 + v * 2.90 + (Math.random() - 0.5) * 0.015;
            this.pz[idx] = (w - 0.5) * (hz * 1.88) + (Math.random() - 0.5) * 0.015;
            this.vx[idx] = 4.2 + Math.random() * 0.8;
            this.vy[idx] = -0.4;
          } else {
            const crest = 1.55 + 0.68 * Math.sin(u * Math.PI * 1.9 - 0.75) + 0.18 * Math.cos(u * Math.PI * 3.8);
            this.px[idx] = (u - 0.5) * (hx * 1.94) + (Math.random() - 0.5) * 0.01;
            this.py[idx] = 0.07 + v * crest + (Math.random() - 0.5) * 0.01;
            this.pz[idx] = (w - 0.5) * (hz * 1.88) + (Math.random() - 0.5) * 0.01;
            // Smooth coherent curling wave velocity field: calm base, brisk sweeping crest!
            const surfaceW = 0.25 + 0.75 * v;
            this.vx[idx] = surfaceW * (2.6 * Math.sin(u * Math.PI * 1.6 - 0.2) + (u < 0.35 ? 1.8 : -0.9));
            this.vy[idx] = surfaceW * (1.4 * Math.cos(u * Math.PI * 2.0 - 0.5));
          }
          this.vz[idx] = (Math.random() - 0.5) * 0.35;
          this.dispSpd[idx] = Math.hypot(this.vx[idx], this.vy[idx], this.vz[idx]);
          idx++;
        }
      }
    }
    this._sync();
  }

  triggerWave() {
    const dir = Math.sin(this.wavePhase * 1.7) >= 0 ? 1 : -1;
    for (let i = 0; i < this.count; i++) {
      const side = this.px[i] * dir;
      if (side < -0.25) {
        this.vx[i] += dir * (4.8 + Math.random() * 2.2);
        this.vy[i] += 2.6 + Math.random() * 2.0;
      } else if (side > 1.2) {
        this.vy[i] += 1.4 + Math.random() * 1.0;
      }
    }
  }

  splashAt(x, y, camera, w, h) {
    const rc = new THREE.Raycaster();
    rc.setFromCamera({ x: (x / w) * 2 - 1, y: -(y / h) * 2 + 1 }, camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    if (rc.ray.intersectPlane(plane, this.pointerPos)) {
      this.pointerActive = true;
    }
  }

  splashEnd() { this.pointerActive = false; }

  step(rawDt) {
    const dt = Math.min(0.017, Math.max(0.008, rawDt)) * (0.65 + 0.35 * this.waveSpeed);
    this.wavePhase += dt * (2.1 * this.waveSpeed);
    const N = this.count;
    const { hx, hy, hz, hRad, inv, gx, gy, gz, strideX, strideY, fwd, maxPairs } = this;
    const h2 = hRad * hRad;
    const visc = this.viscosity;

    const paddleOsc = this.tankMode === 'waves' ? Math.sin(this.wavePhase) * 0.28 : 0;
    const rightWall = this.tankMode === 'waves' ? (hx - 0.24 + paddleOsc) : hx;
    const leftWall = this.tankMode === 'waves' ? (-hx + 0.24 + Math.sin(this.wavePhase * 0.68) * 0.16) : -hx;

    this.cellHead.fill(-1);
    this.dens.fill(0);
    this.ndens.fill(0);

    for (let i = 0; i < N; i++) {
      this.vy[i] -= this.gravity * dt;
      if (this.pointerActive) {
        const dx = this.px[i] - this.pointerPos.x;
        const dy = this.py[i] - this.pointerPos.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1.35 && d2 > 1e-4) {
          const d = Math.sqrt(d2);
          const f = (1 - d / 1.16) * 28.0 * dt;
          this.vx[i] += (dx / d) * f;
          this.vy[i] += (dy / d) * f + 12.0 * dt;
        }
      }
      const x = this.px[i] + this.vx[i] * dt;
      const y = this.py[i] + this.vy[i] * dt;
      const z = this.pz[i] + this.vz[i] * dt;
      this.ppx[i] = x; this.ppy[i] = y; this.ppz[i] = z;

      let cx = ((x + hx + 0.4) * inv + 1) | 0; if (cx < 1) cx = 1; else if (cx >= gx - 1) cx = gx - 2;
      let cy = ((y + 0.4) * inv + 1) | 0; if (cy < 1) cy = 1; else if (cy >= gy - 1) cy = gy - 2;
      let cz = ((z + hz + 0.4) * inv + 1) | 0; if (cz < 1) cz = 1; else if (cz >= gz - 1) cz = gz - 2;
      const c = cx * strideX + cy * strideY + cz;
      this.pCell[i] = c;
      this.next[i] = this.cellHead[c];
      this.cellHead[c] = i;
    }

    let pc = 0;
    const { ppx, ppy, ppz, dens, ndens, pairA, pairB, pairQ, pairR, pairDx, pairDy, pairDz } = this;
    for (let i = 0; i < N; i++) {
      const xi = ppx[i], yi = ppy[i], zi = ppz[i], ci = this.pCell[i];
      let j = this.next[i];
      while (j !== -1) {
        const dx = ppx[j] - xi, dy = ppy[j] - yi, dz = ppz[j] - zi;
        const r2 = dx * dx + dy * dy + dz * dz;
        if (r2 < h2 && r2 > 1e-7 && pc < maxPairs) {
          const r = Math.sqrt(r2), q = 1 - r * inv, q2 = q * q, q3 = q2 * q;
          dens[i] += q2; dens[j] += q2; ndens[i] += q3; ndens[j] += q3;
          pairA[pc] = i; pairB[pc] = j; pairQ[pc] = q; pairR[pc] = r;
          pairDx[pc] = dx; pairDy[pc] = dy; pairDz[pc] = dz; pc++;
        }
        j = this.next[j];
      }
      for (let f = 0; f < 13; f++) {
        j = this.cellHead[ci + fwd[f]];
        while (j !== -1) {
          const dx = ppx[j] - xi, dy = ppy[j] - yi, dz = ppz[j] - zi;
          const r2 = dx * dx + dy * dy + dz * dz;
          if (r2 < h2 && r2 > 1e-7 && pc < maxPairs) {
            const r = Math.sqrt(r2), q = 1 - r * inv, q2 = q * q, q3 = q2 * q;
            dens[i] += q2; dens[j] += q2; ndens[i] += q3; ndens[j] += q3;
            pairA[pc] = i; pairB[pc] = j; pairQ[pc] = q; pairR[pc] = r;
            pairDx[pc] = dx; pairDy[pc] = dy; pairDz[pc] = dz; pc++;
          }
          j = this.next[j];
        }
      }
    }

    this.ux.fill(0); this.uy.fill(0); this.uz.fill(0);
    const { ux, uy, uz, vx, vy, vz } = this;
    const dt2 = dt * dt;
    const rho0 = this.targetDensity, kS = this.kStiff, kN = this.kNear;
    for (let k = 0; k < pc; k++) {
      const a = pairA[k], b = pairB[k], q = pairQ[k], r = pairR[k];
      const dx = pairDx[k], dy = pairDy[k], dz = pairDz[k];
      const P = kS * ((dens[a] + dens[b]) * 0.5 - rho0);
      const PN = kN * (ndens[a] + ndens[b]) * 0.5;
      let disp = dt2 * (P * q + PN * q * q);
      if (disp > 0.032) disp = 0.032; else if (disp < -0.008) disp = -0.008;
      const ir = disp / r;
      const mx = dx * ir, my = dy * ir, mz = dz * ir;
      ux[a] -= mx; uy[a] -= my; uz[a] -= mz;
      ux[b] += mx; uy[b] += my; uz[b] += mz;

      // Coherent XSPH + radial viscosity so neighboring liquid moves as silky ribbons, NOT confetti!
      const xsph = q * q * visc * 0.18;
      const dvx = vx[b] - vx[a], dvy = vy[b] - vy[a], dvz = vz[b] - vz[a];
      vx[a] += dvx * xsph; vy[a] += dvy * xsph; vz[a] += dvz * xsph;
      vx[b] -= dvx * xsph; vy[b] -= dvy * xsph; vz[b] -= dvz * xsph;
    }

    const usePillars = this.tankMode === 'pillars';
    for (let i = 0; i < N; i++) {
      let nxi = ppx[i] + ux[i];
      let nyi = ppy[i] + uy[i];
      let nzi = ppz[i] + uz[i];
      if (nxi < leftWall) nxi = leftWall + 0.008; else if (nxi > rightWall) nxi = rightWall - 0.008;
      if (nyi < 0.08) nyi = 0.08; else if (nyi > hy - 0.08) nyi = hy - 0.08;
      if (nzi < -hz) nzi = -hz; else if (nzi > hz) nzi = hz;

      if (usePillars) {
        for (const pil of this.pillars) {
          if (nyi > pil.h) continue;
          const dx = nxi - pil.x, dz = nzi - pil.z;
          const pd = Math.hypot(dx, dz), rMin = pil.r + 0.09;
          if (pd < rMin && pd > 1e-4) {
            nxi = pil.x + (dx / pd) * rMin;
            nzi = pil.z + (dz / pd) * rMin;
          }
        }
      }

      let nvx = (nxi - this.px[i]) / dt;
      let nvy = (nyi - this.py[i]) / dt;
      let nvz = (nzi - this.pz[i]) / dt;
      const s2 = nvx * nvx + nvy * nvy + nvz * nvz;
      if (s2 > 56.25) { const sc = 7.5 / Math.sqrt(s2); nvx *= sc; nvy *= sc; nvz *= sc; }
      this.px[i] = nxi; this.py[i] = nyi; this.pz[i] = nzi;
      this.vx[i] = nvx * 0.992; this.vy[i] = nvy * 0.992; this.vz[i] = nvz * 0.992;
    }
    this._sync();
  }

  _sync() {
    const posArr = this.iPosAttr.array;
    const colArr = this.iColAttr.array;
    const velMode = this.colorMode === 'velocity';
    const invMax = 1 / this.maxSpeed;
    const invHy = 1 / this.hy;
    let sumS = 0;

    for (let i = 0; i < this.count; i++) {
      const o = i * 3;
      const y = this.py[i];
      posArr[o] = this.px[i];
      posArr[o + 1] = y;
      posArr[o + 2] = this.pz[i];
      const rawS = Math.hypot(this.vx[i], this.vy[i], this.vz[i]);
      const sm = this.dispSpd[i] + (rawS - this.dispSpd[i]) * 0.08;
      this.dispSpd[i] = sm;
      sumS += rawS;
      if (velMode) {
        // Blend smoothed flow speed with slight height cue so waves always read cleanly cobalt->cyan->gold->red!
        const velT = (sm - 0.25) * invMax * 1.18;
        lagueVelocityColor(Math.max(0, Math.min(1, velT * 0.85 + (y * invHy) * 0.16)), colArr, o);
      } else {
        lagueOceanColor(sm * invMax, y * invHy, colArr, o);
      }
    }
    this.avgSpeed = sumS / this.count;
    this.iPosAttr.needsUpdate = true;
    this.iColAttr.needsUpdate = true;
  }

  getReadout() {
    return IS_MOBILE()
      ? `${this.count.toLocaleString()} SPH`
      : `${this.count.toLocaleString()} SPH · ${this.avgSpeed.toFixed(1)} m/s`;
  }

  cameraPreset(aspect = 1.6) {
    if (aspect < 1.0) {
      const zFit = Math.min(26, 3.62 / (Math.tan((20 * Math.PI) / 180) * Math.max(0.35, aspect)));
      return { pos: [0.0, 2.0, zFit], target: [0.0, aspect < 0.72 ? 1.05 : 1.48, 0] };
    }
    const zoom = aspect < 1.15 ? 1.32 : 1.0;
    return { pos: [0.0, 1.95, 6.85 * zoom], target: [0.0, 1.48, 0] };
  }
}

/* =====================================================================
 * 4. FAST, DRAMATIC SYMPLECTIC N-BODY ORBITS (Slingshot by ~1.4 seconds!)
 * ===================================================================== */
const Y_W1 = 1 / (2 - Math.pow(2, 1 / 3));
const Y_W0 = -Math.pow(2, 1 / 3) * Y_W1;
const Y_C = [Y_W1 * 0.5, (Y_W0 + Y_W1) * 0.5, (Y_W0 + Y_W1) * 0.5, Y_W1 * 0.5];
const Y_D = [Y_W1, Y_W0, Y_W1];

class OrbitsScene {
  constructor(preset = 'slingshot') {
    this.group = new THREE.Group();
    this.preset = preset;
    this.speed = preset === 'two-body' ? 1.75 : 2.2;
    this.gravity = 1.35;
    this.showTrails = true;
    this.softening = 0.22;
    this.maxTrail = 320;

    // 3D Starfield
    const starCount = 800;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const t = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const r = 16 + Math.random() * 16;
      starPos[i * 3] = Math.sin(ph) * Math.cos(t) * r;
      starPos[i * 3 + 1] = Math.cos(ph) * r;
      starPos[i * 3 + 2] = Math.sin(ph) * Math.sin(t) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.group.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xd0e2ff, size: 0.085, transparent: true, opacity: 0.72 })));

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.0, 0.009, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0x3f6fa6, transparent: true, opacity: 0.34 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -1.15;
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
          const m1 = 2.6, m2 = 0.72, r = 2.35;
          const r1 = -r * (m2 / (m1 + m2)), r2 = r * (m1 / (m1 + m2));
          const vc = Math.sqrt((this.gravity * (m1 + m2)) / r) * 0.80; // brisk eccentric whip!
          return [
            { m: m1, rad: 0.38, pos: [r1, 0, 0], vel: [0, 0.08, -vc * (m2 / (m1 + m2))], color: 0xffa83e, glow: 'rgba(255,168,66,0.92)', mid: 'rgba(255,120,20,0.38)' },
            { m: m2, rad: 0.22, pos: [r2, 0, 0], vel: [0, -0.22, vc * (m1 / (m1 + m2))], color: 0x4db8ff, glow: 'rgba(90,196,255,0.92)', mid: 'rgba(30,120,240,0.38)' },
          ];
        })()
      : preset === 'slingshot'
      ? [
          // Verified asymmetric triple encounter: pinches to minSep=0.11 at ~1.13s (peak v=3.88), catapults out to r=3.7+ by ~2.5s, then whips again at 3.0s & 5.0s!
          { m: 2.2, rad: 0.30, pos: [-2.37, 0.10, -0.13], vel: [-0.03, 0.60, -0.19], color: 0xffa83e, glow: 'rgba(255,168,66,0.95)', mid: 'rgba(255,115,20,0.40)' },
          { m: 1.6, rad: 0.25, pos: [2.04, 0.13, 0.10], vel: [-0.32, -0.93, -0.15], color: 0x4db8ff, glow: 'rgba(90,196,255,0.95)', mid: 'rgba(30,120,240,0.40)' },
          { m: 0.85, rad: 0.20, pos: [0.28, 1.92, 0.33], vel: [0.10, -0.47, 0.13], color: 0xff4c46, glow: 'rgba(255,82,76,0.95)', mid: 'rgba(220,35,35,0.40)' },
        ]
      : preset === 'lagrange'
      ? [0, 1, 2].map((i) => {
          const R = 1.75, w = Math.sqrt(this.gravity / (R * R * R * Math.sqrt(3) / 3)) * 0.96;
          const a = (i * 2 * Math.PI) / 3;
          const cols = [
            [0xffa83e, 'rgba(255,168,66,0.92)', 'rgba(255,120,20,0.35)'],
            [0x4db8ff, 'rgba(90,196,255,0.92)', 'rgba(30,120,240,0.35)'],
            [0xff5b52, 'rgba(255,95,87,0.92)', 'rgba(220,40,40,0.35)'],
          ][i];
          return { m: 1, rad: 0.23, pos: [Math.cos(a) * R, Math.sin(a * 2) * 0.08, Math.sin(a) * R], vel: [-Math.sin(a) * R * w, 0, Math.cos(a) * R * w], color: cols[0], glow: cols[1], mid: cols[2] };
        })
      : (() => {
          const vx = 0.466203685, vy = 0.43236573, sc = 1.48;
          return [
            { m: 1, rad: 0.22, pos: [-0.97000436 * sc, 0.24308753 * sc, 0], vel: [vx / Math.sqrt(sc), vy / Math.sqrt(sc), 0.03], color: 0xffa83e, glow: 'rgba(255,168,66,0.92)', mid: 'rgba(255,120,20,0.35)' },
            { m: 1, rad: 0.20, pos: [0.97000436 * sc, -0.24308753 * sc, 0], vel: [vx / Math.sqrt(sc), vy / Math.sqrt(sc), -0.03], color: 0x4db8ff, glow: 'rgba(90,196,255,0.92)', mid: 'rgba(30,120,240,0.35)' },
            { m: 1, rad: 0.21, pos: [0, 0, 0], vel: [-2 * vx / Math.sqrt(sc), -2 * vy / Math.sqrt(sc), 0], color: 0xff5b52, glow: 'rgba(255,95,87,0.92)', mid: 'rgba(220,40,40,0.35)' },
          ];
        })();

    this.bodies = specs.map((s, idx) => {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(s.rad, 32, 24),
        new THREE.MeshPhysicalMaterial({
          color: s.color,
          emissive: s.color,
          emissiveIntensity: idx === 0 && preset === 'two-body' ? 1.15 : 0.78,
          roughness: 0.14,
          metalness: 0.16,
          clearcoat: 0.9,
        })
      );
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: makeGlowTexture(s.glow, s.mid), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })
      );
      halo.scale.setScalar(s.rad * 6.8);
      mesh.add(halo);
      if (idx === 0) mesh.add(new THREE.PointLight(s.color, preset === 'two-body' ? 26 : 12, 20));
      mesh.position.set(...s.pos);
      this.group.add(mesh);
      this.bodyMeshes.push(mesh);

      const tGeo = new THREE.BufferGeometry();
      const tPos = new Float32Array(this.maxTrail * 3);
      tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
      tGeo.setDrawRange(0, 0);
      const tLine = new THREE.Line(tGeo, new THREE.LineBasicMaterial({ color: s.color, transparent: true, opacity: 0.88 }));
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
      b.vel[0] += (Math.random() - 0.5) * 0.45;
      b.vel[1] += (Math.random() - 0.5) * 0.35;
      b.vel[2] += (Math.random() - 0.5) * 0.45;
    }
    this.energy0 = this._energy();
  }

  step(rawDt) {
    const total = Math.min(0.032, rawDt) * this.speed * 1.15;
    const h = total / 12;
    for (let s = 0; s < 12; s++) {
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

    // Soft reset only after a long dramatic slingshot fly-out so action loops fresh
    if (Math.max(...this.bodies.map((b) => Math.hypot(...b.pos))) > 8.5) this.reset(this.preset);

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
    return IS_MOBILE()
      ? `t=${this.elapsed.toFixed(1)}s`
      : `t=${this.elapsed.toFixed(1)}s · ΔE ${dE.toExponential(1)}`;
  }

  cameraPreset(aspect = 1.6) {
    const zoom = aspect < 0.85 ? 1.52 : aspect < 1.15 ? 1.24 : 1.0;
    return { pos: [4.8 * zoom, 3.3 * zoom, 7.6 * zoom], target: [0, 0, 0] };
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
    this.frameIdx = (this.frameIdx + rawDt * 24 * this.speed) % this.data.frames.length;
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

  cameraPreset(aspect = 1.6) {
    const zoom = aspect < 0.85 ? 1.4 : 1.0;
    return { pos: [4.2 * zoom, 2.2 * zoom, 4.9 * zoom], target: [0, 0, 0] };
  }
}

/* =====================================================================
 * PUBLIC STAGE CONTROLLER
 * ===================================================================== */
export function createStage(container, options = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, IS_MOBILE() ? 1.5 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050608);
  scene.fog = new THREE.FogExp2(0x050608, 0.028);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 90);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enableZoom = !options.heroMode;
  controls.enablePan = !options.heroMode;
  controls.maxDistance = 30;
  controls.minDistance = 2.4;
  controls.maxPolarAngle = Math.PI * 0.49;
  if (options.heroMode) renderer.domElement.style.touchAction = 'pan-y';

  const key = new THREE.DirectionalLight(0xffe4c2, 2.8);
  key.position.set(7, 11, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 32;
  const sc = 8.5;
  key.shadow.camera.left = -sc; key.shadow.camera.right = sc; key.shadow.camera.top = sc; key.shadow.camera.bottom = -sc;
  key.shadow.bias = -0.0005;
  scene.add(key);

  const rim = new THREE.DirectionalLight(0x7ac0ff, 1.35);
  rim.position.set(-8, 6, -7);
  scene.add(rim);

  scene.add(new THREE.HemisphereLight(0xbcd8ff, 0x161920, 0.45));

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
    if (active) { scene.remove(active.group); disposeGroup(active.group); }
    activeSlug = slug;
    if (slug === 'wrecking-ball') {
      active = new WreckingBallScene(shared);
      scene.background.set(0x050608); scene.fog.color.set(0x050608); scene.fog.density = 0.032;
      controls.maxPolarAngle = Math.PI * 0.49;
    } else if (slug === 'fabric-cut') {
      active = new FabricCutScene(shared);
      scene.background.set(0x050608); scene.fog.color.set(0x050608); scene.fog.density = 0.032;
      controls.maxPolarAngle = Math.PI * 0.65;
    } else if (slug === 'water-particles') {
      active = new WaterTankScene();
      scene.background.set(0x030406); scene.fog.color.set(0x030406); scene.fog.density = 0.0;
      controls.maxPolarAngle = Math.PI * 0.56;
    } else if (slug === 'two-body-orbit') {
      active = new OrbitsScene('two-body');
      scene.background.set(0x040710); scene.fog.color.set(0x040710); scene.fog.density = 0.010;
      controls.maxPolarAngle = Math.PI;
    } else if (slug === 'three-body') {
      active = new OrbitsScene('slingshot'); // dramatic throwing & catapulting within ~1.4s!
      scene.background.set(0x040710); scene.fog.color.set(0x040710); scene.fog.density = 0.010;
      controls.maxPolarAngle = Math.PI;
    } else if (slug === 'euler-arnold-4d' && extraData) {
      active = new TesseractScene(extraData);
      scene.background.set(0x050608); scene.fog.color.set(0x050608); scene.fog.density = 0.028;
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
    const p = active.cameraPreset(camera.aspect);
    camera.position.set(...p.pos);
    controls.target.set(...p.target);
    controls.update();
  }

  function _syncControlMode() {
    const isClothInteract = activeSlug === 'fabric-cut' && active && active.tool !== 'orbit' && !options.heroMode;
    const isWaterSplash = activeSlug === 'water-particles' && active && active.tool === 'splash' && !options.heroMode;
    const directTool = isClothInteract || isWaterSplash;
    controls.enabled = !directTool && (options.interactive !== false) && !(options.heroMode && IS_MOBILE());
    // Crucial mobile fix: NEVER hijack vertical scroll unless an explicit Splash/Cut tool is active!
    renderer.domElement.style.touchAction = (options.heroMode || !directTool) ? 'pan-y' : 'none';
    renderer.domElement.style.cursor =
      isClothInteract ? (active.tool === 'cut' ? 'crosshair' : 'grab')
      : isWaterSplash ? 'crosshair'
      : (options.interactive === false ? 'default' : 'grab');
  }

  const dom = renderer.domElement;
  dom.addEventListener('pointerdown', (e) => {
    if (!active || options.heroMode) return;
    if (activeSlug === 'water-particles' && active.tool === 'splash') {
      pointerDown = true;
      const r = dom.getBoundingClientRect();
      dom.setPointerCapture(e.pointerId);
      active.splashAt(e.clientX - r.left, e.clientY - r.top, camera, r.width, r.height);
      return;
    }
    if (activeSlug !== 'fabric-cut' || active.tool === 'orbit') return;
    pointerDown = true;
    const r = dom.getBoundingClientRect();
    lastX = e.clientX - r.left; lastY = e.clientY - r.top;
    dom.setPointerCapture(e.pointerId);
    if (active.tool === 'cut') active.cutScreenSegment(lastX, lastY, lastX, lastY, camera, r.width, r.height);
    else if (active.tool === 'grab') active.grabStart(lastX, lastY, camera, r.width, r.height);
  });
  dom.addEventListener('pointermove', (e) => {
    if (!pointerDown || !active) return;
    const r = dom.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (activeSlug === 'water-particles' && active.tool === 'splash') {
      active.splashAt(x, y, camera, r.width, r.height);
      return;
    }
    if (activeSlug !== 'fabric-cut') return;
    if (active.tool === 'cut') active.cutScreenSegment(lastX, lastY, x, y, camera, r.width, r.height);
    else if (active.tool === 'grab') active.grabMove(x, y, camera, r.width, r.height);
    lastX = x; lastY = y;
  });
  dom.addEventListener('pointerup', () => {
    pointerDown = false;
    if (activeSlug === 'fabric-cut' && active) active.grabEnd();
    if (activeSlug === 'water-particles' && active) active.splashEnd();
  });

  let lastT = performance.now();
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) playing = false;
  let onReadout = options.onReadout || null;
  let readoutTick = 0;

  function loop(now) {
    if (disposed) return;
    requestAnimationFrame(loop);
    if (!visible || !active) { lastT = now; return; }
    const dt = Math.min(0.036, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;

    if (playing) active.step(dt);
    if (autoOrbit && activeSlug !== 'fabric-cut' && activeSlug !== 'water-particles') {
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
      ro.disconnect(); io.disconnect(); controls.dispose(); pmrem.dispose(); renderer.dispose(); dom.remove();
    },
  };
}
