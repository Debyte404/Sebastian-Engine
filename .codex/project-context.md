# Sebastian Engine Project Context

Last updated: 2026-12-28

## Project identity

Sebastian Engine is an experimental, from-scratch **4D curved-space & coordinate-free physics engine in Rust**. It intentionally rejects mainstream physics-engine assumptions (flat $\mathbb{R}^3$, Euler angles/integration, silent `f32`/`f64`, overlap-first meshes) in favor of:

1. **4D Plane-Based Cayley–Klein Geometric Algebra** (`sebastian-ga4`): unified $\mathbb{R}_{4,0,1}$ (Euclidean), $\mathbb{R}_{5,0,0}$ (Spherical/Elliptic), and $\mathbb{R}_{4,1,0}$ (Hyperbolic) via a single metric parameter $e_0^2 \in \{-1, 0, +1\}$.
2. **Coordinate-Free 4D Regge Calculus** (`sebastian-regge`): glued 4-simplices defined purely by squared edge lengths, Cayley–Menger determinants, hinge deficit angles, and the Regge action.
3. **Herglotz Contact Variational Integrator** (`sebastian-dynamics`): action-principle dynamics with geometry-native dissipation and toggleable 4D gravity modes (flat $1/r^3$, curved geodesic, Regge deficit).
4. **Swappable Numeric Backends** (`sebastian-scalar`): generic `Scalar` trait over `f64`, `Interval`, `Dual`, `HyperDual`, `FixedI64`, and exact `Rational` predicates.

## Architecture rule

All math, geometry, Regge calculus, and dynamics crates are strictly **headless** with zero GPU/window/UI dependencies. Rendering, input, camera, 4D→3D projection, and UI live exclusively in `crates/sebastian-app` (`wgpu` + `egui` + `winit`).

## Tutorial rule

The tutorial is not a copy-paste code dump. It should teach:

- the reason for each concept
- the file or module where it belongs
- the functions or types to create
- the parameters and data flow between those functions
- how to verify the result

The companion static HTML tutorial under `tutorial/` (Units 0–2) is synced with the Rust A + B architecture.

## Version naming

Use learning versions rather than software release versions:

- 0.1 Setup Ground (Rust toolchain + alien math thesis)
- 0.3 Workspace Skeleton (5-crate Cargo workspace)
- 0.5 Scalar Foundations (`f64`, `Interval`, `Dual`, `HyperDual`, `ExactRational`, `FixedI64`)
- 1.0 4D Cayley–Klein GA (`Motor`, double rotations, curvature dial $e_0^2$)
- 1.5 Coordinate-Free 4D Regge Spacetime (4-simplices, deficit angles, Schläfli identity)
- 2.0 Herglotz Contact Dynamics & 4D Gravity
- 2.5 Native Rust Telescope (`wgpu` + `egui` + `winit` projection & $w$-slicer)
