/* sebastian. — Application Controller
 * Drives Optical Chamber Hero (default 4,704-particle SPH tank), Full-Width Cinema Lab,
 * Archival Ink-on-Paper Curvature Plotter, Scroll Progress, Lightbox, and Mobile Drawer.
 */

import { createStage } from './stage3d.js';

const SCENE_META = {
  'water-particles': {
    title: 'Water SPH fluid tank',
    copy: '5,184 fine particles (2,970 mobile) driven by XSPH-coherent Double-Density Relaxation, rendered as analytic WebGL2 ray-sphere impostors with sun specular and per-pixel depth.',
    hint: 'Drag through water to splash',
  },
  'wrecking-ball': {
    title: 'Wrecking ball vs 108 bricks',
    copy: 'A 90 kg chrome pendulum swings off an 8.8m steel gantry through a 12×9 beveled brick wall, firing 90 sparks and dipping briefly into slow-motion on impact.',
    hint: 'Drag to orbit · Scroll to zoom',
  },
  'fabric-cut': {
    title: 'Cuttable fabric mesh',
    copy: '24×17 mass-spring sheet (408 joints, 1,500+ springs; scaled cleanly on phones). Drag fast across structural or shear springs to sever live.',
    hint: 'Drag across springs to cut',
  },
  'three-body': {
    title: 'Three-body slingshot',
    copy: 'Asymmetric masses dive into a tight pinch (~1.13s) and catapult outward at high speed—integrated with 12-substep 4th-order symplectic Yoshida steps.',
    hint: 'Catapult ~1.1–1.4s · Drag to orbit',
  },
  'two-body-orbit': {
    title: 'Two-body binary orbit',
    copy: 'Unequal-mass solar star and exoplanet orbiting their mutual barycenter indefinitely via 4th-order symplectic Yoshida stepping.',
    hint: 'Running indefinitely · Drag to orbit',
  },
  'euler-arnold-4d': {
    title: '4D Euler–Arnold tesseract',
    copy: 'Real exported 4D rigid-body rotation from the Rust engine core tumbling across all six planes of so(4) with conserved Casimirs.',
    hint: 'Rust export · Drag to orbit',
  },
};

const CURVATURE_INFO = {
  '-1': {
    copy: 'Hyperbolic space (σ = −1) flares outward like a saddle. Two identical parallel launches drift apart exponentially—triangle angles sum below 180°.',
    tag: 'Paths diverge',
  },
  '0': {
    copy: 'Every standard engine locks you into flat 3D space (σ = 0): two identical parallel launches stay equidistant forever. One scalar in Sebastian bends the rules of space live.',
    tag: 'Equidistant forever',
  },
  '1': {
    copy: 'Spherical space (σ = +1) closes like a globe. Two identical parallel launches curve inward and intersect—triangle angles sum above 180°.',
    tag: 'Paths converge & cross',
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

function makeSegCluster(label, options, initial, onPick) {
  const btns = [];
  const row = el('div', { class: 'ctrl-seg' });
  for (const [val, text] of options) {
    const b = el('button', { type: 'button', class: 'c-btn', 'aria-pressed': String(initial === val), text });
    b.addEventListener('click', () => {
      btns.forEach(([v, node]) => node.setAttribute('aria-pressed', String(v === val)));
      onPick(val);
    });
    btns.push([val, b]);
    row.appendChild(b);
  }
  return el('div', { class: 'ctrl-cluster' }, [el('span', { class: 'ctrl-lbl', text: label }), row]);
}

function makeSlider(label, min, max, step, value, fmt, onChange) {
  const valEl = el('span', { text: fmt(value) });
  const input = el('input', { type: 'range', class: 'ctrl-range', min, max, step, value, 'aria-label': label });
  input.addEventListener('input', () => {
    const v = Number(input.value);
    valEl.textContent = fmt(v);
    onChange(v);
  });
  return el('label', { class: 'ctrl-slider-wrap' }, [
    el('span', { class: 'ctrl-slider-head' }, [el('span', { text: label }), valEl]),
    input,
  ]);
}

function renderLabControls(stage, slug, readoutEl) {
  const box = document.getElementById('lab-controls');
  box.innerHTML = '';
  const sim = stage.getActive();
  if (!sim) return;

  if (slug === 'water-particles') {
    const legend = el('div', { class: 'cfd-legend' }, [
      el('span', { class: 'ctrl-lbl', text: 'Velocity ramp' }),
      el('div', { class: 'cfd-bar', role: 'img', 'aria-label': 'Cobalt calm to red fast velocity scale' }),
      el('div', { class: 'cfd-ticks' }, [
        el('span', { text: '0 m/s' }),
        el('span', { text: '3.2 m/s' }),
        el('span', { text: '6.4+' }),
      ]),
    ]);
    legend.hidden = sim.colorMode !== 'velocity';

    const slam = el('button', { type: 'button', class: 'c-btn standalone is-primary', text: 'Slam wave' });
    slam.addEventListener('click', () => sim.triggerWave());
    const reset = el('button', { type: 'button', class: 'c-btn standalone', text: 'Reset' });
    reset.addEventListener('click', () => sim.reset());

    box.append(
      makeSegCluster('Color', [['velocity', 'Velocity'], ['ocean', 'Ocean']], sim.colorMode, (m) => {
        sim.colorMode = m;
        sim._sync?.();
        legend.hidden = m !== 'velocity';
        readoutEl.textContent = sim.getReadout();
      }),
      makeSegCluster('Tank', [['waves', 'Waves'], ['dambreak', 'Dam'], ['pillars', 'Pillars']], sim.tankMode, (m) => {
        sim.setTankMode(m);
      }),
      makeSegCluster('Pointer', [['splash', 'Splash'], ['orbit', 'Orbit']], sim.tool, (t) => {
        sim.tool = t;
        stage.syncControlMode();
        document.getElementById('lab-hint').textContent = t === 'splash' ? 'Drag through water to splash' : 'Drag to orbit 3D tank';
      }),
      legend,
      makeSlider('Viscosity', 0, 0.55, 0.02, sim.viscosity, (v) => v.toFixed(2), (v) => { sim.viscosity = v; }),
      makeSlider('Wave speed', 0.4, 1.8, 0.05, sim.waveSpeed, (v) => `${v.toFixed(2)}×`, (v) => { sim.waveSpeed = v; }),
      el('div', { class: 'ctrl-cluster' }, [
        el('span', { class: 'ctrl-lbl', text: 'Actions' }),
        el('div', { style: 'display:flex;gap:6px;' }, [slam, reset]),
      ])
    );
  } else if (slug === 'wrecking-ball') {
    const launch = el('button', { type: 'button', class: 'c-btn standalone is-primary', text: 'Launch' });
    launch.addEventListener('click', () => sim.launch());
    const slow = el('button', { type: 'button', class: 'c-btn standalone', 'aria-pressed': String(sim.slowMo), text: 'Slow-mo' });
    slow.addEventListener('click', () => { sim.slowMo = !sim.slowMo; slow.setAttribute('aria-pressed', String(sim.slowMo)); });
    const cam = el('button', { type: 'button', class: 'c-btn standalone', text: 'Reset cam' });
    cam.addEventListener('click', () => stage.resetCamera());
    box.append(
      el('div', { style: 'display:flex;gap:6px;' }, [launch, slow, cam]),
      makeSlider('Pull angle', 0.5, 1.35, 0.05, sim.pullAngle, (v) => `${Math.round(v * 57.3)}°`, (v) => { sim.pullAngle = v; }),
      makeSlider('Ball mass', 30, 140, 5, sim.ballMass, (v) => `${v} kg`, (v) => { sim.ballMass = v; })
    );
  } else if (slug === 'fabric-cut') {
    const slice = el('button', { type: 'button', class: 'c-btn standalone is-primary', text: 'Auto slice' });
    slice.addEventListener('click', () => sim.autoSlice());
    const reset = el('button', { type: 'button', class: 'c-btn standalone', text: 'Reset' });
    reset.addEventListener('click', () => sim.reset());
    const grav = el('button', { type: 'button', class: 'c-btn standalone', 'aria-pressed': String(sim.gravityOn), text: sim.gravityOn ? 'Gravity on' : 'Gravity off' });
    grav.addEventListener('click', () => {
      sim.gravityOn = !sim.gravityOn;
      grav.setAttribute('aria-pressed', String(sim.gravityOn));
      grav.textContent = sim.gravityOn ? 'Gravity on' : 'Gravity off';
    });
    box.append(
      makeSegCluster('Tool', [['cut', 'Cut'], ['grab', 'Grab'], ['orbit', 'Orbit']], sim.tool, (id) => {
        sim.tool = id;
        stage.syncControlMode();
        document.getElementById('lab-hint').textContent =
          id === 'cut' ? 'Drag across springs to cut' : id === 'grab' ? 'Drag red joints to pull' : 'Drag to orbit';
      }),
      makeSegCluster('Pins', [['top', 'Top row'], ['corners', '3 pts']], sim.pinMode, (m) => sim.setPinMode(m)),
      el('div', { style: 'display:flex;gap:6px;' }, [slice, grav, reset]),
      makeSlider('Wind', 0, 3.2, 0.1, sim.wind, (v) => v.toFixed(1), (v) => { sim.wind = v; })
    );
  } else if (slug === 'two-body-orbit' || slug === 'three-body') {
    if (slug === 'three-body') {
      const sel = el('select', { class: 'ctrl-select', 'aria-label': 'Three-body preset' }, [
        el('option', { value: 'slingshot', text: 'Slingshot (~1.4s catapult)' }),
        el('option', { value: 'figure-eight', text: 'Figure-eight' }),
        el('option', { value: 'lagrange', text: 'Lagrange triangle' }),
      ]);
      sel.value = sim.preset;
      sel.addEventListener('change', () => sim.reset(sel.value));
      box.append(sel);
    }
    const nudge = el('button', { type: 'button', class: 'c-btn standalone is-primary', text: 'Nudge' });
    nudge.addEventListener('click', () => sim.nudge());
    const trails = el('button', { type: 'button', class: 'c-btn standalone', 'aria-pressed': String(sim.showTrails), text: 'Trails' });
    trails.addEventListener('click', () => { sim.showTrails = !sim.showTrails; trails.setAttribute('aria-pressed', String(sim.showTrails)); });
    const reset = el('button', { type: 'button', class: 'c-btn standalone', text: 'Reset' });
    reset.addEventListener('click', () => sim.reset(sim.preset));
    box.append(
      el('div', { style: 'display:flex;gap:6px;' }, [nudge, trails, reset]),
      makeSlider('Speed', 0.5, 3.5, 0.05, sim.speed, (v) => `${v.toFixed(2)}×`, (v) => { sim.speed = v; }),
      makeSlider('Gravity', 0.5, 2.0, 0.05, sim.gravity, (v) => `${v.toFixed(2)}G`, (v) => { sim.gravity = v; })
    );
  } else if (slug === 'euler-arnold-4d') {
    const cam = el('button', { type: 'button', class: 'c-btn standalone', text: 'Reset camera' });
    cam.addEventListener('click', () => stage.resetCamera());
    box.append(
      makeSlider('Rotation speed', 0.2, 2.5, 0.1, sim.speed, (v) => `${v.toFixed(1)}×`, (v) => { sim.speed = v; }),
      cam
    );
  }
  readoutEl.textContent = sim.getReadout();
}

/* ---------- Archival Ink-on-Paper Curvature Plotter ---------- */
function initCurvatureDial() {
  const canvas = document.getElementById('curvature-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const explainer = document.getElementById('curv-explainer');
  const tag = document.getElementById('curv-tag');
  const btns = document.querySelectorAll('.curv-opt');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let target = 0, curr = 0, pulse = 0, visible = false, raf = 0, lastT = performance.now();

  function warp(u, v, k, w, h) {
    const cx = w * 0.5, cy = h * 0.53, sx = w * 0.39, sy = h * 0.38;
    const xScaled = k >= 0
      ? u * Math.cos(k * Math.min(1.22, Math.abs(v) * 1.15) * 0.94) * (1 - k * 0.06 * v * v)
      : u * (0.48 + 0.52 * Math.exp(-k * v * 0.85));
    const yBend = k * (u * u) * 0.20;
    return [cx + xScaled * sx, cy - (v + yBend) * sy];
  }

  function draw(w, h) {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#f8f5ef';
    ctx.fillRect(0, 0, w, h);

    // Technical ink grid
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(17, 17, 19, 0.16)';
    for (let gi = -5; gi <= 5; gi++) {
      const u = gi / 5;
      ctx.beginPath();
      for (let s = 0; s <= 32; s++) {
        const [x, y] = warp(u, -1 + (s / 32) * 2, curr, w, h);
        if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    for (let gj = -3; gj <= 3; gj++) {
      const v = gj / 3;
      ctx.beginPath();
      for (let s = 0; s <= 32; s++) {
        const [x, y] = warp(-1 + (s / 32) * 2, v, curr, w, h);
        if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Dashed centerline
    ctx.setLineDash([4, 5]);
    ctx.strokeStyle = 'rgba(17, 17, 19, 0.28)';
    ctx.beginPath();
    for (let s = 0; s <= 28; s++) {
      const [x, y] = warp(0, -1 + (s / 28) * 2, curr, w, h);
      if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Vermilion parallel launches
    const tTravel = pulse % 1;
    for (const u0 of [-0.36, 0.36]) {
      ctx.strokeStyle = '#d9381e';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let s = 0; s <= 40; s++) {
        const [x, y] = warp(u0, -0.96 + (s / 40) * 1.92, curr, w, h);
        if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();

      const [dx, dy] = warp(u0, -0.96 + tTravel * 1.92, curr, w, h);
      ctx.fillStyle = '#d9381e';
      ctx.beginPath();
      ctx.arc(dx, dy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f8f5ef';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Clean drafting stamp
    ctx.font = '500 11.5px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = '#111113';
    const label = curr < -0.5 ? `SIGMA = ${curr.toFixed(2)}  /  HYPERBOLIC`
      : curr > 0.5 ? `SIGMA = +${curr.toFixed(2)}  /  SPHERICAL`
      : `SIGMA = ${Math.abs(curr) < 0.01 ? '0.00' : (curr > 0 ? '+' : '') + curr.toFixed(2)}  /  EUCLIDEAN FLAT`;
    ctx.fillText(label, 18, 24);
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(260, Math.floor(r.width)), h = Math.max(180, Math.floor(r.height));
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(w, h);
  }

  function tick(now) {
    if (!visible) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;
    if (reduced) { curr = target; pulse = 0.55; }
    else { curr += (target - curr) * Math.min(1, dt * 6.5); pulse = (pulse + dt * 0.40) % 1; }
    const r = canvas.getBoundingClientRect();
    draw(Math.max(260, r.width), Math.max(180, r.height));
    raf = requestAnimationFrame(tick);
  }

  new ResizeObserver(resize).observe(canvas);
  resize();
  new IntersectionObserver((entries) => {
    const vis = Boolean(entries[0]?.isIntersecting);
    if (vis && !visible) { visible = true; lastT = performance.now(); raf = requestAnimationFrame(tick); }
    else if (!vis && visible) { visible = false; cancelAnimationFrame(raf); }
  }, { threshold: 0.05 }).observe(canvas);

  btns.forEach((btn) => btn.addEventListener('click', () => {
    const val = Number(btn.dataset.curvature);
    target = val;
    if (reduced) curr = val;
    btns.forEach((b) => {
      const a = b === btn;
      b.classList.toggle('active', a);
      b.setAttribute('aria-selected', String(a));
    });
    const info = CURVATURE_INFO[String(val)];
    if (info) { explainer.textContent = info.copy; tag.textContent = info.tag; }
    if (!visible || reduced) { const r = canvas.getBoundingClientRect(); draw(Math.max(260, r.width), Math.max(180, r.height)); }
  }));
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
    btn.textContent = open ? 'Close' : 'Menu';
  });
  drawer.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => {
    drawer.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    btn.textContent = 'Menu';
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
    img.alt = item.dataset.caption || 'Cycles plate';
    cap.textContent = `${item.dataset.caption || ''}  (${idx + 1}/${items.length})`;
    box.hidden = false;
  };
  const close = () => { box.hidden = true; };

  items.forEach((btn, i) => btn.addEventListener('click', () => show(i)));
  document.getElementById('lightbox-close').addEventListener('click', close);
  document.getElementById('lightbox-prev')?.addEventListener('click', () => show(idx - 1));
  document.getElementById('lightbox-next')?.addEventListener('click', () => show(idx + 1));
  box.addEventListener('click', (e) => { if (e.target === box) close(); });

  let tx = null;
  box.addEventListener('touchstart', (e) => { tx = e.touches[0]?.clientX ?? null; }, { passive: true });
  box.addEventListener('touchend', (e) => {
    if (tx == null) return;
    const dx = (e.changedTouches[0]?.clientX ?? tx) - tx;
    tx = null;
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
  const links = Array.from(document.querySelectorAll('.nav-desktop a[href^="#"]'));
  const secs = links.map((a) => document.querySelector(a.getAttribute('href'))).filter(Boolean);
  let ticking = false;

  const update = () => {
    ticking = false;
    if (!bar) return;
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    bar.style.transform = `scaleX(${Math.max(0, Math.min(1, window.scrollY / max)).toFixed(4)})`;
  };
  window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  update();

  if (secs.length) {
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const id = `#${en.target.id}`;
        links.forEach((a) => {
          const m = a.getAttribute('href') === id;
          a.classList.toggle('is-active', m);
          if (m) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
        });
      }
    }, { rootMargin: '-35% 0px -55% 0px', threshold: 0 });
    secs.forEach((s) => io.observe(s));
  }
}

function initReveal() {
  const nodes = Array.from(document.querySelectorAll('.reveal'));
  const check = () => {
    const cut = window.innerHeight + 140;
    for (const n of nodes) {
      if (n.classList.contains('is-visible')) continue;
      if (n.getBoundingClientRect().top < cut) n.classList.add('is-visible');
    }
  };
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (en.isIntersecting) { en.target.classList.add('is-visible'); io.unobserve(en.target); }
    }
  }, { threshold: 0.01, rootMargin: '0px 0px 140px 0px' });
  nodes.forEach((n) => io.observe(n));
  check();
  window.addEventListener('scroll', check, { passive: true });
}

async function initManifest() {
  try {
    const res = await fetch('./data/manifest.json', { cache: 'no-store' });
    if (!res.ok) return;
    const m = await res.json();
    const sEl = document.getElementById('stat-scenes');
    if (sEl && m.demos?.length) sEl.textContent = String(m.demos.length);
    const schEl = document.getElementById('stat-schlaefli');
    if (schEl && m.telemetry?.schlaefli_residual) schEl.textContent = m.telemetry.schlaefli_residual;
    const cEl = document.getElementById('stat-casimir');
    if (cEl && m.telemetry?.casimirs) {
      cEl.textContent = Math.abs(m.telemetry.casimirs.c1_after - m.telemetry.casimirs.c1_before).toFixed(2);
    }
  } catch (_) {}
}

function centerTab(btn) {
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
    } catch (_) { copyBtn.textContent = 'Failed'; }
  });

  // Update mobile SPH stat accurately
  if (window.innerWidth <= 720) {
    const wStat = document.getElementById('stat-water');
    if (wStat) wStat.textContent = '2,970';
  }

  // Hero 3D Stage — opens straight into Sebastian Lague's 4,704-particle SPH Ocean!
  const heroHost = document.getElementById('hero-stage');
  let heroStage = null;
  try {
    heroStage = createStage(heroHost, { heroMode: true, autoOrbit: true, interactive: true });
    heroHost.querySelector('.stage-fallback')?.remove();
    heroStage.setScene('water-particles');
  } catch (err) {
    console.warn('WebGL hero fallback active:', err);
  }

  const heroTabs = document.querySelectorAll('[data-hero-scene]');
  heroTabs.forEach((btn) => btn.addEventListener('click', () => {
    const slug = btn.dataset.heroScene;
    heroTabs.forEach((b) => {
      const a = b === btn;
      b.classList.toggle('active', a);
      b.setAttribute('aria-selected', String(a));
    });
    centerTab(btn);
    heroStage?.setScene(slug);
  }));

  // Cinema Lab Workbench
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
    readoutEl.textContent = 'WebGL unavailable — view plates below';
    console.warn('WebGL lab fallback active:', err);
  }

  async function selectLabScene(slug) {
    let activeBtn = null;
    document.querySelectorAll('[data-lab-scene]').forEach((b) => {
      const a = b.dataset.labScene === slug;
      b.classList.toggle('active', a);
      b.setAttribute('aria-selected', String(a));
      if (a) activeBtn = b;
    });
    centerTab(activeBtn);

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
      try { labStage.setScene(slug, await loadTesseract()); }
      catch (err) { readoutEl.textContent = `Load error: ${err.message}`; labHost.classList.remove('is-switching'); return; }
    } else {
      labStage.setScene(slug);
    }
    requestAnimationFrame(() => labHost.classList.remove('is-switching'));
    labStage.setPlaying(true);
    playBtn.textContent = 'Pause';
    renderLabControls(labStage, slug, readoutEl);
  }

  document.querySelectorAll('[data-lab-scene]').forEach((b) => b.addEventListener('click', () => selectLabScene(b.dataset.labScene)));
  document.querySelectorAll('[data-jump-scene]').forEach((b) => b.addEventListener('click', () => {
    selectLabScene(b.dataset.jumpScene);
    document.getElementById('lab').scrollIntoView({ behavior: 'smooth' });
  }));

  playBtn.addEventListener('click', () => {
    if (!labStage) return;
    const next = !labStage.isPlaying();
    labStage.setPlaying(next);
    playBtn.textContent = next ? 'Pause' : 'Play';
  });

  const setFs = (on) => {
    document.body.classList.toggle('lab-fullscreen', on);
    exitFsBtn.hidden = !on;
    setTimeout(() => labStage?.resize(), 40);
  };
  expandBtn.addEventListener('click', () => setFs(true));
  exitFsBtn.addEventListener('click', () => setFs(false));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('lab-fullscreen')) setFs(false); });

  selectLabScene('water-particles');
}

boot();
