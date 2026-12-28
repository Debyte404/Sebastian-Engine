# Sebastian Engine Progress Checklist

Last updated: 2026-12-28

## Architecture & Docs

- [x] Research mainstream physics engines (Newton, MuJoCo, Houdini, Blender) and exotic mathematical foundations.
- [x] Define unified A + B Rust architecture (`.codex/architecture.md`).
- [x] Add `.gitignore` and `README.md`.
- [x] Update `.codex/project-context.md` and `.codex/docs-sync-workflow.md`.
- [x] Sync `tutorial/` pages from original C++/CMake/raylib Unit 0 to Rust + A/B architecture (Units 0, 1, and 2 + mobile CSS polish).

## Engine Progress (Rust Workspace)

- [x] Root `Cargo.toml` workspace (5 crates, `unsafe_code = "forbid"`).
- [x] `crates/sebastian-scalar`: `Scalar` trait, `f64`, `Interval`, `Dual`, `HyperDual`, `FixedI64`, `Rational` exact predicates.
- [x] `crates/sebastian-ga4`: 32-blade 4D Cayley–Klein GA, metric toggle $e_0^2 \in \{-1, 0, +1\}$, 4D `Motor4`, double/isoclinic rotations, `Inertia4`, and Casimir-preserving Euler–Arnold $\mathfrak{so}(4)$ integrator.
- [x] `crates/sebastian-regge`: 4-simplex Cayley–Menger volumes, dihedral angles, hinge deficit angles, Regge action, Schläfli identity test, `star_around_hinge`, validity-guarded dynamic edge relaxation (`relax_step`), and coordinate-free `SO(4)` parallel transport & loop holonomy (`holonomy.rs`).
- [x] `crates/sebastian-dynamics`: Herglotz contact variational integrator, `Dual`-AD forces, 4D $1/r^3$ gravity, curved geodesic & Regge deflection modes, Euler–Arnold inertia integration, live Regge relaxation, and `primary_holonomy`.
- [x] `crates/sebastian-app`: headless telemetry runner + optional `gui` telescope (`eframe 0.38` on `wgpu` + `egui` + `winit`) with 4D→3D projection, `w`-slicer, viewer-only Regge 4D embedding, deficit-angle hinge coloring, Euler–Arnold Casimir readouts, and Parallel-Transport Holonomy Compass.

## Verification Progress

- [x] Rust toolchain confirmed (`rustc 1.100.0`, `cargo 1.100.0`).
- [x] `cargo test --workspace` passes (all unit tests, 0 warnings).
- [x] `cargo clippy --workspace --all-targets` checked.
- [x] Schläfli identity verified via `Dual<f64>` automatic differentiation (`~8.3e-17` residual).
- [x] Degenerate 4-simplex detection verified via `Interval` and exact `Rational` Cayley–Menger sign predicate.
- [x] Dynamic Regge edge relaxation verified (monotonically decreasing action + `Interval::Valid` enclosure).
- [x] Loop holonomy trace theorem $\mathrm{tr}(H) = 2 + 2\cos(\epsilon_t)$ verified to `< 1e-11` on asymmetrically deformed 3-, 4-, and 5-stars.
- [x] 4D Euler–Arnold invariants (`L_world`, Casimir 1 `||M||²`, Pfaffian Casimir 2) verified to `< 1e-11` over 800 tumbling steps.
- [x] Native `gui` feature type-checked with zero warnings (`cargo check -p sebastian-app --features gui` on `eframe 0.38.1` / `wgpu 30.0.2`).
- [ ] Run native `gui` window interactively on a desktop / GPU-enabled machine.
