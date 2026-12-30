/* sebastian. — Minimal Application Controller */

import { createStage } from './stage3d.js';

const HINTS = {
  'water-particles': 'Drag water to splash',
  'wrecking-ball': 'Drag to orbit',
  'fabric-cut': 'Drag across springs to cut',
  'three-body': 'Catapult ~1.1–1.4s',
  'two-body-orbit': 'Drag to orbit',
  'euler-arnold-4d': 'Rust 4D export',
};

const CURV_TAG = { '-1': 'Diverges', '0': 'Equidistant', '1': 'Converges' };

function el(tag, attrs = {}, children = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const ch of children) if (ch != null) n.appendChild(typeof ch === 'string' ? document.createTextNode(ch) : ch);
  return n;
}

function seg(options, initial, onPick) {
  const btns = [];
  const wrap = el('div', { class: 'ctrl-seg' });
  for (const [val, txt] of options) {
    const b = el('button', { type: 'button', class: 'c-btn', 'aria-pressed': String(initial === val), text: txt });
    b.addEventListener('click', () => {
      btns.forEach(([v, node]) => node.setAttribute('aria-pressed', String(v === val)));
      onPick(val);
    });
    btns.push([val, b]);
    wrap.appendChild(b);
  }
  return wrap;
}

function slider(label, min, max, step, value, fmt, onChange) {
  const vEl = el('span', { text: fmt(value) });
  const inp = el('input', { type: 'range', class: 'ctrl-range', min, max, step, value, 'aria-label': label });
  inp.addEventListener('input', () => { const v = Number(inp.value); vEl.textContent = fmt(v); onChange(v); });
  return el('label', { class: 'ctrl-slider' }, [
    el('span', { class: 'ctrl-slider-head' }, [el('span', { text: label }), vEl]),
    inp,
  ]);
}

function renderControls(stage, slug, readoutEl) {
  const primary = document.getElementById('lab-primary');
  const drawer = document.getElementById('lab-drawer');
  const more = document.getElementById('lab-more');
  primary.innerHTML = '';
  drawer.innerHTML = '';
  more.open = false;

  const sim = stage.getActive();
  if (!sim) return;

  if (slug === 'water-particles') {
    const legend = el('div', { class: 'cfd-bar-wrap' }, [
      el('div', { class: 'cfd-bar' }),
      el('div', { class: 'cfd-ticks' }, [el('span', { text: '0 m/s' }), el('span', { text: '6.4+' })]),
    ]);
    legend.hidden = sim.colorMode !== 'velocity';
    const slam = el('button', { type: 'button', class: 'c-btn solo is-primary', text: 'Slam' });
    slam.addEventListener('click', () => sim.triggerWave());
    const rst = el('button', { type: 'button', class: 'c-btn solo', text: 'Reset' });
    rst.addEventListener('click', () => sim.reset());

    primary.append(
      slam,
      seg([['velocity', 'Velocity'], ['ocean', 'Ocean']], sim.colorMode, (m) => {
        sim.colorMode = m; sim._sync?.(); legend.hidden = m !== 'velocity'; readoutEl.textContent = sim.getReadout();
      })
    );
    drawer.append(
      seg([['waves', 'Waves'], ['dambreak', 'Dam'], ['pillars', 'Pillars']], sim.tankMode, (m) => sim.setTankMode(m)),
      seg([['splash', 'Splash'], ['orbit', 'Orbit']], sim.tool, (t) => {
        sim.tool = t; stage.syncControlMode();
        document.getElementById('lab-hint').textContent = t === 'splash' ? 'Drag water to splash' : 'Drag to orbit';
      }),
      legend,
      slider('Viscosity', 0, 0.55, 0.02, sim.viscosity, (v) => v.toFixed(2), (v) => { sim.viscosity = v; }),
      slider('Speed', 0.4, 1.8, 0.05, sim.waveSpeed, (v) => `${v.toFixed(2)}×`, (v) => { sim.waveSpeed = v; }),
      rst
    );
  } else if (slug === 'wrecking-ball') {
    const launch = el('button', { type: 'button', class: 'c-btn solo is-primary', text: 'Launch' });
    launch.addEventListener('click', () => sim.launch());
    const slow = el('button', { type: 'button', class: 'c-btn solo', 'aria-pressed': String(sim.slowMo), text: 'Slow' });
    slow.addEventListener('click', () => { sim.slowMo = !sim.slowMo; slow.setAttribute('aria-pressed', String(sim.slowMo)); });
    primary.append(launch, slow);
    drawer.append(
      slider('Angle', 0.5, 1.35, 0.05, sim.pullAngle, (v) => `${Math.round(v * 57.3)}°`, (v) => { sim.pullAngle = v; }),
      slider('Mass', 30, 140, 5, sim.ballMass, (v) => `${v} kg`, (v) => { sim.ballMass = v; }),
      el('button', { type: 'button', class: 'c-btn solo', text: 'Reset cam' })
    );
    drawer.lastChild.addEventListener('click', () => stage.resetCamera());
  } else if (slug === 'fabric-cut') {
    const slice = el('button', { type: 'button', class: 'c-btn solo is-primary', text: 'Slice' });
    slice.addEventListener('click', () => sim.autoSlice());
    const rst = el('button', { type: 'button', class: 'c-btn solo', text: 'Reset' });
    rst.addEventListener('click', () => sim.reset());
    primary.append(
      seg([['cut', 'Cut'], ['grab', 'Grab'], ['orbit', 'Orbit']], sim.tool, (id) => {
        sim.tool = id; stage.syncControlMode();
        document.getElementById('lab-hint').textContent = id === 'cut' ? 'Swipe to cut' : id === 'grab' ? 'Drag joint' : 'Drag to orbit';
      }),
      slice
    );
    drawer.append(
      seg([['top', 'Top'], ['corners', '3 pts']], sim.pinMode, (m) => sim.setPinMode(m)),
      slider('Wind', 0, 3.2, 0.1, sim.wind, (v) => v.toFixed(1), (v) => { sim.wind = v; }),
      rst
    );
  } else if (slug === 'three-body' || slug === 'two-body-orbit') {
    const nudge = el('button', { type: 'button', class: 'c-btn solo is-primary', text: 'Nudge' });
    nudge.addEventListener('click', () => sim.nudge());
    const rst = el('button', { type: 'button', class: 'c-btn solo', text: 'Reset' });
    rst.addEventListener('click', () => sim.reset(sim.preset));
    primary.append(nudge, rst);
    if (slug === 'three-body') {
      const sel = el('select', { class: 'ctrl-select', 'aria-label': 'Preset' }, [
        el('option', { value: 'slingshot', text: 'Slingshot 1.4s' }),
        el('option', { value: 'figure-eight', text: 'Figure-8' }),
        el('option', { value: 'lagrange', text: 'Lagrange' }),
      ]);
      sel.value = sim.preset;
      sel.addEventListener('change', () => sim.reset(sel.value));
      drawer.append(sel);
    }
    const tr = el('button', { type: 'button', class: 'c-btn solo', 'aria-pressed': String(sim.showTrails), text: 'Trails' });
    tr.addEventListener('click', () => { sim.showTrails = !sim.showTrails; tr.setAttribute('aria-pressed', String(sim.showTrails)); });
    drawer.append(
      tr,
      slider('Speed', 0.5, 3.5, 0.05, sim.speed, (v) => `${v.toFixed(2)}×`, (v) => { sim.speed = v; }),
      slider('Gravity', 0.5, 2.0, 0.05, sim.gravity, (v) => `${v.toFixed(2)}G`, (v) => { sim.gravity = v; })
    );
  } else if (slug === 'euler-arnold-4d') {
    const cam = el('button', { type: 'button', class: 'c-btn solo', text: 'Reset cam' });
    cam.addEventListener('click', () => stage.resetCamera());
    primary.append(cam);
    drawer.append(slider('Speed', 0.2, 2.5, 0.1, sim.speed, (v) => `${v.toFixed(1)}×`, (v) => { sim.speed = v; }));
  }

  readoutEl.textContent = sim.getReadout();
}

function initCurvatureDial() {
  const canvas = document.getElementById('curvature-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const tag = document.getElementById('curv-tag');
  const btns = document.querySelectorAll('.curv-opt');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let target = 0, curr = 0, pulse = 0, visible = false, raf = 0, lastT = performance.now();

  function warp(u, v, k, w, h) {
    const cx = w * 0.5, cy = h * 0.53, sx = w * 0.39, sy = h * 0.38;
    const xs = k >= 0
      ? u * Math.cos(k * Math.min(1.22, Math.abs(v) * 1.15) * 0.94) * (1 - k * 0.06 * v * v)
      : u * (0.48 + 0.52 * Math.exp(-k * v * 0.85));
    return [cx + xs * sx, cy - (v + k * u * u * 0.2) * sy];
  }

  function draw(w, h) {
    ctx.fillStyle = '#f8f5ef';
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(17,17,19,0.16)';
    for (let gi = -5; gi <= 5; gi++) {
      ctx.beginPath();
      for (let s = 0; s <= 28; s++) {
        const [x, y] = warp(gi / 5, -1 + (s / 28) * 2, curr, w, h);
        if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    for (let gj = -3; gj <= 3; gj++) {
      ctx.beginPath();
      for (let s = 0; s <= 28; s++) {
        const [x, y] = warp(-1 + (s / 28) * 2, gj / 3, curr, w, h);
        if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    const t = pulse % 1;
    for (const u0 of [-0.36, 0.36]) {
      ctx.strokeStyle = '#d9381e';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let s = 0; s <= 36; s++) {
        const [x, y] = warp(u0, -0.96 + (s / 36) * 1.92, curr, w, h);
        if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      const [dx, dy] = warp(u0, -0.96 + t * 1.92, curr, w, h);
      ctx.fillStyle = '#d9381e';
      ctx.beginPath(); ctx.arc(dx, dy, 4.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#111113';
    ctx.fillText(`σ = ${curr > 0.01 ? '+' : ''}${Math.abs(curr) < 0.01 ? '0.00' : curr.toFixed(2)}`, 14, 22);
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(240, Math.floor(r.width)), h = Math.max(160, Math.floor(r.height));
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(w, h);
  }

  function tick(now) {
    if (!visible) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;
    if (reduced) { curr = target; pulse = 0.55; }
    else { curr += (target - curr) * Math.min(1, dt * 6.5); pulse = (pulse + dt * 0.4) % 1; }
    const r = canvas.getBoundingClientRect();
    draw(Math.max(240, r.width), Math.max(160, r.height));
    raf = requestAnimationFrame(tick);
  }

  new ResizeObserver(resize).observe(canvas);
  resize();
  new IntersectionObserver((es) => {
    const vis = Boolean(es[0]?.isIntersecting);
    if (vis && !visible) { visible = true; lastT = performance.now(); raf = requestAnimationFrame(tick); }
    else if (!vis && visible) { visible = false; cancelAnimationFrame(raf); }
  }, { threshold: 0.05 }).observe(canvas);

  btns.forEach((b) => b.addEventListener('click', () => {
    const v = Number(b.dataset.curvature);
    target = v; if (reduced) curr = v;
    btns.forEach((x) => { const a = x === b; x.classList.toggle('active', a); x.setAttribute('aria-selected', String(a)); });
    tag.textContent = CURV_TAG[String(v)] || '';
    if (!visible || reduced) { const r = canvas.getBoundingClientRect(); draw(Math.max(240, r.width), Math.max(160, r.height)); }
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
  const set = (open) => { drawer.hidden = !open; btn.setAttribute('aria-expanded', String(open)); btn.textContent = open ? 'Close' : 'Menu'; };
  btn.addEventListener('click', () => set(drawer.hidden));
  drawer.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => set(false)));
}

function initLightbox() {
  const box = document.getElementById('lightbox');
  const img = document.getElementById('lightbox-img');
  const cap = document.getElementById('lightbox-caption');
  const items = Array.from(document.querySelectorAll('[data-lightbox]'));
  let idx = 0;
  const show = (i) => {
    idx = (i + items.length) % items.length;
    img.src = items[idx].dataset.lightbox;
    img.alt = items[idx].dataset.caption || '';
    cap.textContent = `${items[idx].dataset.caption || ''} · ${idx + 1}/${items.length}`;
    box.hidden = false;
  };
  const close = () => { box.hidden = true; };
  items.forEach((b, i) => b.addEventListener('click', () => show(i)));
  document.getElementById('lightbox-close').addEventListener('click', close);
  document.getElementById('lightbox-prev')?.addEventListener('click', () => show(idx - 1));
  document.getElementById('lightbox-next')?.addEventListener('click', () => show(idx + 1));
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  let tx = null;
  box.addEventListener('touchstart', (e) => { tx = e.touches[0]?.clientX ?? null; }, { passive: true });
  box.addEventListener('touchend', (e) => {
    if (tx == null) return;
    const dx = (e.changedTouches[0]?.clientX ?? tx) - tx; tx = null;
    if (Math.abs(dx) > 48) show(dx < 0 ? idx + 1 : idx - 1);
  }, { passive: true });
  window.addEventListener('keydown', (e) => {
    if (box.hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') show(idx + 1);
    else if (e.key === 'ArrowLeft') show(idx - 1);
  });
}

function initScrollAndReveal() {
  const bar = document.getElementById('scroll-progress');
  const links = Array.from(document.querySelectorAll('.nav-desktop a[href^="#"]'));
  const secs = links.map((a) => document.querySelector(a.getAttribute('href'))).filter(Boolean);
  const nodes = Array.from(document.querySelectorAll('.reveal'));
  let ticking = false;

  const check = () => {
    ticking = false;
    if (bar) {
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      bar.style.transform = `scaleX(${Math.max(0, Math.min(1, window.scrollY / max)).toFixed(4)})`;
    }
    const cut = window.innerHeight + 120;
    for (const n of nodes) if (!n.classList.contains('is-visible') && n.getBoundingClientRect().top < cut) n.classList.add('is-visible');
  };
  window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(check); } }, { passive: true });
  check();

  if (secs.length) {
    const io = new IntersectionObserver((es) => {
      for (const en of es) {
        if (!en.isIntersecting) continue;
        const id = `#${en.target.id}`;
        links.forEach((a) => a.classList.toggle('is-active', a.getAttribute('href') === id));
      }
    }, { rootMargin: '-35% 0px -55% 0px', threshold: 0 });
    secs.forEach((s) => io.observe(s));
  }
}

function boot() {
  initMobileMenu();
  initLightbox();
  initCurvatureDial();
  initScrollAndReveal();

  if (window.innerWidth <= 720) {
    const w = document.getElementById('stat-water');
    if (w) w.textContent = '2,080';
  }

  document.getElementById('copy-cmd')?.addEventListener('click', async (e) => {
    try {
      await navigator.clipboard.writeText(document.getElementById('source-code').textContent.trim());
      e.currentTarget.textContent = 'Copied';
      setTimeout(() => { e.currentTarget.textContent = 'Copy'; }, 1200);
    } catch (_) {}
  });

  const heroHost = document.getElementById('hero-stage');
  let heroStage = null;
  try {
    heroStage = createStage(heroHost, { heroMode: true, autoOrbit: true, interactive: true });
    heroHost.querySelector('.stage-fallback')?.remove();
    heroStage.setScene('water-particles');
  } catch (err) { console.warn('Hero WebGL fallback:', err); }

  const heroTabs = document.querySelectorAll('[data-hero-scene]');
  heroTabs.forEach((b) => b.addEventListener('click', () => {
    heroTabs.forEach((x) => { const a = x === b; x.classList.toggle('active', a); x.setAttribute('aria-selected', String(a)); });
    if (window.innerWidth <= 900) b.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    heroStage?.setScene(b.dataset.heroScene);
  }));

  const labHost = document.getElementById('lab-stage');
  const readoutEl = document.getElementById('lab-readout');
  const hintEl = document.getElementById('lab-hint');
  const playBtn = document.getElementById('lab-play-btn');
  const expandBtn = document.getElementById('lab-expand-btn');
  const exitFsBtn = document.getElementById('lab-exit-fs');

  let labStage = null;
  try {
    labStage = createStage(labHost, { heroMode: false, autoOrbit: false, interactive: true, onReadout: (t) => { readoutEl.textContent = t; } });
  } catch (_) { readoutEl.textContent = 'WebGL off'; }

  async function selectLab(slug) {
    document.querySelectorAll('[data-lab-scene]').forEach((b) => {
      const a = b.dataset.labScene === slug;
      b.classList.toggle('active', a); b.setAttribute('aria-selected', String(a));
      if (a && window.innerWidth <= 900) b.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    });
    const simMob = window.innerWidth <= 720;
    hintEl.textContent = (simMob && (slug === 'water-particles' || slug === 'fabric-cut'))
      ? 'Tune → Splash / Cut'
      : (HINTS[slug] || 'Drag to orbit');
    if (!labStage) return;
    labHost.classList.add('is-switching');
    if (slug === 'euler-arnold-4d') {
      readoutEl.textContent = 'Loading…';
      try { labStage.setScene(slug, await loadTesseract()); }
      catch (_) { readoutEl.textContent = 'Error'; labHost.classList.remove('is-switching'); return; }
    } else {
      labStage.setScene(slug);
    }
    requestAnimationFrame(() => labHost.classList.remove('is-switching'));
    labStage.setPlaying(true);
    playBtn.textContent = 'Pause';
    renderControls(labStage, slug, readoutEl);
  }

  document.querySelectorAll('[data-lab-scene]').forEach((b) => b.addEventListener('click', () => selectLab(b.dataset.labScene)));
  playBtn.addEventListener('click', () => {
    if (!labStage) return;
    const next = !labStage.isPlaying();
    labStage.setPlaying(next); playBtn.textContent = next ? 'Pause' : 'Play';
  });
  const setFs = (on) => { document.body.classList.toggle('lab-fullscreen', on); exitFsBtn.hidden = !on; setTimeout(() => labStage?.resize(), 40); };
  expandBtn.addEventListener('click', () => setFs(true));
  exitFsBtn.addEventListener('click', () => setFs(false));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('lab-fullscreen')) setFs(false); });

  selectLab('water-particles');
}

boot();
