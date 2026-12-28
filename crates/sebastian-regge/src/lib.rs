//! Coordinate-free 4D Regge Calculus on glued 4-simplices (pentachora).
//!
//! No `(x, y, z, w)` coordinates exist inside this module. The entire geometry and
//! discrete Einstein–Hilbert curvature live strictly in the **squared edge lengths**
//! `s[i][j] = l_ij²`:
//! - Areas & 3-/4-volumes come from Cayley–Menger determinants.
//! - Interior dihedral angles at each triangular hinge come from the inverse Gram matrix.
//! - Curvature is the deficit angle `ε_t = 2π - Σ θ_{t,σ}` around interior hinges `t`.
//! - Running over [`sebastian_scalar::Dual`] gives exact Regge action gradients
//!   `∂S_R / ∂s_e`; running over [`sebastian_scalar::Interval`] catches degenerate or
//!   uncertain simplices rigorously.

pub mod holonomy;

use core::f64::consts::TAU;
pub use holonomy::{HolonomyResult, mat4_mul, mat4_transpose, mat4_vec};
use sebastian_scalar::{Dual, Interval, Rational, Scalar, Sign, det_exact_rational};

/// Canonical ordering of the 10 edges of a 4-simplex (`i < j`).
pub const EDGES_4: [(usize, usize); 10] = [
    (0, 1),
    (0, 2),
    (0, 3),
    (0, 4),
    (1, 2),
    (1, 3),
    (1, 4),
    (2, 3),
    (2, 4),
    (3, 4),
];

/// Canonical ordering of the 10 triangular hinges of a 4-simplex (`a < b < c`).
/// Each hinge is opposite a unique pair of vertices `(opp_a, opp_b)`.
pub const HINGES_4: [([usize; 3], (usize, usize)); 10] = [
    ([2, 3, 4], (0, 1)),
    ([1, 3, 4], (0, 2)),
    ([1, 2, 4], (0, 3)),
    ([1, 2, 3], (0, 4)),
    ([0, 3, 4], (1, 2)),
    ([0, 2, 4], (1, 3)),
    ([0, 2, 3], (1, 4)),
    ([0, 1, 4], (2, 3)),
    ([0, 1, 3], (2, 4)),
    ([0, 1, 2], (3, 4)),
];

/// Rigorous geometric validity status of a 4-simplex.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum SimplexStatus {
    /// Strictly positive 4-volume squared (`V₄² > 0`).
    Valid,
    /// Certainly degenerate or violates 4D simplex inequalities (`V₄² <= 0`).
    Degenerate,
    /// Enclosure straddles zero (possible only with [`sebastian_scalar::Interval`]).
    Uncertain,
}

/// Generic determinant of an `N×N` matrix via Gaussian elimination with partial pivoting.
pub fn det_generic<T: Scalar, const N: usize>(mut m: [[T; N]; N]) -> T {
    let mut det = T::one();
    for i in 0..N {
        let mut pivot_row = i;
        let mut max_abs = m[i][i].abs().approx_f64();
        for (r, row) in m.iter().enumerate().skip(i + 1) {
            let v = row[i].abs().approx_f64();
            if v > max_abs {
                max_abs = v;
                pivot_row = r;
            }
        }
        if max_abs == 0.0 || m[pivot_row][i].may_be_zero() && max_abs < 1e-30 {
            return T::zero();
        }
        if pivot_row != i {
            m.swap(i, pivot_row);
            det = -det;
        }
        let pivot = m[i][i];
        det *= pivot;
        for r in (i + 1)..N {
            let factor = m[r][i] / pivot;
            for c in (i + 1)..N {
                let sub = factor * m[i][c];
                m[r][c] -= sub;
            }
        }
    }
    det
}

/// Inverts a symmetric `4×4` matrix via Gauss–Jordan elimination with partial pivoting.
pub fn invert_4x4<T: Scalar>(mut a: [[T; 4]; 4]) -> Option<[[T; 4]; 4]> {
    let mut inv = [[T::zero(); 4]; 4];
    for (i, row) in inv.iter_mut().enumerate() {
        row[i] = T::one();
    }
    for i in 0..4 {
        let mut pivot_row = i;
        let mut max_abs = a[i][i].abs().approx_f64();
        for (r, row) in a.iter().enumerate().skip(i + 1) {
            let v = row[i].abs().approx_f64();
            if v > max_abs {
                max_abs = v;
                pivot_row = r;
            }
        }
        if a[pivot_row][i].may_be_zero() || max_abs == 0.0 {
            return None;
        }
        if pivot_row != i {
            a.swap(i, pivot_row);
            inv.swap(i, pivot_row);
        }
        let pivot = a[i][i];
        for c in 0..4 {
            a[i][c] /= pivot;
            inv[i][c] /= pivot;
        }
        for r in 0..4 {
            if r == i {
                continue;
            }
            let factor = a[r][i];
            for c in 0..4 {
                let s1 = factor * a[i][c];
                let s2 = factor * inv[i][c];
                a[r][c] -= s1;
                inv[r][c] -= s2;
            }
        }
    }
    Some(inv)
}

/// A coordinate-free 4-simplex (pentachoron) stored purely as a symmetric `5×5` matrix
/// of **squared edge lengths** `s[i][j] = l_ij²`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Simplex4<T: Scalar> {
    pub s: [[T; 5]; 5],
}

impl<T: Scalar> Simplex4<T> {
    /// Builds a 4-simplex from the 10 squared edge lengths in [`EDGES_4`] order.
    pub fn from_squared_edges(edges: [T; 10]) -> Self {
        let mut s = [[T::zero(); 5]; 5];
        for (k, &(i, j)) in EDGES_4.iter().enumerate() {
            s[i][j] = edges[k];
            s[j][i] = edges[k];
        }
        Self { s }
    }

    /// Returns the 10 squared edge lengths in [`EDGES_4`] order.
    pub fn to_squared_edges(&self) -> [T; 10] {
        let mut out = [T::zero(); 10];
        for (k, &(i, j)) in EDGES_4.iter().enumerate() {
            out[k] = self.s[i][j];
        }
        out
    }

    /// Constructs a regular Euclidean 4-simplex with edge length `edge_len`.
    pub fn regular(edge_len: T) -> Self {
        let sq = edge_len * edge_len;
        Self::from_squared_edges([sq; 10])
    }

    /// Helper for constructing flat test geometries from 4D points (discarding coordinates
    /// immediately so the solver itself stays purely coordinate-free!).
    pub fn from_embedded_points(pts: [[T; 4]; 5]) -> Self {
        let mut s = [[T::zero(); 5]; 5];
        for i in 0..5 {
            for j in (i + 1)..5 {
                let mut d2 = T::zero();
                for k in 0..4 {
                    let diff = pts[i][k] - pts[j][k];
                    d2 += diff * diff;
                }
                s[i][j] = d2;
                s[j][i] = d2;
            }
        }
        Self { s }
    }

    /// Computes squared area of triangle `(a, b, c)` via Heron's formula.
    pub fn triangle_area_sq(&self, a: usize, b: usize, c: usize) -> T {
        let s0 = self.s[a][b];
        let s1 = self.s[b][c];
        let s2 = self.s[c][a];
        let sum = s0 + s1 + s2;
        (sum * sum - T::two() * (s0 * s0 + s1 * s1 + s2 * s2)) / T::from_i64(16)
    }

    /// Area of triangle `(a, b, c)`.
    pub fn triangle_area(&self, a: usize, b: usize, c: usize) -> T {
        self.triangle_area_sq(a, b, c).sqrt()
    }

    /// Squared 4-volume `V₄² = -det(CM₄) / 9216` via the `6×6` Cayley–Menger determinant.
    pub fn volume4_sq(&self) -> T {
        let mut cm = [[T::zero(); 6]; 6];
        for i in 1..6 {
            cm[0][i] = T::one();
            cm[i][0] = T::one();
        }
        for i in 0..5 {
            for j in 0..5 {
                cm[i + 1][j + 1] = self.s[i][j];
            }
        }
        -det_generic(cm) / T::from_i64(9216)
    }

    /// 4-volume `V₄` of this pentachoron.
    pub fn volume4(&self) -> T {
        self.volume4_sq().sqrt()
    }

    /// Checks whether this 4-simplex is strictly valid, degenerate, or uncertain.
    pub fn status(&self) -> SimplexStatus {
        let v2 = self.volume4_sq();
        if v2.is_certainly_positive() {
            SimplexStatus::Valid
        } else if v2.is_certainly_negative() {
            SimplexStatus::Degenerate
        } else if v2.may_be_zero() {
            SimplexStatus::Uncertain
        } else {
            SimplexStatus::Degenerate
        }
    }

    /// Interior dihedral angle `θ` (in radians) at the triangular hinge opposite vertices
    /// `(opp_a, opp_b)` via the inverse Gram matrix rooted at one hinge vertex.
    pub fn dihedral_angle(&self, opp_a: usize, opp_b: usize) -> Option<T> {
        let mut hinge_verts = [0usize; 3];
        let mut idx = 0;
        for v in 0..5 {
            if v != opp_a && v != opp_b {
                hinge_verts[idx] = v;
                idx += 1;
            }
        }
        let origin = hinge_verts[0];
        let others = [hinge_verts[1], hinge_verts[2], opp_a, opp_b];

        let half = T::one() / T::two();
        let mut gram = [[T::zero(); 4]; 4];
        for i in 0..4 {
            let vi = others[i];
            for j in 0..4 {
                let vj = others[j];
                gram[i][j] = (self.s[origin][vi] + self.s[origin][vj] - self.s[vi][vj]) * half;
            }
        }
        let inv = invert_4x4(gram)?;
        // opp_a is local index 2, opp_b is local index 3.
        let cos_theta = -inv[2][3] / (inv[2][2] * inv[3][3]).sqrt();
        Some(cos_theta.clamp_unit().acos())
    }

    /// Returns `(hinge_area, dihedral_angle)` for all 10 triangular hinges.
    pub fn hinge_data(&self) -> Option<[(T, T); 10]> {
        let mut out = [(T::zero(), T::zero()); 10];
        for (k, &(verts, (oa, ob))) in HINGES_4.iter().enumerate() {
            let area = self.triangle_area(verts[0], verts[1], verts[2]);
            let angle = self.dihedral_angle(oa, ob)?;
            out[k] = (area, angle);
        }
        Some(out)
    }
}

/// Exact rational sign check for the 4-simplex Cayley–Menger determinant.
/// `Sign::Pos` means strictly valid Euclidean 4-volume (`V₄² > 0`).
pub fn exact_simplex4_validity(sq_edges: [[Rational; 5]; 5]) -> Sign {
    let mut cm = [[Rational::ZERO; 6]; 6];
    for i in 1..6 {
        cm[0][i] = Rational::ONE;
        cm[i][0] = Rational::ONE;
    }
    for i in 0..5 {
        for j in 0..5 {
            cm[i + 1][j + 1] = sq_edges[i][j];
        }
    }
    let v4_sq = -det_exact_rational(cm);
    v4_sq.sign()
}

/// A minimal coordinate-free Regge simplicial complex (a set of glued 4-simplices
/// sharing global vertex/edge/hinge indices).
#[derive(Clone, Debug)]
pub struct ReggeComplex {
    pub num_vertices: usize,
    /// Undirected global edges `(u, v)` with `u < v`.
    pub edges: Vec<(usize, usize)>,
    /// Current squared edge lengths `s_e = l_e²`.
    pub edge_len_sq: Vec<f64>,
    /// Global triangular hinges `(a, b, c)` with `a < b < c`.
    pub hinges: Vec<[usize; 3]>,
    /// `is_interior[h] == true` when the hinge is fully surrounded by 4-simplices.
    pub is_interior_hinge: Vec<bool>,
    /// 4-simplices as 5 sorted global vertex indices.
    pub simplices: Vec<[usize; 5]>,
}

impl ReggeComplex {
    /// Builds a coordinate-free complex from a list of 4-simplices (vertex indices) and
    /// an initial edge-length assignment closure.
    pub fn from_simplices<F>(
        num_vertices: usize,
        mut simplices: Vec<[usize; 5]>,
        interior_hinges: &[[usize; 3]],
        mut edge_sq_fn: F,
    ) -> Self
    where
        F: FnMut(usize, usize) -> f64,
    {
        for s in &mut simplices {
            s.sort_unstable();
        }
        let mut edges = Vec::new();
        let mut hinges = Vec::new();

        for simp in &simplices {
            for &(i, j) in &EDGES_4 {
                let e = (simp[i], simp[j]);
                if !edges.contains(&e) {
                    edges.push(e);
                }
            }
            for &(hv, _) in &HINGES_4 {
                let h = [simp[hv[0]], simp[hv[1]], simp[hv[2]]];
                if !hinges.contains(&h) {
                    hinges.push(h);
                }
            }
        }
        let edge_len_sq = edges.iter().map(|&(u, v)| edge_sq_fn(u, v)).collect();
        let is_interior_hinge = hinges
            .iter()
            .map(|h| {
                interior_hinges.iter().any(|ih| {
                    let mut s = *ih;
                    s.sort_unstable();
                    s == *h
                })
            })
            .collect();

        Self {
            num_vertices,
            edges,
            edge_len_sq,
            hinges,
            is_interior_hinge,
            simplices,
        }
    }

    fn find_edge(&self, u: usize, v: usize) -> usize {
        let key = if u < v { (u, v) } else { (v, u) };
        self.edges
            .iter()
            .position(|&e| e == key)
            .expect("edge must exist in complex")
    }

    fn find_hinge(&self, h: [usize; 3]) -> usize {
        let mut key = h;
        key.sort_unstable();
        self.hinges
            .iter()
            .position(|&x| x == key)
            .expect("hinge must exist in complex")
    }

    /// Evaluates the Regge action `S_R = Σ_{interior t} A_t ε_t - Λ Σ_σ V_{4,σ}` generically
    /// over any [`Scalar`] backend (`f64` for value, `Dual<f64>` for exact gradients!).
    pub fn action_generic<T: Scalar>(&self, edge_sq: &[T], lambda: T) -> Option<T> {
        let mut angle_sum = vec![T::zero(); self.hinges.len()];
        let mut hinge_area = vec![T::zero(); self.hinges.len()];
        let mut total_vol = T::zero();

        for simp in &self.simplices {
            let mut local_edges = [T::zero(); 10];
            for (k, &(i, j)) in EDGES_4.iter().enumerate() {
                local_edges[k] = edge_sq[self.find_edge(simp[i], simp[j])];
            }
            let s4 = Simplex4::from_squared_edges(local_edges);
            total_vol += s4.volume4();
            let hdata = s4.hinge_data()?;
            for (k, &(hv, _)) in HINGES_4.iter().enumerate() {
                let h_idx = self.find_hinge([simp[hv[0]], simp[hv[1]], simp[hv[2]]]);
                hinge_area[h_idx] = hdata[k].0;
                angle_sum[h_idx] += hdata[k].1;
            }
        }

        let two_pi = T::from_f64(TAU);
        let mut action = -lambda * total_vol;
        for (h_idx, &is_int) in self.is_interior_hinge.iter().enumerate() {
            if is_int {
                let deficit = two_pi - angle_sum[h_idx];
                action += hinge_area[h_idx] * deficit;
            }
        }
        Some(action)
    }

    /// Computes deficit angle `ε_t = 2π - Σ θ` for every interior hinge.
    pub fn deficit_angles(&self) -> Option<Vec<f64>> {
        let mut angle_sum = vec![0.0_f64; self.hinges.len()];
        for simp in &self.simplices {
            let mut local_edges = [0.0_f64; 10];
            for (k, &(i, j)) in EDGES_4.iter().enumerate() {
                local_edges[k] = self.edge_len_sq[self.find_edge(simp[i], simp[j])];
            }
            let s4 = Simplex4::from_squared_edges(local_edges);
            let hdata = s4.hinge_data()?;
            for (k, &(hv, _)) in HINGES_4.iter().enumerate() {
                let h_idx = self.find_hinge([simp[hv[0]], simp[hv[1]], simp[hv[2]]]);
                angle_sum[h_idx] += hdata[k].1;
            }
        }
        Some(
            angle_sum
                .into_iter()
                .enumerate()
                .map(|(i, sum)| if self.is_interior_hinge[i] { TAU - sum } else { 0.0 })
                .collect(),
        )
    }

    /// Computes the exact Regge equation-of-motion gradient `∂S_R / ∂s_e` for every edge
    /// using forward-mode automatic differentiation (`Dual<f64>`).
    pub fn action_gradient(&self, lambda: f64) -> Option<Vec<f64>> {
        let mut grad = Vec::with_capacity(self.edges.len());
        let lam_d = Dual::constant(lambda);
        for e in 0..self.edges.len() {
            let seeded: Vec<Dual<f64>> = self
                .edge_len_sq
                .iter()
                .enumerate()
                .map(|(i, &val)| {
                    if i == e {
                        Dual::variable(val)
                    } else {
                        Dual::constant(val)
                    }
                })
                .collect();
            let s_r = self.action_generic(&seeded, lam_d)?;
            grad.push(s_r.deriv);
        }
        Some(grad)
    }

    /// Builds a coordinate-free star of `ring_len` glued 4-simplices sharing the single
    /// interior triangular hinge `(0, 1, 2)`.
    ///
    /// - `ring_len = 3`: strong positive deficit curvature (`ε ≈ +2.33 rad`)
    /// - `ring_len = 4`: moderate positive deficit curvature (`ε ≈ +1.01 rad`)
    /// - `ring_len = 5`: mild negative / hyperbolic deficit curvature (`ε ≈ -0.31 rad`)
    pub fn star_around_hinge(ring_len: usize, edge_len: f64) -> Self {
        assert!(ring_len >= 3, "need at least 3 simplices around an interior hinge");
        let simplices: Vec<[usize; 5]> = (0..ring_len)
            .map(|i| {
                let a = 3 + i;
                let b = 3 + ((i + 1) % ring_len);
                [0, 1, 2, a, b]
            })
            .collect();
        let sq = edge_len * edge_len;
        Self::from_simplices(3 + ring_len, simplices, &[[0, 1, 2]], |_u, _v| sq)
    }

    /// Checks every 4-simplex using conservative [`Interval`] enclosures with half-width `eps`.
    /// Returns [`SimplexStatus::Valid`] only if every simplex is provably non-degenerate.
    pub fn verify_all_interval(&self, eps: f64) -> SimplexStatus {
        let mut worst = SimplexStatus::Valid;
        for simp in &self.simplices {
            let mut local_edges = [Interval::exact(0.0); 10];
            for (k, &(i, j)) in EDGES_4.iter().enumerate() {
                let s = self.edge_len_sq[self.find_edge(simp[i], simp[j])];
                local_edges[k] = Interval::around(s, eps);
            }
            match Simplex4::from_squared_edges(local_edges).status() {
                SimplexStatus::Degenerate => return SimplexStatus::Degenerate,
                SimplexStatus::Uncertain => worst = SimplexStatus::Uncertain,
                SimplexStatus::Valid => {}
            }
        }
        worst
    }

    /// Returns `true` if all 4-simplices currently have strictly positive `f64` 4-volume squared
    /// and valid positive squared edge lengths.
    pub fn all_simplices_valid(&self, candidate_sq: &[f64]) -> bool {
        if candidate_sq.iter().any(|&s| !s.is_finite() || s <= 1e-6) {
            return false;
        }
        for simp in &self.simplices {
            let mut local_edges = [0.0_f64; 10];
            for (k, &(i, j)) in EDGES_4.iter().enumerate() {
                local_edges[k] = candidate_sq[self.find_edge(simp[i], simp[j])];
            }
            let s4 = Simplex4::from_squared_edges(local_edges);
            if s4.status() != SimplexStatus::Valid {
                return false;
            }
        }
        true
    }

    /// Evaluates the regularized Regge objective:
    /// `E = S_R(s; Λ) + 0.5 * anchor_stiffness * Σ (s_e - rest_s_e)²`
    /// where `S_R = Σ_{interior t} A_t ε_t - Λ Σ_σ V_{4,σ}`.
    ///
    /// Adding an optional weak tether around `rest_s` prevents unbounded uniform scaling
    /// modes on open finite patches while still letting edges bend dynamically under curvature
    /// and cosmological constant `Λ`.
    pub fn regularized_action_generic<T: Scalar>(
        &self,
        edge_sq: &[T],
        rest_sq: &[f64],
        params: RelaxParams,
    ) -> Option<T> {
        let mut s_r = self.action_generic(edge_sq, T::from_f64(params.lambda))?;
        if params.anchor_stiffness != 0.0 {
            let half_k = T::from_f64(0.5 * params.anchor_stiffness);
            let mut pen = T::zero();
            for (i, &s) in edge_sq.iter().enumerate() {
                let d = s - T::from_f64(rest_sq[i]);
                pen += d * d;
            }
            s_r += half_k * pen;
        }
        Some(s_r)
    }

    /// Exact gradient of [`Self::regularized_action_generic`] via [`Dual<f64>`].
    pub fn regularized_gradient(&self, rest_sq: &[f64], params: RelaxParams) -> Option<Vec<f64>> {
        let mut grad = Vec::with_capacity(self.edges.len());
        for e in 0..self.edges.len() {
            let seeded: Vec<Dual<f64>> = self
                .edge_len_sq
                .iter()
                .enumerate()
                .map(|(i, &val)| {
                    if i == e {
                        Dual::variable(val)
                    } else {
                        Dual::constant(val)
                    }
                })
                .collect();
            let val = self.regularized_action_generic(&seeded, rest_sq, params)?;
            grad.push(val.deriv);
        }
        Some(grad)
    }

    /// Performs one validity-guarded backtracking gradient-flow step on the squared edge
    /// lengths `s_e` toward a lower / stationary regularized Regge action.
    ///
    /// Edges marked `true` in `fixed_edges` remain clamped (Dirichlet boundary condition).
    /// If a step would violate 4D simplex inequalities, the step size is halved until all
    /// pentachora remain strictly valid (or rejected cleanly with zero `NaN`s).
    pub fn relax_step(
        &mut self,
        rest_sq: &[f64],
        fixed_edges: &[bool],
        params: RelaxParams,
    ) -> Option<RelaxReport> {
        debug_assert_eq!(rest_sq.len(), self.edges.len());
        debug_assert_eq!(fixed_edges.len(), self.edges.len());

        let action_before =
            self.regularized_action_generic(&self.edge_len_sq, rest_sq, params)?;
        let grad = self.regularized_gradient(rest_sq, params)?;

        let mut grad_norm_sq = 0.0;
        for (i, &g) in grad.iter().enumerate() {
            if !fixed_edges[i] {
                grad_norm_sq += g * g;
            }
        }
        let grad_norm = grad_norm_sq.sqrt();
        if grad_norm < 1e-12 || params.step_size <= 0.0 {
            let max_abs_deficit = self
                .deficit_angles()?
                .into_iter()
                .map(f64::abs)
                .fold(0.0, f64::max);
            return Some(RelaxReport {
                action_before,
                action_after: action_before,
                grad_norm,
                accepted_step: 0.0,
                max_abs_deficit,
                rejected_degenerate: false,
            });
        }

        // Clip raw direction norm so extreme gradients never overshoot in a single tick.
        let scale_cap = if grad_norm > 5.0 { 5.0 / grad_norm } else { 1.0 };
        let mut step = params.step_size;
        let mut accepted = 0.0;
        let mut action_after = action_before;
        let mut rejected_degenerate = false;

        for _ in 0..16 {
            let mut cand = self.edge_len_sq.clone();
            for i in 0..cand.len() {
                if !fixed_edges[i] {
                    cand[i] -= step * grad[i] * scale_cap;
                }
            }
            if !self.all_simplices_valid(&cand) {
                rejected_degenerate = true;
                step *= 0.5;
                continue;
            }
            if let Some(a_cand) = self.regularized_action_generic(&cand, rest_sq, params)
                && a_cand <= action_before + 1e-12
            {
                self.edge_len_sq = cand;
                action_after = a_cand;
                accepted = step;
                break;
            }
            step *= 0.5;
        }

        let max_abs_deficit = self
            .deficit_angles()?
            .into_iter()
            .map(f64::abs)
            .fold(0.0, f64::max);

        Some(RelaxReport {
            action_before,
            action_after,
            grad_norm,
            accepted_step: accepted,
            max_abs_deficit,
            rejected_degenerate: rejected_degenerate && accepted == 0.0,
        })
    }

    /// Returns `true` if edge `edge_idx` connects two vertices that both belong to an
    /// interior hinge (useful for clamping the outer boundary while letting interior hinge
    /// edges relax freely).
    pub fn is_interior_edge(&self, edge_idx: usize) -> bool {
        let (u, v) = self.edges[edge_idx];
        self.hinges
            .iter()
            .enumerate()
            .any(|(hi, h)| self.is_interior_hinge[hi] && h.contains(&u) && h.contains(&v))
    }

    /// Computes a boundary mask where every non-interior edge is fixed.
    pub fn boundary_fixed_mask(&self) -> Vec<bool> {
        (0..self.edges.len())
            .map(|e| !self.is_interior_edge(e))
            .collect()
    }
}

/// Parameters controlling one dynamic Regge edge-relaxation step.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RelaxParams {
    /// Cosmological constant `Λ` in `S_R = Σ A_t ε_t - Λ Σ V₄`.
    pub lambda: f64,
    /// Gradient-flow step size `η` before validity backtracking.
    pub step_size: f64,
    /// Optional quadratic anchor stiffness keeping finite open patches well-posed.
    pub anchor_stiffness: f64,
}

impl Default for RelaxParams {
    fn default() -> Self {
        Self {
            lambda: 0.0,
            step_size: 0.02,
            anchor_stiffness: 1.5,
        }
    }
}

/// Diagnostic summary returned by [`ReggeComplex::relax_step`].
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RelaxReport {
    pub action_before: f64,
    pub action_after: f64,
    pub grad_norm: f64,
    pub accepted_step: f64,
    pub max_abs_deficit: f64,
    pub rejected_degenerate: bool,
}
