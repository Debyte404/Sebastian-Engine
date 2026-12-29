//! N-body orbital dynamics (2-body binary orbit & chaotic 3-body problem)
//! integrated via symmetric symplectic/contact splitting (`γ = 0` exact phase-space
//! conservation, `γ > 0` geometric contact dissipation).

#[derive(Clone, Copy, Debug)]
pub struct OrbitBody {
    pub pos: [f64; 3],
    pub vel: [f64; 3],
    pub mass: f64,
    pub radius: f64,
}

#[derive(Clone, Debug)]
pub struct OrbitSystem {
    pub bodies: Vec<OrbitBody>,
    pub trails: Vec<Vec<[f64; 3]>>,
    pub g_const: f64,
    pub softening: f64,
    pub gamma: f64,
    pub time: f64,
}

impl OrbitSystem {
    /// Classic unequal-mass 2-body binary system with gentle inclination in 3D.
    pub fn two_body_default() -> Self {
        let m1: f64 = 2.6;
        let m2: f64 = 0.95;
        let r: f64 = 2.1;
        let g: f64 = 2.4;
        // Circular-ish mutual orbit velocities adjusted slightly elliptical (e ≈ 0.24).
        let v_rel = (g * (m1 + m2) / r).sqrt() * 1.12;
        let r1 = -r * (m2 / (m1 + m2));
        let r2 = r * (m1 / (m1 + m2));
        let v1 = -v_rel * (m2 / (m1 + m2));
        let v2 = v_rel * (m1 / (m1 + m2));

        let bodies = vec![
            OrbitBody {
                pos: [r1, 0.0, -0.08],
                vel: [0.0, 0.08, v1],
                mass: m1,
                radius: 0.34,
            },
            OrbitBody {
                pos: [r2, 0.0, 0.08],
                vel: [0.0, -0.22, v2],
                mass: m2,
                radius: 0.19,
            },
        ];
        let trails = bodies.iter().map(|b| vec![b.pos]).collect();
        Self {
            bodies,
            trails,
            g_const: g,
            softening: 0.08,
            gamma: 0.0,
            time: 0.0,
        }
    }

    /// Classic 3-body gravitational choreography perturbed into a dramatic 3D chaotic dance
    /// (based on the Chenciner–Montgomery figure-eight initial conditions + out-of-plane kick).
    pub fn three_body_default() -> Self {
        let scale = 1.65;
        let x1 = 0.970_004_36 * scale;
        let y1 = -0.243_087_53 * scale;
        let vx3 = -0.932_407_37 * 0.78;
        let vy3 = -0.864_731_46 * 0.78;

        let bodies = vec![
            OrbitBody {
                pos: [x1, y1, 0.16],
                vel: [-0.5 * vx3, -0.5 * vy3, 0.12],
                mass: 1.05,
                radius: 0.21,
            },
            OrbitBody {
                pos: [-x1, -y1, -0.14],
                vel: [-0.5 * vx3, -0.5 * vy3, -0.10],
                mass: 0.96,
                radius: 0.19,
            },
            OrbitBody {
                pos: [0.0, 0.0, 0.02],
                vel: [vx3, vy3, -0.02],
                mass: 1.0,
                radius: 0.20,
            },
        ];
        let trails = bodies.iter().map(|b| vec![b.pos]).collect();
        Self {
            bodies,
            trails,
            g_const: 1.0,
            softening: 0.09,
            gamma: 0.0,
            time: 0.0,
        }
    }

    fn compute_accels(&self) -> Vec<[f64; 3]> {
        let n = self.bodies.len();
        let mut acc = vec![[0.0_f64; 3]; n];
        let eps2 = self.softening * self.softening;
        for i in 0..n {
            for j in (i + 1)..n {
                let dx = self.bodies[j].pos[0] - self.bodies[i].pos[0];
                let dy = self.bodies[j].pos[1] - self.bodies[i].pos[1];
                let dz = self.bodies[j].pos[2] - self.bodies[i].pos[2];
                let r2 = dx * dx + dy * dy + dz * dz + eps2;
                let inv_r3 = 1.0 / (r2 * r2.sqrt());
                let gi = self.g_const * self.bodies[j].mass * inv_r3;
                let gj = self.g_const * self.bodies[i].mass * inv_r3;
                acc[i][0] += dx * gi;
                acc[i][1] += dy * gi;
                acc[i][2] += dz * gi;
                acc[j][0] -= dx * gj;
                acc[j][1] -= dy * gj;
                acc[j][2] -= dz * gj;
            }
        }
        acc
    }

    pub fn total_energy(&self) -> f64 {
        let mut ke = 0.0;
        let mut pe = 0.0;
        let n = self.bodies.len();
        let eps2 = self.softening * self.softening;
        for i in 0..n {
            let b = self.bodies[i];
            ke += 0.5 * b.mass * (b.vel[0] * b.vel[0] + b.vel[1] * b.vel[1] + b.vel[2] * b.vel[2]);
            for j in (i + 1)..n {
                let o = self.bodies[j];
                let dx = o.pos[0] - b.pos[0];
                let dy = o.pos[1] - b.pos[1];
                let dz = o.pos[2] - b.pos[2];
                let r = (dx * dx + dy * dy + dz * dz + eps2).sqrt();
                pe -= self.g_const * b.mass * o.mass / r;
            }
        }
        ke + pe
    }

    pub fn step(&mut self, dt: f64) {
        let substeps = 4;
        let h = dt / (substeps as f64);
        let decay_half = (-self.gamma * 0.5 * h).exp();

        for _ in 0..substeps {
            let a0 = self.compute_accels();
            for (i, b) in self.bodies.iter_mut().enumerate() {
                b.vel[0] = (b.vel[0] + 0.5 * h * a0[i][0]) * decay_half;
                b.vel[1] = (b.vel[1] + 0.5 * h * a0[i][1]) * decay_half;
                b.vel[2] = (b.vel[2] + 0.5 * h * a0[i][2]) * decay_half;
                b.pos[0] += h * b.vel[0];
                b.pos[1] += h * b.vel[1];
                b.pos[2] += h * b.vel[2];
            }
            let a1 = self.compute_accels();
            for (i, b) in self.bodies.iter_mut().enumerate() {
                b.vel[0] = b.vel[0] * decay_half + 0.5 * h * a1[i][0];
                b.vel[1] = b.vel[1] * decay_half + 0.5 * h * a1[i][1];
                b.vel[2] = b.vel[2] * decay_half + 0.5 * h * a1[i][2];
            }
        }

        self.time += dt;
        for (i, b) in self.bodies.iter().enumerate() {
            self.trails[i].push(b.pos);
            if self.trails[i].len() > 260 {
                self.trails[i].remove(0);
            }
        }
    }
}
