//! 4D → 3D → 2D projection and `w`-hyperplane cross-section slicer for the telescope.

/// Generates the 16 vertices and 32 edges of a 4D hypercube (tesseract).
pub fn tesseract(half_extent: f64) -> ([[f64; 4]; 16], [(usize, usize); 32]) {
    let mut verts = [[0.0; 4]; 16];
    for (i, v) in verts.iter_mut().enumerate() {
        for (axis, coord) in v.iter_mut().enumerate() {
            *coord = if (i >> axis) & 1 == 1 {
                half_extent
            } else {
                -half_extent
            };
        }
    }
    let mut edges = [(0usize, 0usize); 32];
    let mut idx = 0;
    for i in 0..16 {
        for axis in 0..4 {
            let j = i ^ (1 << axis);
            if i < j {
                edges[idx] = (i, j);
                idx += 1;
            }
        }
    }
    (verts, edges)
}

/// Projects a 4D point into 3D using perspective projection from `(0, 0, 0, d4)`.
pub fn project_4d_to_3d_perspective(p: [f64; 4], d4: f64) -> [f64; 3] {
    let denom = (d4 - p[3]).max(0.15);
    let scale = d4 / denom;
    [p[0] * scale, p[1] * scale, p[2] * scale]
}

/// Projects a 4D point on `S³` into 3D via stereographic projection.
#[cfg_attr(not(feature = "gui"), allow(dead_code))]
pub fn project_4d_to_3d_stereographic(p: [f64; 4]) -> [f64; 3] {
    let r = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2] + p[3] * p[3])
        .sqrt()
        .max(1e-9);
    let denom = (1.0 - p[3] / r).max(0.12);
    let s = 1.0 / denom;
    [p[0] / r * s, p[1] / r * s, p[2] / r * s]
}

/// Computes all intersection points of 4D edges with the 3D hyperplane `w = w_slice`.
pub fn slice_edges_at_w(verts: &[[f64; 4]], edges: &[(usize, usize)], w_slice: f64) -> Vec<[f64; 3]> {
    let mut pts = Vec::new();
    for &(a, b) in edges {
        let wa = verts[a][3] - w_slice;
        let wb = verts[b][3] - w_slice;
        if (wa <= 0.0 && wb >= 0.0) || (wa >= 0.0 && wb <= 0.0) {
            let denom = wb - wa;
            if denom.abs() > 1e-12 {
                let t = -wa / denom;
                if (0.0..=1.0).contains(&t) {
                    pts.push([
                        verts[a][0] + t * (verts[b][0] - verts[a][0]),
                        verts[a][1] + t * (verts[b][1] - verts[a][1]),
                        verts[a][2] + t * (verts[b][2] - verts[a][2]),
                    ]);
                }
            }
        }
    }
    pts
}

/// Simple 3D orbit projection to 2D canvas coordinates.
#[cfg_attr(not(feature = "gui"), allow(dead_code))]
pub fn project_3d_to_2d(p: [f64; 3], yaw: f64, pitch: f64, scale: f64, center: [f64; 2]) -> [f64; 2] {
    let (sy, cy) = yaw.sin_cos();
    let (sp, cp) = pitch.sin_cos();
    let x1 = cy * p[0] + sy * p[2];
    let z1 = -sy * p[0] + cy * p[2];
    let y2 = cp * p[1] - sp * z1;
    let z2 = sp * p[1] + cp * z1;
    let d = 5.5_f64;
    let persp = d / (d - z2).max(0.2);
    [center[0] + x1 * persp * scale, center[1] - y2 * persp * scale]
}

/// Generates a clean initial 4D display seed for a star of `ring_len` 4-simplices around
/// interior triangle `(0, 1, 2)`.
///
/// NOTE: This lives strictly inside the viewer (`sebastian-app`). The physics core
/// (`sebastian-regge`) remains 100% coordinate-free!
pub fn initial_star_embedding_4d(num_vertices: usize) -> Vec<[f64; 4]> {
    let mut pts = Vec::with_capacity(num_vertices);
    let r_tri = 1.0 / 3.0_f64.sqrt();
    for k in 0..3 {
        let ang = (k as f64) * core::f64::consts::TAU / 3.0;
        pts.push([r_tri * ang.cos(), r_tri * ang.sin(), 0.0, 0.0]);
    }
    let ring_len = num_vertices.saturating_sub(3).max(1);
    for i in 0..ring_len {
        let ang = (i as f64) * core::f64::consts::TAU / (ring_len as f64);
        // Place the ring vertices in the orthogonal (z, w) plane — a true 4D star!
        pts.push([0.0, 0.0, 0.85 * ang.cos(), 0.85 * ang.sin()]);
    }
    pts
}

/// Relaxes viewer-only 4D display positions so Euclidean distances approximately match
/// the coordinate-free Regge edge lengths `sqrt(edge_len_sq)`.
pub fn relax_embedding_to_edges(
    pts: &mut [[f64; 4]],
    edges: &[(usize, usize)],
    edge_len_sq: &[f64],
    iters: usize,
) {
    let n = pts.len();
    if n == 0 {
        return;
    }
    let step = 0.06;
    for _ in 0..iters {
        let mut forces = vec![[0.0_f64; 4]; n];
        for (&(u, v), &target_sq) in edges.iter().zip(edge_len_sq.iter()) {
            let target = target_sq.max(1e-6).sqrt();
            let mut dx = [0.0_f64; 4];
            let mut d2 = 0.0;
            for k in 0..4 {
                dx[k] = pts[v][k] - pts[u][k];
                d2 += dx[k] * dx[k];
            }
            let d = d2.sqrt().max(1e-6);
            let mag = (d - target) / d;
            for k in 0..4 {
                let f = mag * dx[k];
                forces[u][k] += f;
                forces[v][k] -= f;
            }
        }
        // Keep centroid centered at origin for smooth viewing.
        let mut mean = [0.0_f64; 4];
        for i in 0..n {
            for k in 0..4 {
                pts[i][k] += step * forces[i][k];
                mean[k] += pts[i][k];
            }
        }
        let inv_n = 1.0 / (n as f64);
        for p in pts.iter_mut() {
            for k in 0..4 {
                p[k] -= mean[k] * inv_n;
            }
        }
    }
}

/// Diverging RGB colormap for Regge hinge deficit angles `ε` (radians):
/// - `ε < 0` (hyperbolic / excess angle) → violet/magenta
/// - `ε ≈ 0` (flat Euclidean)            → cool cyan/slate
/// - `ε > 0` (spherical / positive grav) → warm amber/coral
pub fn deficit_rgb(epsilon: f64) -> [u8; 3] {
    let t = (epsilon / 1.5).clamp(-1.0, 1.0);
    if t >= 0.0 {
        // Cyan/slate (96, 175, 200) -> Warm amber/coral (255, 118, 72)
        let r = 96.0 + (255.0 - 96.0) * t;
        let g = 175.0 + (118.0 - 175.0) * t;
        let b = 200.0 + (72.0 - 200.0) * t;
        [r as u8, g as u8, b as u8]
    } else {
        // Cyan/slate (96, 175, 200) -> Hyperbolic violet/magenta (206, 92, 245)
        let s = -t;
        let r = 96.0 + (206.0 - 96.0) * s;
        let g = 175.0 + (92.0 - 175.0) * s;
        let b = 200.0 + (245.0 - 200.0) * s;
        [r as u8, g as u8, b as u8]
    }
}
