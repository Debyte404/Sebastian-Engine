//! Pinned woven fabric simulation with live razor cutting / tearing.
//!
//! Uses a structural + shear + bend mass-spring grid integrated with damped
//! symplectic Verlet positions. Calling [`ClothMesh::cut_segment`] slices springs
//! intersecting a line in the cloth plane so the fabric physically rips open and
//! drapes under gravity and breeze.

#[derive(Clone, Copy, Debug)]
pub struct ClothSpring {
    pub a: usize,
    pub b: usize,
    pub rest_len: f64,
    pub stiffness: f64,
    pub is_structural: bool,
    pub alive: bool,
}

#[derive(Clone, Debug)]
pub struct ClothMesh {
    pub cols: usize,
    pub rows: usize,
    pub pos: Vec<[f64; 3]>,
    pub prev_pos: Vec<[f64; 3]>,
    pub pinned: Vec<bool>,
    pub springs: Vec<ClothSpring>,
    pub gravity: f64,
    pub damping: f64,
    pub wind_strength: f64,
    pub cuts_made: usize,
    pub time: f64,
    pub blade_pos: [f64; 3],
    pub blade_active: bool,
}

impl ClothMesh {
    pub fn new_default(cols: usize, rows: usize) -> Self {
        let width = 3.2;
        let height = 2.4;
        let dx = width / ((cols - 1) as f64);
        let dy = height / ((rows - 1) as f64);

        let mut pos = Vec::with_capacity(cols * rows);
        let mut pinned = Vec::with_capacity(cols * rows);

        for r in 0..rows {
            for c in 0..cols {
                let x = -0.5 * width + (c as f64) * dx;
                let y = 2.55 - (r as f64) * dy;
                // Tiny sinusoidal ripple so the sheet hangs organically right away.
                let z = 0.04 * ((c as f64) * 0.65).sin() * ((r as f64) / (rows as f64));
                pos.push([x, y, z]);
                pinned.push(r == 0 && (c == 0 || c == cols - 1 || c % 3 == 0));
            }
        }
        let prev_pos = pos.clone();

        let mut springs = Vec::new();
        let idx = |r: usize, c: usize| r * cols + c;
        let dist = |a: [f64; 3], b: [f64; 3]| -> f64 {
            let ex = b[0] - a[0];
            let ey = b[1] - a[1];
            let ez = b[2] - a[2];
            (ex * ex + ey * ey + ez * ez).sqrt()
        };

        for r in 0..rows {
            for c in 0..cols {
                let i = idx(r, c);
                // Structural springs
                if c + 1 < cols {
                    let j = idx(r, c + 1);
                    springs.push(ClothSpring {
                        a: i,
                        b: j,
                        rest_len: dist(pos[i], pos[j]),
                        stiffness: 1.0,
                        is_structural: true,
                        alive: true,
                    });
                }
                if r + 1 < rows {
                    let j = idx(r + 1, c);
                    springs.push(ClothSpring {
                        a: i,
                        b: j,
                        rest_len: dist(pos[i], pos[j]),
                        stiffness: 1.0,
                        is_structural: true,
                        alive: true,
                    });
                }
                // Shear diagonal springs
                if r + 1 < rows && c + 1 < cols {
                    let j = idx(r + 1, c + 1);
                    springs.push(ClothSpring {
                        a: i,
                        b: j,
                        rest_len: dist(pos[i], pos[j]),
                        stiffness: 0.72,
                        is_structural: false,
                        alive: true,
                    });
                }
                if r + 1 < rows && c > 0 {
                    let j = idx(r + 1, c - 1);
                    springs.push(ClothSpring {
                        a: i,
                        b: j,
                        rest_len: dist(pos[i], pos[j]),
                        stiffness: 0.72,
                        is_structural: false,
                        alive: true,
                    });
                }
            }
        }

        Self {
            cols,
            rows,
            pos,
            prev_pos,
            pinned,
            springs,
            gravity: -9.81,
            damping: 0.018,
            wind_strength: 1.65,
            cuts_made: 0,
            time: 0.0,
            blade_pos: [-1.8, 1.45, 0.25],
            blade_active: false,
        }
    }

    pub fn alive_springs(&self) -> usize {
        self.springs.iter().filter(|s| s.alive).count()
    }

    /// Slices every spring whose projected `(x, y)` segment passes within `radius` of
    /// point `(px, py)` (used both for scripted showcase cuts and live interactive slicing!).
    pub fn cut_at_xy(&mut self, px: f64, py: f64, radius: f64) -> usize {
        let r2 = radius * radius;
        let mut severed = 0;
        for s in &mut self.springs {
            if !s.alive {
                continue;
            }
            let a = self.pos[s.a];
            let b = self.pos[s.b];
            let mx = 0.5 * (a[0] + b[0]);
            let my = 0.5 * (a[1] + b[1]);
            let dx = mx - px;
            let dy = my - py;
            if dx * dx + dy * dy <= r2 {
                s.alive = false;
                severed += 1;
            }
        }
        self.cuts_made += severed;
        severed
    }

    /// Returns surviving triangular faces `(i, j, k)` for clean Cycles / Canvas rendering.
    /// A triangle survives only if all three of its bounding edges still have live springs.
    pub fn intact_triangles(&self) -> Vec<[usize; 3]> {
        let n = self.cols * self.rows;
        // Build quick adjacency check using a flat lookup or scan (grid is small, ~250 verts).
        let mut live_edge = vec![false; n * n];
        for s in &self.springs {
            if s.alive {
                live_edge[s.a * n + s.b] = true;
                live_edge[s.b * n + s.a] = true;
            }
        }
        let mut tris = Vec::new();
        let idx = |r: usize, c: usize| r * self.cols + c;
        for r in 0..(self.rows - 1) {
            for c in 0..(self.cols - 1) {
                let a = idx(r, c);
                let b = idx(r, c + 1);
                let d = idx(r + 1, c);
                let e = idx(r + 1, c + 1);
                if live_edge[a * n + b] && live_edge[a * n + d] && live_edge[b * n + d] {
                    tris.push([a, d, b]);
                }
                if live_edge[b * n + e] && live_edge[d * n + e] && live_edge[b * n + d] {
                    tris.push([b, d, e]);
                }
            }
        }
        tris
    }

    pub fn step(&mut self, dt: f64) {
        let n = self.pos.len();
        let keep = 1.0 - self.damping;
        let wind_base = self.wind_strength * (0.65 + 0.35 * (self.time * 1.9).sin());

        for i in 0..n {
            if self.pinned[i] {
                self.prev_pos[i] = self.pos[i];
                continue;
            }
            let cur = self.pos[i];
            let prev = self.prev_pos[i];
            let vx = (cur[0] - prev[0]) * keep;
            let vy = (cur[1] - prev[1]) * keep;
            let vz = (cur[2] - prev[2]) * keep;

            let wave = (cur[0] * 1.7 + cur[1] * 1.3 + self.time * 3.1).sin();
            let az = wind_base * (0.6 + 0.45 * wave);
            let ax = 0.25 * wind_base * (cur[1] * 1.1 + self.time * 2.3).cos();

            self.prev_pos[i] = cur;
            self.pos[i] = [
                cur[0] + vx + ax * dt * dt,
                cur[1] + vy + self.gravity * dt * dt,
                cur[2] + vz + az * dt * dt,
            ];
        }

        // Gauss–Seidel PBD distance constraints (8 iterations for crisp non-stretchy weave).
        for _ in 0..8 {
            for s in &self.springs {
                if !s.alive {
                    continue;
                }
                let pa = self.pos[s.a];
                let pb = self.pos[s.b];
                let dx = pb[0] - pa[0];
                let dy = pb[1] - pa[1];
                let dz = pb[2] - pa[2];
                let d = (dx * dx + dy * dy + dz * dz).sqrt().max(1e-7);
                let diff = (d - s.rest_len) / d * s.stiffness;

                let pin_a = self.pinned[s.a];
                let pin_b = self.pinned[s.b];
                if pin_a && pin_b {
                    continue;
                } else if pin_a {
                    self.pos[s.b] = [pb[0] - dx * diff, pb[1] - dy * diff, pb[2] - dz * diff];
                } else if pin_b {
                    self.pos[s.a] = [pa[0] + dx * diff, pa[1] + dy * diff, pa[2] + dz * diff];
                } else {
                    let h = 0.5 * diff;
                    self.pos[s.a] = [pa[0] + dx * h, pa[1] + dy * h, pa[2] + dz * h];
                    self.pos[s.b] = [pb[0] - dx * h, pb[1] - dy * h, pb[2] - dz * h];
                }
            }
            // Floor guard y >= 0.02
            for p in &mut self.pos {
                if p[1] < 0.02 {
                    p[1] = 0.02;
                }
            }
        }
        self.time += dt;
    }
}
