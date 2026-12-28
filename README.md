# Sebastian Engine

**Sebastian Engine** is an experimental, from-scratch **4D curved-space & coordinate-free physics engine written in Rust** (`unsafe_code = "forbid"`), runnable natively on **Windows, Linux, and macOS**.

Instead of repeating the assumptions shared by mainstream engines (NVIDIA Newton, MuJoCo, Houdini, Blender) — flat Euclidean $\mathbb{R}^3$, split `Vec3`/quaternion/Euler state, silent `f32`/`f64` arithmetic, Euler/XPBD `dt` stepping, and overlap-first meshes — Sebastian Engine fuses two unconventional mathematical foundations into a zero-dependency headless core:

1. **4D Plane-Based Cayley–Klein Geometric Algebra & $\mathfrak{so}(4)$ Inertia** (`sebastian-ga4`): 32-component Clifford algebra over $\{e_1, e_2, e_3, e_4, e_0\}$ where one scalar $\sigma = e_0^2 \in \{-1, 0, +1\}$ flips the entire 4D universe between **Hyperbolic** ($\mathbb{R}_{4,1,0}$), **Euclidean** ($\mathbb{R}_{4,0,1}$), and **Elliptic / Spherical** ($\mathbb{R}_{5,0,0}$). Includes 10-DOF `Motor4` double/isoclinic rotations, principal 4D inertia tensor `Inertia4` ($I_{ij} = \lambda_i + \lambda_j$), and a **Casimir-preserving Euler–Arnold Lie–Poisson integrator** conserving world-frame angular momentum, $C_1 = \|M\|^2$, and the 4D Pfaffian helicity $C_2$.
2. **Coordinate-Free 4D Regge Calculus & Loop Holonomy** (`sebastian-regge`): Glued **4-simplices (pentachora)** whose only state variables are **squared edge lengths** $s_e = \ell_e^2$. Features Cayley–Menger volumes, inverse-Gram dihedral angles, hinge deficit angles ($\epsilon > 0$ spherical & $\epsilon < 0$ hyperbolic), exact `Dual<f64>` Schläfli verification, validity-guarded **dynamic edge relaxation**, and coordinate-free **`SO(4)` parallel transport** verifying $\mathrm{tr}(H) = 2 + 2\cos(\epsilon_t)$.
3. **Herglotz Contact Variational Dynamics** (`sebastian-dynamics`): Odd-dimensional contact phase space $(q, p, s)$ with symmetric Strang splitting of exact contact sub-flows (zero ad-hoc `v *= 0.99` drag hacks), automatic `Dual`-AD forces, flat 4D $1/r^3$ gravity (Ehrenfest instability), curved $\sigma$-space gravity, and Regge deficit-angle coupling.
4. **Swappable Numeric Backends** (`sebastian-scalar`): Generic `Scalar` trait powering `f64`, **`Interval`** (conservative enclosures), **`Dual<T>` / `HyperDual<T>`** (exact first-/second-order forward-mode AD), deterministic Q32.32 **`FixedI64`**, and exact reduced **`Rational`** determinant sign predicates.
5. **Native Rust Telescope** (`sebastian-app`): Default headless telemetry CLI, plus optional `--features gui` native desktop viewer (`eframe 0.38` on `wgpu` + `egui` + `winit`) featuring 4D→3D perspective/stereographic projection, $w$-hyperplane slicing, viewer-only Regge 4D spring embedding, diverging deficit-angle hinge colors, live Dual-AD edge relaxation, Euler–Arnold Casimir telemetry, and a **Parallel-Transport Holonomy Compass**.

## Workspace Layout

```text
crates/
  sebastian-scalar/    # Generic Scalar trait, f64, Interval, Dual, HyperDual, FixedI64, Rational
  sebastian-ga4/       # 4D Cayley–Klein GA, Motor4, Inertia4, Euler–Arnold so(4) Casimir integrator
  sebastian-regge/     # Coordinate-free 4D Regge calculus, dynamic relaxation, SO(4) holonomy
  sebastian-dynamics/  # Herglotz contact variational integrator, 4D gravity modes, Universe4D
  sebastian-app/       # Headless telemetry runner + optional `gui` telescope (wgpu + egui + winit)
.codex/                # Architecture spec, project context, progress checklist, docs sync rules
tutorial/              # Offline static HTML companion (Units 0, 1, and 2)
```

## Quick Start (Windows / Linux / macOS)

Requires **Rust ≥ 1.95.0** (on Windows, install `rustup` with VS Build Tools *Desktop development with C++* for the MSVC linker).

```bash
# Run all unit tests across the 5-crate workspace
cargo test --workspace

# Run the headless 4D + Regge + Holonomy + Euler–Arnold telemetry report
cargo run -p sebastian-app

# Launch the native wgpu + egui + winit 4D telescope window (DX12 / Vulkan / Metal)
cargo run -p sebastian-app --features gui

# Export real demos, render them in Blender Cycles, and refresh site/data/manifest.json
cargo run -p sebastian-app -- --export-demos site/data/demos
blender --background --python scripts/render_blender.py -- --mode all --samples 48
python3 scripts/update_site.py
```

The promotional website lives in [`site/`](site/) and auto-updates on every push to `main` via [`.github/workflows/pages.yml`](.github/workflows/pages.yml). Open [`tutorial/index.html`](tutorial/index.html) in any browser for the offline learning path, or see [`.codex/architecture.md`](.codex/architecture.md) for the mathematical specification and paper references.
