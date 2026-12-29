//! Wrecking ball demolishing a stacked masonry brick wall.
//!
//! Uses a heavy pendulum sphere (enforced via exact rope constraint) colliding with
//! stacked rigid bricks using 3D position + orientation rotors, impulse resolution,
//! friction, brick-vs-brick pushing/stacking, and floor contact damping.

use core::f64::consts::PI;

#[derive(Clone, Copy, Debug)]
pub struct Brick {
    pub pos: [f64; 3],
    pub vel: [f64; 3],
    /// Half-extents `(hx, hy, hz)` — `y` is vertical up.
    pub half: [f64; 3],
    /// Orientation as Euler-free unit quaternion `(w, x, y, z)` driven by angular velocity.
    pub quat: [f64; 4],
    pub ang_vel: [f64; 3],
    pub mass: f64,
    pub broken_free: bool,
    pub color_idx: u8,
}

impl Brick {
    pub fn radius(&self) -> f64 {
        (self.half[0] * self.half[0] + self.half[1] * self.half[1] + self.half[2] * self.half[2])
            .sqrt()
    }
}

#[derive(Clone, Debug)]
pub struct WreckingBallSim {
    pub bricks: Vec<Brick>,
    pub pivot: [f64; 3],
    pub rope_len: f64,
    pub ball_pos: [f64; 3],
    pub ball_vel: [f64; 3],
    pub ball_radius: f64,
    pub ball_mass: f64,
    pub gravity: f64,
    pub time: f64,
    pub impacts: usize,
}

fn v_add(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

fn v_sub(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn v_scale(a: [f64; 3], s: f64) -> [f64; 3] {
    [a[0] * s, a[1] * s, a[2] * s]
}

fn v_dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn v_cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn v_len(a: [f64; 3]) -> f64 {
    v_dot(a, a).sqrt()
}

fn q_norm(q: [f64; 4]) -> [f64; 4] {
    let l = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
    if l < 1e-12 {
        [1.0, 0.0, 0.0, 0.0]
    } else {
        [q[0] / l, q[1] / l, q[2] / l, q[3] / l]
    }
}

fn q_integrate(q: [f64; 4], w: [f64; 3], dt: f64) -> [f64; 4] {
    // dq/dt = 0.5 * (0, w) * q
    let half = 0.5 * dt;
    let dq = [
        -w[0] * q[1] - w[1] * q[2] - w[2] * q[3],
        w[0] * q[0] + w[1] * q[3] - w[2] * q[2],
        w[1] * q[0] + w[2] * q[1] - w[0] * q[3],
        w[2] * q[0] + w[0] * q[2] - w[1] * q[1],
    ];
    q_norm([
        q[0] + half * dq[0],
        q[1] + half * dq[1],
        q[2] + half * dq[2],
        q[3] + half * dq[3],
    ])
}

/// Computes the vertical extent of a rotated brick (half height in world Y) for clean floor contact.
pub fn rotated_half_y(q: [f64; 4], half: [f64; 3]) -> f64 {
    let (w, x, y, z) = (q[0], q[1], q[2], q[3]);
    // Second row of rotation matrix R:
    let r10 = 2.0 * (x * y + w * z);
    let r11 = 1.0 - 2.0 * (x * x + z * z);
    let r12 = 2.0 * (y * z - w * x);
    r10.abs() * half[0] + r11.abs() * half[1] + r12.abs() * half[2]
}

impl WreckingBallSim {
    pub fn new_default() -> Self {
        let cols = 6;
        let rows = 6;
        let brick_w = 0.62;
        let brick_h = 0.34;
        let brick_d = 0.36;
        let gap = 0.012;
        let mut bricks = Vec::with_capacity(rows * cols);

        for r in 0..rows {
            let stagger = if r % 2 == 1 { (brick_w + gap) * 0.42 } else { 0.0 };
            let count = if r % 2 == 1 { cols - 1 } else { cols };
            let total_w = (count as f64) * brick_w + ((count - 1) as f64) * gap;
            let z_start = -0.5 * total_w + 0.5 * brick_w + (if r % 2 == 1 { stagger * 0.08 } else { 0.0 });
            for c in 0..count {
                let z = z_start + (c as f64) * (brick_w + gap);
                let y = 0.5 * brick_h + (r as f64) * (brick_h + 0.002);
                bricks.push(Brick {
                    pos: [0.0, y, z],
                    vel: [0.0; 3],
                    half: [0.5 * brick_d, 0.5 * brick_h, 0.5 * brick_w],
                    quat: [1.0, 0.0, 0.0, 0.0],
                    ang_vel: [0.0; 3],
                    mass: 1.4,
                    broken_free: false,
                    color_idx: ((r * 3 + c * 5) % 4) as u8,
                });
            }
        }

        let pivot = [-0.15, 5.2, 0.0];
        let rope_len = 4.0;
        let swing_angle = -0.44 * PI; // raised high on -X side for a dramatic smash!
        let ball_pos = [
            pivot[0] + rope_len * swing_angle.sin(),
            pivot[1] - rope_len * swing_angle.cos(),
            pivot[2] + 0.08, // slight off-center twist for richer collapse
        ];

        Self {
            bricks,
            pivot,
            rope_len,
            ball_pos,
            ball_vel: [0.0; 3],
            ball_radius: 0.54,
            ball_mass: 36.0,
            gravity: -11.5,
            time: 0.0,
            impacts: 0,
        }
    }

    pub fn bricks_displaced(&self) -> usize {
        self.bricks.iter().filter(|b| b.broken_free).count()
    }

    pub fn step(&mut self, dt: f64) {
        let substeps = 6;
        let h = dt / (substeps as f64);

        for _ in 0..substeps {
            // 1. Pendulum wrecking ball gravity + exact rope tension constraint.
            self.ball_vel[1] += self.gravity * h;
            // Subtle air resistance on steel sphere.
            let ball_damp = (-0.06 * h).exp();
            self.ball_vel = v_scale(self.ball_vel, ball_damp);
            self.ball_pos = v_add(self.ball_pos, v_scale(self.ball_vel, h));

            let to_ball = v_sub(self.ball_pos, self.pivot);
            let dist = v_len(to_ball).max(1e-6);
            if dist > self.rope_len {
                let n = v_scale(to_ball, 1.0 / dist);
                self.ball_pos = v_add(self.pivot, v_scale(n, self.rope_len));
                let radial_v = v_dot(self.ball_vel, n);
                if radial_v > 0.0 {
                    self.ball_vel = v_sub(self.ball_vel, v_scale(n, radial_v));
                }
            }

            // 2. Integrate active bricks (bricks stay cleanly resting until struck or nudged).
            for b in &mut self.bricks {
                if b.broken_free {
                    b.vel[1] += self.gravity * h;
                    let lin_d = (-0.28 * h).exp();
                    let ang_d = (-0.42 * h).exp();
                    b.vel = v_scale(b.vel, lin_d);
                    b.ang_vel = v_scale(b.ang_vel, ang_d);
                    b.pos = v_add(b.pos, v_scale(b.vel, h));
                    b.quat = q_integrate(b.quat, b.ang_vel, h);
                }

                // Floor plane y = 0.
                let hy = rotated_half_y(b.quat, b.half);
                if b.pos[1] - hy < 0.0 {
                    b.pos[1] = hy;
                    if b.vel[1] < 0.0 {
                        let e = if b.vel[1].abs() > 1.2 { 0.24 } else { 0.0 };
                        b.vel[1] = -b.vel[1] * e;
                    }
                    // Coulomb-like floor friction & tumble damping.
                    b.vel[0] *= 0.90;
                    b.vel[2] *= 0.90;
                    b.ang_vel = v_scale(b.ang_vel, 0.92);
                }
            }

            // 3. Ball vs brick collisions (exact sphere-vs-OBB approximation via clamped local box).
            for b in &mut self.bricks {
                let d = v_sub(self.ball_pos, b.pos);
                let dist_c = v_len(d);
                let max_reach = self.ball_radius + b.radius();
                if dist_c > max_reach {
                    continue;
                }
                // Closest point on brick AABB proxy centered at brick pos.
                let closest = [
                    d[0].clamp(-b.half[0], b.half[0]),
                    d[1].clamp(-b.half[1], b.half[1]),
                    d[2].clamp(-b.half[2], b.half[2]),
                ];
                let diff = v_sub(d, closest);
                let sep = v_len(diff);
                if sep >= self.ball_radius {
                    continue;
                }
                let n = if sep > 1e-6 {
                    v_scale(diff, -1.0 / sep) // points from ball into brick
                } else {
                    let dl = v_len(d).max(1e-6);
                    v_scale(d, -1.0 / dl)
                };
                let penetration = self.ball_radius - sep;
                let inv_ball = 1.0 / self.ball_mass;
                let inv_brick = 1.0 / b.mass;
                let inv_sum = inv_ball + inv_brick;

                self.ball_pos = v_sub(self.ball_pos, v_scale(n, penetration * (inv_ball / inv_sum)));
                b.pos = v_add(b.pos, v_scale(n, penetration * (inv_brick / inv_sum)));

                let rel_v = v_sub(b.vel, self.ball_vel);
                let vn = v_dot(rel_v, n);
                if vn < 0.0 {
                    let restitution = 0.38;
                    let j = -(1.0 + restitution) * vn / inv_sum;
                    let impulse = v_scale(n, j);
                    self.ball_vel = v_sub(self.ball_vel, v_scale(impulse, inv_ball));
                    b.vel = v_add(b.vel, v_scale(impulse, inv_brick));

                    // Torque from off-center hit!
                    let r_arm = closest;
                    let torque = v_cross(r_arm, impulse);
                    let inv_i = 1.0 / (b.mass * 0.14);
                    b.ang_vel = v_add(b.ang_vel, v_scale(torque, inv_i));
                    if !b.broken_free {
                        b.broken_free = true;
                        self.impacts += 1;
                    }
                }
            }

            // 4. Brick vs brick collisions (multi-pass positional + impulse propagation through wall).
            let n_bricks = self.bricks.len();
            for i in 0..n_bricks {
                for j in (i + 1)..n_bricks {
                    let bi = self.bricks[i];
                    let bj = self.bricks[j];
                    if !bi.broken_free && !bj.broken_free {
                        continue;
                    }
                    let dx = bj.pos[0] - bi.pos[0];
                    let dy = bj.pos[1] - bi.pos[1];
                    let dz = bj.pos[2] - bi.pos[2];
                    let ox = (bi.half[0] + bj.half[0]) * 0.94 - dx.abs();
                    let oy = (bi.half[1] + bj.half[1]) * 0.96 - dy.abs();
                    let oz = (bi.half[2] + bj.half[2]) * 0.94 - dz.abs();
                    if ox <= 0.0 || oy <= 0.0 || oz <= 0.0 {
                        continue;
                    }

                    // Push along minimum penetration axis.
                    let n = if ox <= oy && ox <= oz {
                        [if dx >= 0.0 { 1.0 } else { -1.0 }, 0.0, 0.0]
                    } else if oy <= ox && oy <= oz {
                        [0.0, if dy >= 0.0 { 1.0 } else { -1.0 }, 0.0]
                    } else {
                        [0.0, 0.0, if dz >= 0.0 { 1.0 } else { -1.0 }]
                    };
                    let pen = ox.min(oy).min(oz);

                    let rel_v = v_sub(bj.vel, bi.vel);
                    let vn = v_dot(rel_v, n);
                    let wake_speed = v_len(rel_v);
                    if wake_speed > 0.32 || bi.pos[1] > bj.pos[1] + 0.05 || bj.pos[1] > bi.pos[1] + 0.05 {
                        self.bricks[i].broken_free = true;
                        self.bricks[j].broken_free = true;
                    }

                    let push = v_scale(n, 0.5 * pen * 0.72);
                    self.bricks[i].pos = v_sub(self.bricks[i].pos, push);
                    self.bricks[j].pos = v_add(self.bricks[j].pos, push);

                    if vn < 0.0 {
                        let e = 0.22;
                        let imp_mag = -(1.0 + e) * vn * 0.5;
                        let imp = v_scale(n, imp_mag);
                        self.bricks[i].vel = v_sub(self.bricks[i].vel, imp);
                        self.bricks[j].vel = v_add(self.bricks[j].vel, imp);

                        // Impart subtle spin on grazing knocks.
                        let spin_kick = v_scale(v_cross([dx, dy, dz], imp), 0.85);
                        self.bricks[i].ang_vel = v_sub(self.bricks[i].ang_vel, spin_kick);
                        self.bricks[j].ang_vel = v_add(self.bricks[j].ang_vel, spin_kick);
                    }
                }
            }
        }
        self.time += dt;
    }
}
