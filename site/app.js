/* Sebastian Engine — Application Controller
 * Drives Hero 3D Stage, Interactive Lab Workbench (with CFD Water Legend & 1.4s Slingshot),
 * Interactive Space Curvature Visualizer, Scroll Choreography, Lightbox (keyboard + swipe),
 * Mobile Drawer, and Live Manifest Telemetry.
 */

import { createStage } from './stage3d.js';

const SCENE_META = {
  'water-particles': {
    title: 'Water particle liquid',
    copy: '1,200 fine spheres colliding dynamically inside a wide steel-rail tank around twin machined brass deflector pillars. Speed maps live from deep blue (calm) through cyan and amber to vivid red (fast jets).',
    hint: 'Drag to orbit · Scroll to zoom',
  },
  'wrecking-ball': {
    title: 'Wrecking ball vs 108-brick wall',
    copy: 'A 90 kg chrome pendulum swings fast off a wide steel gantry straight through a 12×9 beveled masonry wall, firing 90 impact sparks with automatic slow-motion right on collision.',
    hint: 'Drag to orbit · Scroll to zoom',
  },
  'fabric-cut': {
    title: 'Cuttable fabric mesh',
    copy: 'A 24×17 high-resolution mass-spring sheet (408 joints, 1,500+ springs; scaled cleanly on phones) pinned along a brass rail. Swipe fast across any spring or red joint to sever it live.',
    hint: 'Drag across springs and red joints to cut',
  },
  'three-body': {
    title: 'Three-body slingshot',
    copy: 'Tuned asymmetric initial conditions dive three luminous bodies into a close gravitational pinch and catapult/throw within ~1.4 seconds. Switch presets anytime to compare periodic choreography.',
    hint: 'Slingshot ~1.4s · Drag to orbit',
  },
  'two-body-orbit': {
    title: 'Two-body binary orbit',
    copy: 'An unequal-mass solar star casting real light onto an orbiting ice exoplanet. Driven indefinitely by a 4th-order symplectic Yoshida integrator with brisk orbital speed.',
    hint: 'Running indefinitely · Drag to orbit',
  },
  'euler-arnold-4d': {
    title: '4D Euler–Arnold tesseract',
    copy: 'Real exported 4D rigid-body rotation from the Rust engine core tumbling across all six planes of so(4) with conserved Casimirs.',
    hint: 'Real Rust export · Drag to orbit',
  },
};

const CURVATURE_INFO = {
  '-1': {
    copy: 'Hyperbolic space (σ = −1) flares outward like a saddle. Two identical straight paths launched parallel drift apart faster and faster—and triangle angles sum to less than 180°.',
    tag: 'Parallel paths diverge',
  },
  '0': {
    copy: 'Standard engines hard-code flat 3D space (σ = 0): two parallel lines launched side by side never meet and never drift apart. Sebastian lets one scalar switch space live between hyperbolic, flat, and spherical.',
    tag: 'Parallel paths stay equidistant',
  },
  '1': {
    copy: 'Spherical space (σ = +1) wraps closed like the surface of a globe. Two straight paths launched parallel curve toward each other and cross—and triangle angles sum to more than 180°.',
    tag: 'Parallel paths converge & meet',
  },
};

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const ch of children) {
    if (ch == null) continue;
    node.appendChild(typeof ch === 'string' ? document.createTextNode(ch) : ch);
  }
  return node;
}

function makeSlider(label, min, max, step, value, fmt, onChange) {
  const valEl = el('span', { class: 'ctrl-field-val', text: fmt(value) });
  const input = el('input', { type: 'range', class: 'ctrl-range', min, max, step, value, 'aria-label': label });
  input.addEventListener('input', () => {
    const v = Number(input.value);
    valEl.textContent = fmt(v);
    onChange(v);
  });
  return el('label', { class: 'ctrl-field' }, [
    el('span', { class: 'ctrl-field-head' }, [el('span', { text: label }), valEl]),
    input,
  ]);
}

function makeVelocityLegend(maxSpeed = 6.2) {
  return el('div', { class: 'velocity-legend', id: 'velocity-legend' }, [
    el('div', { class: 'velocity-legend-head' }, [
      el('span', { text: 'Flow speed scale' }),
      el('span', { class: 'velocity-legend-unit', text: 'CFD ramp' }),
    ]),
    el('div', { class: 'velocity-bar', role: 'img', 'aria-label': 'Velocity color scale from calm blue through cyan and amber to fast red' }),
    el('div', { class: 'velocity-ticks' }, [
      el('span', { text: '0 m/s' }),
      el('span', { text: `${(maxSpeed * 0.5).toFixed(1)} m/s` }),
      el('span', { text: `${maxSpeed.toFixed(1)}+ m/s` }),
    ]),
  ]);
}

function renderLabControls(stage, slug, readoutEl) {
  const box = document.getElementById('lab-controls');
  box.innerHTML = '';
  const sim = stage.getActive();
  if (!sim) return;

  if (slug === 'water-particles') {
    const legend = makeVelocityLegend(sim.maxSpeed || 6.2);
    legend.hidden = sim.colorMode !== 'velocity';

    const modeBtns = [];
    const addMode = (mode, label) => {
      const b = el('button', {
        type: 'button',
        class: 'ctrl-btn',
        'aria-pressed': String(sim.colorMode === mode),
        text: label,
      });
      b.addEventListener('click', () => {
        sim.colorMode = mode;
        sim._sync?.();
        modeBtns.forEach(([m, mb]) => mb.setAttribute('aria-pressed', String(m === mode)));
        legend.hidden = mode !== 'velocity';
        readoutEl.textContent = sim.getReadout();
      });
      modeBtns.push([mode, b]);
      return b;
    };

    const wave = el('button', { type: 'button', class: 'ctrl-btn accent', text: 'Trigger wave' });
    wave.addEventListener('click', () => sim.triggerWave());
    const pour = el('button', { type: 'button', class: 'ctrl-btn', text: 'Pour red jet' });
    pour.addEventListener('click', () => sim.pourBurst());
    const reset = el('button', { type: 'button', class: 'ctrl-btn', text: 'Reset tank' });
    reset.addEventListener('click', () => sim.reset());
    const cam = el('button', { type: 'button', class: 'ctrl-btn', text: 'Reset camera' });
    cam.addEventListener('click', () => stage.resetCamera());

    box.append(
      el('div', { class: 'ctrl-group-label', text: 'Color mapping' }),
      el('div', { class: 'ctrl-row' }, [addMode('velocity', 'Velocity'), addMode('sapphire', 'Sapphire')]),
      legend,
      el('div', { class: 'ctrl-row' }, [wave, pour]),
      makeSlider('Viscosity', 0, 1, 0.05, sim.viscosity, (v) => v.toFixed(2), (v) => { sim.viscosity = v; }),
      el('div', { class: 'ctrl-row' }, [reset, cam])
    );
  } else if (slug === 'wrecking-ball') {
    const launch = el('button', { type: 'button', class: 'ctrl-btn accent', text: 'Launch swing' });
    launch.addEventListener('click', () => sim.launch());
    const slow = el('button', { type: 'button', class: 'ctrl-btn', 'aria-pressed': String(sim.slowMo), text: 'Slow-mo' });
    slow.addEventListener('click', () => {
      sim.slowMo = !sim.slowMo;
      slow.setAttribute('aria-pressed', String(sim.slowMo));
    });
    const cam = el('button', { type: 'button', class: 'ctrl-btn', text: 'Reset camera' });
    cam.addEventListener('click', () => stage.resetCamera());
    box.append(
      el('div', { class: 'ctrl-row' }, [launch, slow]),
      makeSlider('Pull angle', 0.5, 1.35, 0.05, sim.pullAngle, (v) => `${Math.round(v * 57.3)}°`, (v) => { sim.pullAngle = v; }),
      makeSlider('Ball mass', 30, 140, 5, sim.ballMass, (v) => `${v} kg`, (v) => { sim.ballMass = v; }),
      el('div', { class: 'ctrl-row' }, [cam])
    );
  } else if (slug === 'fabric-cut') {
    const tools = [];
    const addTool = (id, label) => {
      const b = el('button', { type: 'button', class: 'ctrl-btn', 'aria-pressed': String(sim.tool === id), text: label });
      b.addEventListener('click', () => {
        sim.tool = id;
        tools.forEach(([tid, tb]) => tb.setAttribute('aria-pressed', String(tid === id)));
        stage.syncControlMode();
        document.getElementById('lab-hint').textContent =
          id === 'cut' ? 'Drag across springs and red joints to cut' :
          id === 'grab' ? 'Drag any red joint node to stretch cloth' : 'Drag to orbit 3D camera';
      });
      tools.push([id, b]);
      return b;
    };
    const slice = el('button', { type: 'button', class: 'ctrl-btn accent', text: 'Auto slice' });
    slice.addEventListener('click', () => sim.autoSlice());
    const reset = el('button', { type: 'button', class: 'ctrl-btn', text: 'Reset cloth' });
    reset.addEventListener('click', () => sim.reset());
    const pin = el('button', { type: 'button', class: 'ctrl-btn', text: sim.pinMode === 'top' ? 'Pin: Top row' : 'Pin: 3 points' });
    pin.addEventListener('click', () => {
      const next = sim.pinMode === 'top' ? 'corners' : 'top';
      sim.setPinMode(next);
      pin.textContent = next === 'top' ? 'Pin: Top row' : 'Pin: 3 points';
    });
    const grav = el('button', { type: 'button', class: 'ctrl-btn', 'aria-pressed': String(sim.gravityOn), text: sim.gravityOn ? 'Gravity: On' : 'Gravity: Off' });
    grav.addEventListener('click', () => {
      sim.gravityOn = !sim.gravityOn;
      grav.setAttribute('aria-pressed', String(sim.gravityOn));
      grav.textContent = sim.gravityOn ? 'Gravity: On' : 'Gravity: Off';
    });

    box.append(
      el('div', { class: 'ctrl-row ctrl-row-3' }, [addTool('cut', 'Cut'), addTool('grab', 'Grab'), addTool('orbit', 'Orbit')]),
      el('div', { class: 'ctrl-row' }, [slice, reset]),
      el('div', { class: 'ctrl-row' }, [pin, grav]),
      makeSlider('Wind strength', 0, 3.2, 0.1, sim.wind, (v) => v.toFixed(1), (v) => { sim.wind = v; })
    );
  } else if (slug === 'two-body-orbit' || slug === 'three-body') {
    if (slug === 'three-body') {
      const sel = el('select', { class: 'ctrl-select', 'aria-label': 'Three-body preset' }, [
        el('option', { value: 'slingshot', text: 'Slingshot (~1.4s catapult)' }),
        el('option', { value: 'figure-eight', text: 'Figure-eight choreography' }),
        el('option', { value: 'lagrange', text: 'Lagrange triangle' }),
      ]);
      sel.value = sim.preset;
      sel.addEventListener('change', () => sim.reset(sel.value));
      box.append(sel);
    }
    const nudge = el('button', { type: 'button', class: 'ctrl-btn accent', text: 'Nudge orbit' });
    nudge.addEventListener('click', () => sim.nudge());
    const trails = el('button', { type: 'button', class: 'ctrl-btn', 'aria-pressed': String(sim.showTrails), text: 'Trails' });
    trails.addEventListener('click', () => {
      sim.showTrails = !sim.showTrails;
      trails.setAttribute('aria-pressed', String(sim.showTrails));
    });
    const reset = el('button', { type: 'button', class: 'ctrl-btn', text: 'Reset' });
    reset.addEventListener('click', () => sim.reset(sim.preset));
    box.append(
      el('div', { class: 'ctrl-row ctrl-row-3' }, [nudge, trails, reset]),
      makeSlider('Orbit speed', 0.5, 3.5, 0.05, sim.speed, (v) => `${v.toFixed(2)}×`, (v) => { sim.speed = v; }),
      makeSlider('Gravity', 0.5, 2.0, 0.05, sim.gravity, (v) => `${v.toFixed(2)}G`, (v) => { sim.gravity = v; })
    );
  } else if (slug === 'euler-arnold-4d') {
    const cam = el('button', { type: 'button', class: 'ctrl-btn', text: 'Reset camera' });
    cam.addEventListener('click', () => stage.resetCamera());
    box.append(
      makeSlider('Rotation speed', 0.2, 2.5, 0.1, sim.speed, (v) => `${v.toFixed(1)}×`, (v) => { sim.speed = v; }),
      el('div', { class: 'ctrl-row' }, [cam])
    );
  }
  readoutEl.textContent = sim.getReadout();
}

/* ---------- Interactive 2D Space Curvature Visualizer ---------- */
function initCurvatureDial() {
  const canvas = document.getElementById('curvature-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const explainer = document.getElementById('curv-explainer');
  const tag = document.getElementById('curv-tag');
  const btns = document.querySelectorAll('.curv-btn');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let targetCurv = 0;
  let currentCurv = 0;
  let pulse = 0;
  let visible = false;
  let rafId = 0;
  let lastT = performance.now();

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(260, Math.floor(rect.width));
    const h = Math.max(180, Math.floor(rect.height));
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(w, h);
  }

  function warp(u, v, k, w, h) {
    // u in [-1, 1] across width, v in [-1, 1] from bottom to top
    const cx = w * 0.5;
    const cy = h * 0.52;
    const sx = w * 0.40;
    const sy = h * 0.38;

    // Bend factor smoothly interpolates hyperbolic (-1 saddle flare), flat (0), spherical (+1 convergence)
    const flare = Math.exp(-k * v * 0.85);
    const xScaled = k >= 0
      ? u * Math.cos(k * Math.min(1.22, Math.abs(v) * 1.15) * 0.92) * (1 - k * 0.08 * (v * v))
      : u * (0.48 + 0.52 * flare);
    // Gentle vertical curvature bend for horizon cue
    const yBend = k * (u * u) * 0.22;
    const x = cx + xScaled * sx;
    const y = cy - (v + yBend) * sy;
    return [x, y];
  }

  function draw(w, h) {
    ctx.clearRect(0, 0, w, h);

    // Subtle radial ambient backdrop
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, w * 0.62);
    grad.addColorStop(0, currentCurv < -0.2 ? 'rgba(42, 118, 224, 0.14)' : currentCurv > 0.2 ? 'rgba(232, 171, 88, 0.14)' : 'rgba(95, 180, 255, 0.09)');
    grad.addColorStop(1, 'rgba(7, 9, 13, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Geodesic grid lines (longitudinal & latitudinal)
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(116, 172, 240, 0.28)';
    const steps = 28;
    for (let gi = -4; gi <= 4; gi++) {
      const u = gi / 4;
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const v = -1 + (s / steps) * 2;
        const [x, y] = warp(u, v, currentCurv, w, h);
        if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    for (let gj = -3; gj <= 3; gj++) {
      const v = gj / 3;
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const u = -1 + (s / steps) * 2;
        const [x, y] = warp(u, v, currentCurv, w, h);
        if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Center axis cue
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    for (let s = 0; s <= steps; s++) {
      const v = -1 + (s / steps) * 2;
      const [x, y] = warp(0, v, currentCurv, w, h);
      if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Two gold parallel trajectories launched identically from bottom edge (u = -0.34, +0.34)
    const starts = [-0.34, 0.34];
    const tTravel = (pulse % 1);
    for (const u0 of starts) {
      ctx.strokeStyle = '#e8ab58';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let s = 0; s <= 40; s++) {
        const v = -0.96 + (s / 40) * 1.92;
        const [x, y] = warp(u0, v, currentCurv, w, h);
        if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Traveling photon dot along each path
      const vDot = -0.96 + tTravel * 1.92;
      const [dx, dy] = warp(u0, vDot, currentCurv, w, h);
      const glow = ctx.createRadialGradient(dx, dy, 1, dx, dy, 13);
      glow.addColorStop(0, 'rgba(255, 224, 155, 0.95)');
      glow.addColorStop(0.45, 'rgba(232, 171, 88, 0.45)');
      glow.addColorStop(1, 'rgba(232, 171, 88, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(dx, dy, 13, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fff3d6';
      ctx.beginPath();
      ctx.arc(dx, dy, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sigma badge readout drawn sharply inside top-left
    ctx.font = '600 12px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(245, 246, 248, 0.88)';
    const label = currentCurv < -0.5 ? `σ = ${currentCurv.toFixed(2)}  Hyperbolic`
      : currentCurv > 0.5 ? `σ = +${currentCurv.toFixed(2)}  Spherical`
      : `σ = ${Math.abs(currentCurv) < 0.01 ? '0.00' : (currentCurv > 0 ? '+' : '') + currentCurv.toFixed(2)}  Flat Euclidean`;
    ctx.fillText(label, 16, 24);
  }

  function tick(now) {
    if (!visible) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;
    if (reduced) {
      currentCurv = targetCurv;
      pulse = 0.55;
    } else {
      currentCurv += (targetCurv - currentCurv) * Math.min(1, dt * 6.5);
      pulse = (pulse + dt * 0.42) % 1;
    }
    const rect = canvas.getBoundingClientRect();
    draw(Math.max(260, rect.width), Math.max(180, rect.height));
    rafId = requestAnimationFrame(tick);
  }

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  const io = new IntersectionObserver((entries) => {
    const nextVis = Boolean(entries[0]?.isIntersecting);
    if (nextVis && !visible) {
      visible = true;
      lastT = performance.now();
      rafId = requestAnimationFrame(tick);
    } else if (!nextVis && visible) {
      visible = false;
      cancelAnimationFrame(rafId);
    }
  }, { threshold: 0.05 });
  io.observe(canvas);

  btns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = Number(btn.dataset.curvature);
      targetCurv = val;
      if (reduced) currentCurv = val;
      btns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      const info = CURVATURE_INFO[String(val)];
      if (info) {
        explainer.textContent = info.copy;
        tag.textContent = info.tag;
      }
      if (!visible || reduced) {
        const rect = canvas.getBoundingClientRect();
        draw(Math.max(260, rect.width), Math.max(180, rect.height));
      }
    });
  });
}

let tesseractCache = null;
async function loadTesseract() {
  if (!tesseractCache) {
    const res = await fetch('./data/demos/euler-arnold-4d.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    tesseractCache = await res.json();
  }
  return tesseractCache;
}

function initMobileMenu() {
  const btn = document.getElementById('menu-toggle');
  const drawer = document.getElementById('mobile-drawer');
  btn.addEventListener('click', () => {
    const open = drawer.hidden;
    drawer.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  });
  drawer.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => {
    drawer.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  }));
}

function initLightbox() {
  const box = document.getElementById('lightbox');
  const img = document.getElementById('lightbox-img');
  const cap = document.getElementById('lightbox-caption');
  const items = Array.from(document.querySelectorAll('[data-lightbox]'));
  let idx = 0;

  const show = (i) => {
    idx = (i + items.length) % items.length;
    const item = items[idx];
    img.src = item.dataset.lightbox;
    img.alt = item.dataset.caption || 'Blender Cycles render';
    cap.textContent = `${item.dataset.caption || ''}  (${idx + 1}/${items.length})`;
    box.hidden = false;
  };
  const close = () => { box.hidden = true; };

  items.forEach((btn, i) => btn.addEventListener('click', () => show(i)));
  document.getElementById('lightbox-close').addEventListener('click', close);
  document.getElementById('lightbox-prev')?.addEventListener('click', () => show(idx - 1));
  document.getElementById('lightbox-next')?.addEventListener('click', () => show(idx + 1));
  box.addEventListener('click', (e) => { if (e.target === box) close(); });

  let touchX = null;
  box.addEventListener('touchstart', (e) => { touchX = e.touches[0]?.clientX ?? null; }, { passive: true });
  box.addEventListener('touchend', (e) => {
    if (touchX == null) return;
    const dx = (e.changedTouches[0]?.clientX ?? touchX) - touchX;
    touchX = null;
    if (Math.abs(dx) > 48) show(dx < 0 ? idx + 1 : idx - 1);
  }, { passive: true });

  window.addEventListener('keydown', (e) => {
    if (box.hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') show(idx + 1);
    else if (e.key === 'ArrowLeft') show(idx - 1);
  });
}

function initScrollPolish() {
  const bar = document.getElementById('scroll-progress');
  const navLinks = Array.from(document.querySelectorAll('.desktop-nav a[href^="#"]'));
  const sections = navLinks.map((a) => document.querySelector(a.getAttribute('href'))).filter(Boolean);
  let ticking = false;

  const updateBar = () => {
    ticking = false;
    if (!bar) return;
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    bar.style.transform = `scaleX(${Math.max(0, Math.min(1, window.scrollY / max)).toFixed(4)})`;
  };
  window.addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(updateBar); }
  }, { passive: true });
  updateBar();

  if (sections.length) {
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const id = `#${en.target.id}`;
        navLinks.forEach((a) => {
          const match = a.getAttribute('href') === id;
          a.classList.toggle('is-active', match);
          if (match) a.setAttribute('aria-current', 'location');
          else a.removeAttribute('aria-current');
        });
      }
    }, { rootMargin: '-35% 0px -55% 0px', threshold: 0 });
    sections.forEach((s) => io.observe(s));
  }
}

function initReveal() {
  const targets = document.querySelectorAll('.feature-row, .stat-item, .gallery-item, .detail-block');
  targets.forEach((n, i) => {
    n.classList.add('reveal');
    if (n.classList.contains('stat-item') || n.classList.contains('gallery-item')) {
      n.style.transitionDelay = `${Math.min(220, (i % 4) * 55)}ms`;
    }
  });
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (en.isIntersecting) {
        en.target.classList.add('is-visible');
        io.unobserve(en.target);
      }
    }
  }, { threshold: 0.01, rootMargin: '0px 0px 90px 0px' });
  document.querySelectorAll('.reveal').forEach((n) => io.observe(n));
}

async function initManifest() {
  try {
    const res = await fetch('./data/manifest.json', { cache: 'no-store' });
    if (!res.ok) return;
    const m = await res.json();
    const scenesEl = document.getElementById('stat-scenes');
    if (scenesEl && m.demos?.length) scenesEl.textContent = String(m.demos.length);
    const schEl = document.getElementById('stat-schlaefli');
    if (schEl && m.telemetry?.schlaefli_residual) schEl.textContent = m.telemetry.schlaefli_residual;
    const casEl = document.getElementById('stat-casimir');
    if (casEl && m.telemetry?.casimirs) {
      const diff = Math.abs(m.telemetry.casimirs.c1_after - m.telemetry.casimirs.c1_before);
      casEl.textContent = diff.toFixed(2);
    }
  } catch (_) {}
}

function centerTabOnMobile(btn) {
  if (window.innerWidth <= 900 && btn?.scrollIntoView) {
    btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }
}

function boot() {
  initMobileMenu();
  initLightbox();
  initCurvatureDial();
  initScrollPolish();
  initReveal();
  initManifest();

  const copyBtn = document.getElementById('copy-cmd');
  const codeEl = document.getElementById('source-code');
  copyBtn?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(codeEl.textContent.trim());
      copyBtn.textContent = 'Copied';
      setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1400);
    } catch (_) {
      copyBtn.textContent = 'Copy failed';
    }
  });

  // Hero 3D Stage
  const heroHost = document.getElementById('hero-stage');
  let heroStage = null;
  try {
    heroStage = createStage(heroHost, { heroMode: true, autoOrbit: true, interactive: true });
    heroHost.querySelector('.webgl-fallback')?.remove();
    heroStage.setScene('wrecking-ball');
  } catch (err) {
    console.warn('WebGL hero fallback active:', err);
  }

  const heroTabs = document.querySelectorAll('[data-hero-scene]');
  heroTabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      const slug = btn.dataset.heroScene;
      heroTabs.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      centerTabOnMobile(btn);
      if (heroStage) heroStage.setScene(slug);
    });
  });

  // Interactive Lab Workbench
  const labHost = document.getElementById('lab-stage');
  const readoutEl = document.getElementById('lab-readout');
  const titleEl = document.getElementById('lab-title');
  const copyEl = document.getElementById('lab-copy');
  const hintEl = document.getElementById('lab-hint');
  const playBtn = document.getElementById('lab-play-btn');
  const expandBtn = document.getElementById('lab-expand-btn');
  const exitFsBtn = document.getElementById('lab-exit-fs');

  let labStage = null;
  try {
    labStage = createStage(labHost, {
      heroMode: false,
      autoOrbit: false,
      interactive: true,
      onReadout: (txt) => { readoutEl.textContent = txt; },
    });
  } catch (err) {
    readoutEl.textContent = 'WebGL unavailable — view Blender renders below';
    console.warn('WebGL lab fallback active:', err);
  }

  async function selectLabScene(slug) {
    let activeBtn = null;
    document.querySelectorAll('[data-lab-scene]').forEach((b) => {
      const active = b.dataset.labScene === slug;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
      if (active) activeBtn = b;
    });
    centerTabOnMobile(activeBtn);

    const meta = SCENE_META[slug];
    if (meta) {
      titleEl.textContent = meta.title;
      copyEl.textContent = meta.copy;
      hintEl.textContent = meta.hint;
    }
    if (!labStage) return;

    labHost.classList.add('is-switching');
    if (slug === 'euler-arnold-4d') {
      readoutEl.textContent = 'Loading 4D export…';
      try {
        const data = await loadTesseract();
        labStage.setScene(slug, data);
      } catch (err) {
        readoutEl.textContent = `Load error: ${err.message}`;
        labHost.classList.remove('is-switching');
        return;
      }
    } else {
      labStage.setScene(slug);
    }
    requestAnimationFrame(() => labHost.classList.remove('is-switching'));
    labStage.setPlaying(true);
    playBtn.textContent = 'Pause';
    renderLabControls(labStage, slug, readoutEl);
  }

  document.querySelectorAll('[data-lab-scene]').forEach((btn) => {
    btn.addEventListener('click', () => selectLabScene(btn.dataset.labScene));
  });

  document.querySelectorAll('[data-jump-scene]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectLabScene(btn.dataset.jumpScene);
      document.getElementById('lab').scrollIntoView({ behavior: 'smooth' });
    });
  });

  playBtn.addEventListener('click', () => {
    if (!labStage) return;
    const next = !labStage.isPlaying();
    labStage.setPlaying(next);
    playBtn.textContent = next ? 'Pause' : 'Play';
  });

  const setFullscreen = (on) => {
    document.body.classList.toggle('lab-fullscreen', on);
    exitFsBtn.hidden = !on;
    setTimeout(() => labStage?.resize(), 40);
  };
  expandBtn.addEventListener('click', () => setFullscreen(true));
  exitFsBtn.addEventListener('click', () => setFullscreen(false));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('lab-fullscreen')) setFullscreen(false);
  });

  selectLabScene('water-particles');
}

boot();
