# Sebastian Engine

**Sebastian Engine** is a from-scratch **physics simulator & 4D curved-space / coordinate-free engine written in Rust** (`unsafe_code = "forbid"`), shipped with a **Windows `.exe` desktop launcher**, a **Blender 4.0+ Cycles add-on**, and a **zero-dependency headless math/physics core** runnable natively on Windows, Linux, and macOS.

## Classic Interactive Physics Demos

- **Wrecking ball vs brick wall** (`wrecking-ball`) — 36 kg steel pendulum shattering a 33-brick staggered masonry wall with rigid impulses, spin, and bounce.
- **Fabric simulation with cuts** (`fabric-cut`) — pinned woven cloth mesh sliced dynamically by a sweeping blade (or interactively dragged & torn live in the launcher and browser).
- **Water particle liquid** (`water-particles`) — 225 SPH fluid spheres collapsing around a machined brass deflector pillar inside a steel-framed tank.
- **Two-body binary orbit** (`two-body-orbit`) — unequal-mass mutual gravitation with symplectic energy conservation.
- **Three-body problem** (`three-body`) — perturbed 3D Chenciner–Montgomery figure-eight chaos.
- **Beyond 3D Core Showcases** — 4D Euler–Arnold tumbling tesseract (`euler-arnold-4d`) & coordinate-free Regge 4-simplex curvature star (`regge-curvature-star`).

## Download & Run (Windows — No Rust Required)

Download the pre-built release binaries from the **[latest GitHub Release](https://github.com/Debyte404/Sebastian-Engine/releases/latest)**:

1. **[`sebastian-launcher.exe`](https://github.com/Debyte404/Sebastian-Engine/releases/latest/download/sebastian-launcher.exe)** — portable dark-hardware desktop launcher hosting all 7 interactive simulations (Play/Pause/Reset/Speed, live fabric slicing, water viscosity, gravity dissipation `γ`, drag-to-orbit, scroll zoom, live telemetry).
2. **[`sebastian-app.exe`](https://github.com/Debyte404/Sebastian-Engine/releases/latest/download/sebastian-app.exe)** — headless telemetry CLI & JSON demo exporter (`--export-scene <slug> <out.json>`).
3. **[`sebastian-engine-blender-addon.zip`](https://github.com/Debyte404/Sebastian-Engine/releases/latest/download/sebastian-engine-blender-addon.zip)** — installable **Blender 4.0+ add-on**.

### Installing the Blender 4.0+ Add-on

1. Open Blender 4.0+ and go to **Edit → Preferences → Add-ons → Install…**.
2. Select `sebastian-engine-blender-addon.zip` and enable **Sebastian Engine**.
3. Press **`N`** in the 3D Viewport, open the **Sebastian** tab, point *Engine CLI* at `sebastian-app.exe` (or `sebastian-app` on Linux/macOS), choose any demo, and click **Simulate & Import**. You can also import any pre-exported `.json` file directly.

## Workspace Layout

```text
crates/
  sebastian-scalar/    # Generic Scalar trait, f64, Interval, Dual, HyperDual, FixedI64, Rational
  sebastian-ga4/       # 4D Cayley–Klein GA, Motor4, Inertia4, Euler–Arnold so(4) Casimir integrator
  sebastian-regge/     # Coordinate-free 4D Regge calculus, dynamic relaxation, SO(4) holonomy
  sebastian-dynamics/  # Herglotz contact splitting, 4D gravity, and classic scenes (wrecking ball, cloth, orbits, SPH water)
  sebastian-app/       # Headless telemetry runner, JSON scene exporter, optional `gui` 4D telescope
  sebastian-launcher/  # Native dark-hardware Rust desktop launcher hosting all 7 live demos
blender_addon/
  sebastian_engine/    # Installable Blender 4.0+ Cycles add-on
tutorial/              # Offline static HTML companion (Units 0, 1, and 2)
site/                  # Promotional hardware-styled website (auto-deployed to GitHub Pages)
```

## Build from Source (Windows / Linux / macOS)

Requires **Rust ≥ 1.95.0** (on Windows, install `rustup` with VS Build Tools *Desktop development with C++* for the MSVC linker).

```bash
# Run all unit tests across the 6-crate workspace
cargo test --workspace

# Launch the desktop physics launcher (DX12 / Vulkan / Metal)
cargo run --release -p sebastian-launcher

# Run the headless 4D + Regge + Holonomy + Euler–Arnold telemetry report
cargo run -p sebastian-app

# Export all 7 demo JSON files (or a single scene for Blender)
cargo run --release -p sebastian-app -- --export-demos site/data/demos
cargo run --release -p sebastian-app -- --export-scene wrecking-ball out.json

# Package the Blender add-on zip & refresh the promo site manifest
python3 scripts/package_addon.py
blender --background --python scripts/render_blender_v2.py -- --mode all --samples 48
python3 scripts/update_site.py
```

## Mathematical Core

Instead of repeating the assumptions shared by mainstream engines (flat Euclidean $\mathbb{R}^3$, split `Vec3`/quaternion/Euler state, silent `f32`/`f64` arithmetic, Euler/XPBD stepping, overlap-first meshes), the core fuses four zero-dependency layers:

1. **4D Plane-Based Cayley–Klein GA & $\mathfrak{so}(4)$ Inertia** (`sebastian-ga4`): one scalar $\sigma = e_0^2 \in \{-1, 0, +1\}$ flips between hyperbolic, Euclidean, and spherical 4D geometry; Casimir-preserving Euler–Arnold integrator conserves $C_1 = \|M\|^2$ and Pfaffian $C_2$.
2. **Coordinate-Free 4D Regge Calculus & Holonomy** (`sebastian-regge`): glued 4-simplices defined solely by squared edge lengths $s_e = \ell_e^2$, exact `Dual<f64>` Schläfli verification, dynamic edge relaxation, and `SO(4)` loop holonomy verifying $\mathrm{tr}(H) = 2 + 2\cos(\epsilon_t)$.
3. **Herglotz Contact Variational Dynamics** (`sebastian-dynamics`): symmetric Strang splitting on odd-dimensional $(q, p, s)$ phase space, plus rigid-body, cuttable cloth, N-body orbital, and SPH water scene solvers.
4. **Swappable Numeric Backends** (`sebastian-scalar`): generic `Scalar` trait over `f64`, `Interval`, `Dual`, `HyperDual`, `FixedI64`, and exact `Rational` determinants.

The promotional website lives at **https://debyte404.github.io/Sebastian-Engine/** and updates silently on every push to `main` via [`.github/workflows/pages.yml`](.github/workflows/pages.yml), while [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml) builds native MSVC Windows `.exe` binaries and publishes them to the `latest` release.
