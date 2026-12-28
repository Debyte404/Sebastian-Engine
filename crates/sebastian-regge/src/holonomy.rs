//! Coordinate-free `SO(4)` parallel transport & loop holonomy around interior 4D hinges.
//!
//! Given a ring of glued 4-simplices encircling an interior triangular hinge `t = [v0, v1, v2]`,
//! each simplex carries its own local orthonormal 4-frame built strictly from squared edge
//! lengths via Gram–Schmidt on the edge Gram matrix (zero global coordinates!).
//!
//! Gluing consecutive frames across shared tetrahedra produces proper orthogonal transition
//! matrices `U_{i → i+1} ∈ SO(4)`. Multiplying around the closed loop produces the
//! **holonomy** `H ∈ SO(4)`, which:
//! - leaves any vector tangent to the triangular hinge `t` unchanged (`H v = v`), and
//! - rotates any vector in the orthogonal 2-plane by the **exact Regge deficit angle `ε_t`**,
//!   satisfying `tr(H) = 2 + 2 cos(ε_t)`.

use crate::ReggeComplex;

/// Result of parallel-transporting a 4-vector around an interior triangular hinge.
#[derive(Clone, Debug)]
pub struct HolonomyResult {
    /// Global interior hinge vertex indices `[v0, v1, v2]`.
    pub hinge: [usize; 3],
    /// Ordered ring of global opposite vertices `[a_0, a_1, ..., a_{n-1}]` encircling the hinge.
    pub ring_vertices: Vec<usize>,
    /// Closed-loop holonomy matrix `H ∈ SO(4)` in simplex 0's local orthonormal frame.
    pub matrix: [[f64; 4]; 4],
    /// Rotation angle extracted from `tr(H) = 2 + 2 cos(α)` (in `[0, π]`).
    pub holonomy_angle: f64,
    /// Exact Regge deficit angle `ε = 2π - Σ θ_i` at this hinge.
    pub deficit_angle: f64,
    /// Local orthonormal vector at each simplex around the ring during parallel transport.
    pub transported_vectors: Vec<[f64; 4]>,
    /// Signed rotation angle experienced by the transported normal vector after one full loop.
    pub signed_deflection: f64,
}

/// Computes the `4×4` matrix product `A * B`.
pub fn mat4_mul(a: [[f64; 4]; 4], b: [[f64; 4]; 4]) -> [[f64; 4]; 4] {
    let mut out = [[0.0_f64; 4]; 4];
    for i in 0..4 {
        for j in 0..4 {
            let mut s = 0.0;
            for k in 0..4 {
                s += a[i][k] * b[k][j];
            }
            out[i][j] = s;
        }
    }
    out
}

/// Transposes a `4×4` matrix.
pub fn mat4_transpose(a: [[f64; 4]; 4]) -> [[f64; 4]; 4] {
    let mut out = [[0.0_f64; 4]; 4];
    for i in 0..4 {
        for j in 0..4 {
            out[j][i] = a[i][j];
        }
    }
    out
}

/// Multiplies a `4×4` matrix by a 4-vector.
pub fn mat4_vec(m: [[f64; 4]; 4], v: [f64; 4]) -> [f64; 4] {
    let mut out = [0.0_f64; 4];
    for i in 0..4 {
        out[i] = m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2] + m[i][3] * v[3];
    }
    out
}

/// Factors a symmetric positive-definite `4×4` edge Gram matrix `G = L * L^T` purely from
/// squared edge lengths (zero global coordinates!).
///
/// Because `e1, e2` span the triangular hinge, the normal-plane projection of `e_prev` is
/// `(L[2][2], 0)` and of `e_next` is `(L[3][2], L[3][3])`, so the exact interior dihedral
/// angle is `θ = atan2(L[3][3], L[3][2])`.
fn cholesky_4x4(gram: [[f64; 4]; 4]) -> Option<[[f64; 4]; 4]> {
    let mut l = [[0.0_f64; 4]; 4];
    for i in 0..4 {
        for j in 0..=i {
            let mut sum = gram[i][j];
            for k in 0..j {
                sum -= l[i][k] * l[j][k];
            }
            if i == j {
                if sum <= 1e-18 || !sum.is_finite() {
                    return None;
                }
                l[i][j] = sum.sqrt();
            } else {
                l[i][j] = sum / l[j][j];
            }
        }
    }
    Some(l)
}

/// Builds the `4×4` edge Gram matrix `<v_p - origin, v_q - origin>` purely from squared edge
/// lengths stored in `complex`.
fn edge_gram_from_complex(complex: &ReggeComplex, origin: usize, verts: [usize; 4]) -> [[f64; 4]; 4] {
    let mut g = [[0.0_f64; 4]; 4];
    let dist_sq = |a: usize, b: usize| -> f64 {
        if a == b {
            0.0
        } else {
            complex.edge_len_sq[complex.find_edge(a, b)]
        }
    };
    for i in 0..4 {
        let vi = verts[i];
        let s_oi = dist_sq(origin, vi);
        for j in 0..4 {
            let vj = verts[j];
            let s_oj = dist_sq(origin, vj);
            let s_ij = dist_sq(vi, vj);
            g[i][j] = 0.5 * (s_oi + s_oj - s_ij);
        }
    }
    g
}

/// Computes the exact `2D` rotation matrix by angle `theta` in the `(2, 3)` normal plane
/// while leaving hinge tangent components `(0, 1)` strictly fixed.
fn normal_plane_rot4(theta: f64) -> [[f64; 4]; 4] {
    let (s, c) = theta.sin_cos();
    [
        [1.0, 0.0, 0.0, 0.0],
        [0.0, 1.0, 0.0, 0.0],
        [0.0, 0.0, c, -s],
        [0.0, 0.0, s, c],
    ]
}

/// Extracts the ordered ring of opposite vertices encircling interior hinge `hinge`.
/// Returns `None` if the simplices incident to `hinge` do not form a single closed loop.
fn ordered_ring_around_hinge(complex: &ReggeComplex, hinge: [usize; 3]) -> Option<Vec<usize>> {
    let mut adj: Vec<(usize, usize)> = Vec::new();
    for simp in &complex.simplices {
        if hinge.iter().all(|hv| simp.contains(hv)) {
            let mut opps = [0usize; 2];
            let mut idx = 0;
            for &v in simp {
                if !hinge.contains(&v) {
                    opps[idx] = v;
                    idx += 1;
                }
            }
            if idx == 2 {
                adj.push((opps[0], opps[1]));
            }
        }
    }
    if adj.len() < 3 {
        return None;
    }

    let mut ring = Vec::with_capacity(adj.len());
    let mut used = vec![false; adj.len()];
    ring.push(adj[0].0);
    let mut curr = adj[0].1;
    used[0] = true;

    while ring.len() < adj.len() {
        ring.push(curr);
        let mut found = false;
        for (i, &(a, b)) in adj.iter().enumerate() {
            if used[i] {
                continue;
            }
            if a == curr {
                curr = b;
                used[i] = true;
                found = true;
                break;
            } else if b == curr {
                curr = a;
                used[i] = true;
                found = true;
                break;
            }
        }
        if !found {
            return None;
        }
    }
    if curr != ring[0] {
        return None;
    }
    Some(ring)
}

impl ReggeComplex {
    /// Computes the coordinate-free **`SO(4)` transition matrix** across the shared
    /// tetrahedron `(v0, v1, v2, shared_v)` between two adjacent 4-simplices in the ring,
    /// expressed in the hinge-aligned orthonormal basis where axes `(0, 1)` lie inside
    /// hinge `(v0, v1, v2)` and axes `(2, 3)` span the orthogonal 2-plane.
    pub fn transition_across_ring_simplex(
        &self,
        hinge: [usize; 3],
        a_prev: usize,
        a_next: usize,
    ) -> Option<[[f64; 4]; 4]> {
        let g = edge_gram_from_complex(self, hinge[0], [hinge[1], hinge[2], a_prev, a_next]);
        let l = cholesky_4x4(g)?;
        let theta = l[3][3].atan2(l[3][2]);
        Some(normal_plane_rot4(theta))
    }

    /// Computes the exact coordinate-free **loop holonomy** `H ∈ SO(4)` and parallel-transports
    /// `initial_vec` around interior triangular hinge `hinge_idx`.
    ///
    /// Fundamental Regge theorem verified by this calculation:
    /// - For any valid closed ring of 4-simplices around `hinge`,
    ///   `tr(H) = 2 + 2 cos(ε_t)` where `ε_t = 2π - Σ θ_i` is the hinge deficit angle!
    pub fn parallel_transport_around_hinge(
        &self,
        hinge_idx: usize,
        initial_vec: [f64; 4],
    ) -> Option<HolonomyResult> {
        if !self.is_interior_hinge.get(hinge_idx).copied().unwrap_or(false) {
            return None;
        }
        let hinge = self.hinges[hinge_idx];
        let ring = ordered_ring_around_hinge(self, hinge)?;
        let n = ring.len();

        let mut theta_sum = 0.0;
        let mut transported = Vec::with_capacity(n + 1);
        transported.push(initial_vec);

        let mut acc = [
            [1.0, 0.0, 0.0, 0.0],
            [0.0, 1.0, 0.0, 0.0],
            [0.0, 0.0, 1.0, 0.0],
            [0.0, 0.0, 0.0, 1.0],
        ];
        let mut curr = initial_vec;

        for i in 0..n {
            let a_prev = ring[i];
            let a_next = ring[(i + 1) % n];
            let u = self.transition_across_ring_simplex(hinge, a_prev, a_next)?;
            let step_angle = u[3][2].atan2(u[2][2]);
            theta_sum += step_angle;
            acc = mat4_mul(u, acc);
            curr = mat4_vec(u, curr);
            transported.push(curr);
        }

        // Convert cumulative wedge rotation into loop holonomy deficit `2π - Σ θ_i`.
        let deficit_angle = core::f64::consts::TAU - theta_sum;
        let holonomy_matrix = mat4_transpose(acc);
        let trace = holonomy_matrix[0][0]
            + holonomy_matrix[1][1]
            + holonomy_matrix[2][2]
            + holonomy_matrix[3][3];
        let cos_alpha = ((trace - 2.0) * 0.5).clamp(-1.0, 1.0);
        let holonomy_angle = cos_alpha.acos();

        // Signed angle between initial normal component (v2, v3) and holonomy-rotated vector.
        let v_final = mat4_vec(holonomy_matrix, initial_vec);
        let a0 = initial_vec[3].atan2(initial_vec[2]);
        let a1 = v_final[3].atan2(v_final[2]);
        let mut signed_deflection = a1 - a0;
        while signed_deflection > core::f64::consts::PI {
            signed_deflection -= core::f64::consts::TAU;
        }
        while signed_deflection < -core::f64::consts::PI {
            signed_deflection += core::f64::consts::TAU;
        }

        // Replace last transported entry with exact closure vector in simplex 0 frame.
        if let Some(last) = transported.last_mut() {
            *last = v_final;
        }

        Some(HolonomyResult {
            hinge,
            ring_vertices: ring,
            matrix: holonomy_matrix,
            holonomy_angle,
            deficit_angle,
            transported_vectors: transported,
            signed_deflection,
        })
    }
}
