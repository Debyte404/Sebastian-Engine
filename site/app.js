/* Sebastian Engine — Application Controller
 * Drives Hero 3D Stage, Interactive Lab Workbench, Fullscreen Mode, Lightbox, Mobile Drawer & Manifest Data.
 */

import { createStage } from './stage3d.js';

const SCENE_META = {
  'fabric-cut': {
    title: 'Cuttable fabric mesh',
    copy: 'A 15×11 mass-spring sheet pinned along a brass rail. Swipe cleanly across any structural or diagonal spring to sever it live, or switch to Grab to stretch individual red joints.',
    hint: 'Drag across springs and red joints to cut',
  },
  'wrecking-ball': {
    title: 'Wrecking ball vs brick wall',
    copy: 'A heavy chrome pendulum smashes a 33-brick staggered wall with automatic slow-motion right at impact and a long 9.5-second shatter cycle before resetting cleanly.',
    hint: 'Drag to orbit · Scroll to zoom',
  },
  'water-particles': {
    title: 'Water particle liquid',
    copy: '180 glossy sapphire spheres colliding dynamically inside a steel-rail tank around a machined brass deflector pillar, with automatic waves and manual bursts.',
    hint: 'Drag to orbit · Scroll to zoom',
  },
  'two-body-orbit': {
    title: 'Two-body binary orbit',
    copy: 'An unequal-mass solar star casting real light onto an orbiting ice exoplanet. Driven indefinitely by a 4th-order symplectic Yoshida integrator.',
    hint: 'Running indefinitely · Drag to orbit',
  },
  'three-body': {
    title: 'Three-body problem',
    copy: 'Switch live between the Chenciner–Montgomery figure-eight, chaotic triple, and Lagrange triangle—running indefinitely with bounded energy drift.',
    hint: 'Running indefinitely · Drag to orbit',
  },
  'euler-arnold-4d': {
    title: '4D Euler–Arnold tesseract',
    copy: 'Real exported 4D rigid-body rotation from the Rust engine core rotating across all six planes of so(4) with conserved Casimirs.',
    hint: 'Real Rust export · Drag to orbit',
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

function renderLabControls(stage, slug, readoutEl) {
  const box = document.getElementById('lab-controls');
  box.innerHTML = '';
  const sim = stage.getActive();
  if (!sim) return;

  if (slug === 'fabric-cut') {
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
      el('div', { class: 'ctrl-row' }, [addTool('cut', 'Cut'), addTool('grab', 'Grab'), addTool('orbit', 'Orbit')]),
      el('div', { class: 'ctrl-row' }, [slice, reset]),
      el('div', { class: 'ctrl-row' }, [pin, grav]),
      makeSlider('Wind strength', 0, 3.2, 0.1, sim.wind, (v) => v.toFixed(1), (v) => { sim.wind = v; })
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
      makeSlider('Pull angle', 0.45, 1.35, 0.05, sim.pullAngle, (v) => `${Math.round(v * 57.3)}°`, (v) => { sim.pullAngle = v; }),
      makeSlider('Ball mass', 16, 80, 2, sim.ballMass, (v) => `${v} kg`, (v) => { sim.ballMass = v; }),
      el('div', { class: 'ctrl-row' }, [cam])
    );
  } else if (slug === 'water-particles') {
    const wave = el('button', { type: 'button', class: 'ctrl-btn accent', text: 'Trigger wave' });
    wave.addEventListener('click', () => sim.triggerWave());
    const pour = el('button', { type: 'button', class: 'ctrl-btn', text: 'Pour burst' });
    pour.addEventListener('click', () => sim.pourBurst());
    const reset = el('button', { type: 'button', class: 'ctrl-btn', text: 'Reset tank' });
    reset.addEventListener('click', () => sim.reset());
    box.append(
      el('div', { class: 'ctrl-row' }, [wave, pour]),
      makeSlider('Viscosity', 0, 1, 0.05, sim.viscosity, (v) => v.toFixed(2), (v) => { sim.viscosity = v; }),
      el('div', { class: 'ctrl-row' }, [reset])
    );
  } else if (slug === 'two-body-orbit' || slug === 'three-body') {
    if (slug === 'three-body') {
      const sel = el('select', { class: 'ctrl-select', 'aria-label': 'Three-body preset' }, [
        el('option', { value: 'figure-eight', text: 'Figure-eight choreography' }),
        el('option', { value: 'chaotic-triple', text: 'Chaotic triple' }),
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
      el('div', { class: 'ctrl-row' }, [nudge, trails, reset]),
      makeSlider('Orbit speed', 0.25, 2.5, 0.05, sim.speed, (v) => `${v.toFixed(2)}×`, (v) => { sim.speed = v; }),
      makeSlider('Gravity', 0.5, 1.8, 0.05, sim.gravity, (v) => `${v.toFixed(2)}G`, (v) => { sim.gravity = v; })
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
  const close = () => { box.hidden = true; };

  document.querySelectorAll('[data-lightbox]').forEach((btn) => {
    btn.addEventListener('click', () => {
      img.src = btn.dataset.lightbox;
      img.alt = btn.dataset.caption || 'Blender Cycles render';
      cap.textContent = btn.dataset.caption || '';
      box.hidden = false;
    });
  });
  document.getElementById('lightbox-close').addEventListener('click', close);
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !box.hidden) close(); });
}

function initReveal() {
  document.querySelectorAll('.feature-row, .stat-item, .arch-row, .gallery-item, .detail-block').forEach((n) => n.classList.add('reveal'));
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (en.isIntersecting) {
        en.target.classList.add('is-visible');
        io.unobserve(en.target);
      }
    }
  }, { threshold: 0.01, rootMargin: '0px 0px 100px 0px' });
  document.querySelectorAll('.reveal').forEach((n) => io.observe(n));
}

async function initManifest() {
  try {
    const res = await fetch('./data/manifest.json', { cache: 'no-store' });
    if (!res.ok) return;
    const m = await res.json();
    if (m.demos?.length) document.getElementById('stat-scenes').textContent = String(m.demos.length);
    if (m.telemetry?.schlaefli_residual) document.getElementById('stat-schlaefli').textContent = m.telemetry.schlaefli_residual;
    if (m.telemetry?.casimirs) {
      const diff = Math.abs(m.telemetry.casimirs.c1_after - m.telemetry.casimirs.c1_before);
      document.getElementById('stat-casimir').textContent = diff.toFixed(2);
    }
  } catch (_) {}
}

function boot() {
  initMobileMenu();
  initLightbox();
  initReveal();
  initManifest();

  // Copy button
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
    document.querySelectorAll('[data-lab-scene]').forEach((b) => {
      const active = b.dataset.labScene === slug;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    const meta = SCENE_META[slug];
    if (meta) {
      titleEl.textContent = meta.title;
      copyEl.textContent = meta.copy;
      hintEl.textContent = meta.hint;
    }
    if (!labStage) return;
    if (slug === 'euler-arnold-4d') {
      readoutEl.textContent = 'Loading 4D export…';
      try {
        const data = await loadTesseract();
        labStage.setScene(slug, data);
      } catch (err) {
        readoutEl.textContent = `Load error: ${err.message}`;
        return;
      }
    } else {
      labStage.setScene(slug);
    }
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

  selectLabScene('fabric-cut');
}

boot();
