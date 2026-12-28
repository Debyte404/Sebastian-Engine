# Sebastian Engine — Architecture Specification (A + B Unified)

Last updated: 2026-12-28

## Core Thesis

Mainstream physics engines (NVIDIA Newton/Warp, MuJoCo, Houdini Vellum/RBD, Blender Bullet/Mantaflow/XPBD) share the same assumptions:
- flat Euclidean $\mathbb{R}^3$ with split position + quaternion/Euler angles + matrices
- discrete `t += dt` Euler/RK/XPBD stepping with ad-hoc damping (`v *= 0.99`)
- silent IEEE `f32`/`f64` floats with no uncertainty tracking
- coordinate-based polygon/proxy meshes that overlap before resolving

Sebastian Engine goes the opposite way in **Rust**, fusing **4D Curved Cayley–Klein Geometric Algebra (A)** with **Coordinate-Free 4D Regge Simplex Spacetime (B)** over **swappable exotic numeric backends** and **Herglotz contact variational mechanics**.

## Crate Dependency Graph

```text
sebastian-scalar      (zero deps)
  ├── sebastian-ga4       (zero external deps)
  ├── sebastian-regge     (zero external deps)
  └── sebastian-dynamics  (depends on scalar, ga4, regge)
        └── sebastian-app (wgpu + egui + winit — never imported by core)
```

All core math and physics crates remain strictly **headless** (no GPU, window, or UI crates).

## Mathematical Pillars

### 1. `sebastian-scalar` — Swappable Number Systems
- `Scalar` trait unifying arithmetic + comparisons + elementary ops for generic physics code.
- `f64`: fast baseline execution.
- `Interval`: conservative `[lo, hi]` enclosures using outward-rounded bounds (`next_down` / `next_up` margin) so Cayley–Menger determinants and triangle inequalities rigorously detect degenerate or uncertain geometry.
- `Dual<T>` & `HyperDual<T>`: exact first- and second-order forward-mode automatic differentiation without heap-allocated autograd tapes — used directly to compute $\partial S_R / \partial s_e$ (Regge equations of motion) and $\partial L_d / \partial q_k$ (variational integrator residuals).
- `Rational` (`i128` exact reduced ratio) & `ExactPredicates`: sign-exact determinant / orientation predicates immune to floating-point rounding drift.
- `FixedI64`: deterministic Q32.32 fixed-point arithmetic for bit-exact cross-platform simulation experiments.

### 2. `sebastian-ga4` — 4D Plane-Based Cayley–Klein Geometric Algebra
- 5 basis vectors: $\{e_1, e_2, e_3, e_4, e_0\}$.
- Spatial basis: $e_1^2 = e_2^2 = e_3^2 = e_4^2 = +1$.
- Ideal/curvature basis: $e_0^2 = \sigma \in \{-1, 0, +1\}$:
  - $\sigma = 0$: 4D Euclidean PGA $\mathbb{R}_{4,0,1}$ ($SE(4)$)
  - $\sigma = +1$: 4D Elliptic / Spherical $\mathbb{R}_{5,0,0}$ ($SO(5)$)
  - $\sigma = -1$: 4D Hyperbolic $\mathbb{R}_{4,1,0}$ ($SO^+(4,1)$)
- 32-component multivector ($2^5 = 32$):
  - Grade 0 (1): scalar
  - Grade 1 (5): hyperplanes
  - Grade 2 (10): 2-planes (6 spatial rotation planes + 4 translation/boost planes)
  - Grade 3 (10): lines
  - Grade 4 (5): points
  - Grade 5 (1): pseudoscalar
- **Even subalgebra (16 components)**: `Motor4` representing 4D rigid motions (rotations in up to 2 orthogonal planes simultaneously — **double/isoclinic rotations** — plus translations) via sandwich product $M X \widetilde{M}$.
- **4D Rigid-Body Inertia (`Inertia4`) & Euler–Arnold $\mathfrak{so}(4)$**: Diagonal principal mass second moments $\lambda_i$ define plane inertia $I_{ij} = \lambda_i + \lambda_j$ relating 6-component angular velocity $\Omega$ and angular momentum $M = I\Omega$. `euler_arnold_step` evolves $\dot{M} = [M, \Omega]$ by pure $\mathrm{SO}(4)$ rotor conjugation, preserving world-frame angular momentum $L_{\text{world}} = R M \widetilde{R}$, Casimir 1 ($\|M\|^2$), and the 4D Pfaffian helicity Casimir 2 ($M_{12}M_{34} - M_{13}M_{24} + M_{14}M_{23}$) to machine precision.

### 3. `sebastian-regge` — Coordinate-Free 4D Simplicial Gravity
- Fundamental object: **4-simplex (pentachoron)** with 5 vertices, 10 edges, 10 triangular hinges, and 5 bounding tetrahedra.
- Fundamental state: **squared edge lengths** $s_{ij} = \ell_{ij}^2$ (zero coordinates!).
- **Cayley–Menger determinant** computes volumes of any $k$-simplex ($k = 1, 2, 3, 4$) purely as a polynomial of $s_{ij}$:
  $$V_k^2 = \frac{(-1)^{k+1}}{2^k (k!)^2} \det(\mathrm{CM}_k(s))$$
- **Dihedral angle** $\theta_{t, \sigma}$ at triangular hinge $t$ (opposite vertices $a, b$) inside 4-simplex $\sigma$ computed directly from the inverse Gram matrix of edge vectors rooted at a hinge vertex (or Cholesky factor $G = LL^T$ via $\theta = \operatorname{atan2}(L_{33}, L_{32})$ — coordinate-free!).
- **Deficit angle** at interior hinge $t$:
  $$\epsilon_t = 2\pi - \sum_{\sigma \supset t} \theta_{t, \sigma}$$
- **Regge Action & Dynamic Edge Relaxation**:
  $$S_{\text{reg}} = \sum_t A_t \epsilon_t - \Lambda \sum_\sigma V_{4,\sigma} + \tfrac{k}{2} \sum_e (s_e - s_{0,e})^2$$
  Backtracking `Dual<f64>` gradient flow updates interior squared edge lengths while keeping every 4-simplex strictly valid (and verifiable via `Interval`).
- **Coordinate-Free `SO(4)` Loop Holonomy (`holonomy.rs`)**: Gluing Cholesky-derived transition matrices around an interior hinge yields $H \in SO(4)$ leaving hinge tangents fixed and rotating orthogonal vectors by the exact deficit angle: $\mathrm{tr}(H) = 2 + 2\cos(\epsilon_t)$.
- **Key Exact Invariants Verified by Tests**:
  1. Regular Euclidean 4-simplex has $V_4 = \frac{\sqrt{5}}{96} \ell^4$ and dihedral angle $\arccos(1/4)$.
  2. **Schläfli identity** on any 4-simplex (tested via `Dual<f64>`!): $\sum_t A_t \, d\theta_t = 0$.
  3. **Negative hyperbolic curvature**: a 5-simplex star around a triangle yields $\epsilon \approx -0.307\text{ rad}$.
  4. **Holonomy = Deficit**: $\arccos((\mathrm{tr}(H) - 2)/2) = |\epsilon_t|$ to `< 1e-11` on asymmetrically deformed 3-, 4-, and 5-stars.
  5. **Interval rigor**: violating the 4D triangle / simplex inequality flags `SimplexStatus::Degenerate` or `Uncertain`.

### 4. `sebastian-dynamics` — Herglotz Contact Variational Integrator
- Discrete **Herglotz variational principle** on odd-dimensional contact state $(q_k, p_k, s_k)$ where the action $s$ participates directly in the discrete Lagrangian $L_d(q_k, q_{k+1}, s_k, s_{k+1})$.
- Produces **exact energy decay / dissipation geometry** with zero ad-hoc velocity clamping hacks.
- Gravity modes:
  1. `InverseCube4D`: flat 4D gravity $V(r) = -\frac{G m_1 m_2}{2 r^2}$ ($F \propto 1/r^3$, demonstrating Ehrenfest orbital instability!).
  2. `CurvedSpace`: constant-curvature 4D potential/geodesic coupling controlled by $\sigma = e_0^2$.
  3. `ReggeDeficit`: particle/body deflection coupled to simplicial hinge deficit angles $\epsilon_t$.

### 5. `sebastian-app` — Native Desktop Telescope (`wgpu` + `egui` + `winit`)
- Renders 4D rigid bodies (tesseract, 4-simplex/pentachoron, 16-cell) and Regge simplicial curvature networks projected to 3D via perspective/stereographic projection + interactive **$w$-hyperplane cross-section slicer**.
- Live `egui` controls: curvature $\sigma$, Herglotz dissipation $\gamma$, gravity mode, $w$-slice depth, double-rotation plane angular rates, and `f64` vs. `Interval` uncertainty telemetry.

## Paper References
- **4D Plane-Based / Rigid GA**: [Geometric Algebra in Real-Time Rigid Body Physics Engines](https://d-nb.info/1345152698/34), [Plane-Based GA for Rigid Body Motion](https://kright.me/2024/06/02/plane-based-geometricheskaia-algebra-dlia-opisaniia-dvizheniia-tel-en/)
- **Regge Calculus**: [Introduction to Regge Calculus for Gravitation](https://arxiv.org/html/1904.01966v1), [Area-Angle Variables for GR](https://arxiv.org/html/0802.0864v3), [Regge Calculus and Discrete Gravity](https://arxiv.org/html/1812.06193v2)
- **Contact Variational Integrators**: [Contact Variational Integrators](https://arxiv.org/pdf/1902.00436), [Contact-Geometric Dynamics](https://arxiv.org/html/2512.04526v3)
- **Lie Group Variational Integrators**: [Lie Group Variational Collision Integrators](https://arxiv.org/html/2310.15356v2)
