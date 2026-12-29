//! Water particle fluid simulation (Smoothed Particle Hydrodynamics — SPH).
//!
//! Simulates liquid balls pouring down an angled chute into a glass tank around
//! a central brass deflector pillar using Poly6 density estimation, Spiky pressure
//! gradients, artificial viscosity, and damped boundary restitution.

use core::f64::consts::PI;

#[derive(Clone, Copy, Debug)]
pub struct FluidParticle {
    pub pos: [f64; 3],
    pub vel: [f64; 3],
    pub density: f64,
    pub pressure: f64,
}

#[derive(Clone, Debug)]
pub struct WaterSim {
    pub particles: Vec<FluidParticle>,
    /// Tank half-extents `(hx, hz)` and height `top_y` (floor at `y = 0`).
    pub tank_half: [f64; 2],
    pub smoothing_radius: f64,
    pub rest_density: f64,
    pub gas_stiffness: f64,
    pub viscosity: f64,
    pub gravity: f64,
    pub particle_radius: f64,
    /// Central cylindrical obstacle `(cx, cz, radius)`.
    pub pillar: [f64; 3],
    pub time: f64,
}

impl WaterSim {
    pub fn new_default() -> Self {
        let mut particles = Vec::new();
        // Elevated dam-break block on the left side of the glass tank so it crashes dramatically!
        let nx = 5;
        let ny = 9;
        let nz = 5;
        let sp = 0.245;
        for ix in 0..nx {
            for iy in 0..ny {
                for iz in 0..nz {
                    let jitter_x = (((ix * 7 + iy * 13 + iz * 19) % 11) as f64 - 5.0) * 0.006;
                    let jitter_z = (((ix * 11 + iy * 5 + iz * 17) % 11) as f64 - 5.0) * 0.006;
                    particles.push(FluidParticle {
                        pos: [
                            -1.45 + (ix as f64) * sp + jitter_x,
                            0.35 + (iy as f64) * sp,
                            -0.48 + (iz as f64) * sp + jitter_z,
                        ],
                        vel: [0.65, 0.0, 0.0],
                        density: 1.0,
                        pressure: 0.0,
                    });
                }
            }
        }

        Self {
            particles,
            tank_half: [1.95, 0.92],
            smoothing_radius: 0.44,
            rest_density: 28.0,
            gas_stiffness: 1.85,
            viscosity: 0.28,
            gravity: -12.0,
            particle_radius: 0.135,
            pillar: [0.42, 0.0, 0.34],
            time: 0.0,
        }
    }

    pub fn avg_speed(&self) -> f64 {
        if self.particles.is_empty() {
            return 0.0;
        }
        let sum: f64 = self
            .particles
            .iter()
            .map(|p| (p.vel[0] * p.vel[0] + p.vel[1] * p.vel[1] + p.vel[2] * p.vel[2]).sqrt())
            .sum();
        sum / (self.particles.len() as f64)
    }

    pub fn step(&mut self, dt: f64) {
        let substeps = 2;
        let step_h = dt / (substeps as f64);
        let h = self.smoothing_radius;
        let h2 = h * h;
        let poly6 = 315.0 / (64.0 * PI * h.powi(9));
        let spiky_grad = -45.0 / (PI * h.powi(6));
        let visc_lap = 45.0 / (PI * h.powi(6));

        for _ in 0..substeps {
            let n = self.particles.len();
            // 1. Densities & pressures.
            for i in 0..n {
                let pi = self.particles[i].pos;
                let mut rho = 0.0;
                for p_j in &self.particles {
                    let pj = p_j.pos;
                    let dx = pi[0] - pj[0];
                    let dy = pi[1] - pj[1];
                    let dz = pi[2] - pj[2];
                    let r2 = dx * dx + dy * dy + dz * dz;
                    if r2 < h2 {
                        let c = h2 - r2;
                        rho += poly6 * c * c * c;
                    }
                }
                let rho_clamped = rho.max(1.0);
                self.particles[i].density = rho_clamped;
                self.particles[i].pressure =
                    self.gas_stiffness * (rho_clamped - self.rest_density).max(-2.0);
            }

            // 2. Pressure + viscosity + gravity forces.
            let mut forces = vec![[0.0_f64; 3]; n];
            for i in 0..n {
                let pi = self.particles[i];
                let mut f_press = [0.0_f64; 3];
                let mut f_visc = [0.0_f64; 3];
                for j in 0..n {
                    if i == j {
                        continue;
                    }
                    let pj = self.particles[j];
                    let dx = pi.pos[0] - pj.pos[0];
                    let dy = pi.pos[1] - pj.pos[1];
                    let dz = pi.pos[2] - pj.pos[2];
                    let r2 = dx * dx + dy * dy + dz * dz;
                    if r2 < h2 && r2 > 1e-8 {
                        let r = r2.sqrt();
                        let inv_r = 1.0 / r;
                        let h_r = h - r;
                        let p_avg = 0.5 * (pi.pressure + pj.pressure) / pj.density;
                        let p_term = -p_avg * spiky_grad * h_r * h_r * inv_r;
                        f_press[0] += dx * p_term;
                        f_press[1] += dy * p_term;
                        f_press[2] += dz * p_term;

                        let v_term = self.viscosity * visc_lap * h_r / pj.density;
                        f_visc[0] += (pj.vel[0] - pi.vel[0]) * v_term;
                        f_visc[1] += (pj.vel[1] - pi.vel[1]) * v_term;
                        f_visc[2] += (pj.vel[2] - pi.vel[2]) * v_term;
                    }
                }
                let inv_rho = 1.0 / pi.density;
                forces[i] = [
                    (f_press[0] + f_visc[0]) * inv_rho * 0.22,
                    self.gravity + (f_press[1] + f_visc[1]) * inv_rho * 0.22,
                    (f_press[2] + f_visc[2]) * inv_rho * 0.22,
                ];
            }

            // 3. Symplectic integration + crisp particle separation + tank & pillar boundaries.
            let min_sep = self.particle_radius * 1.48;
            let [hx, hz] = self.tank_half;
            let r_pad = self.particle_radius;
            for (i, p) in self.particles.iter_mut().enumerate() {
                p.vel[0] = (p.vel[0] + forces[i][0] * step_h).clamp(-10.0, 10.0);
                p.vel[1] = (p.vel[1] + forces[i][1] * step_h).clamp(-10.0, 10.0);
                p.vel[2] = (p.vel[2] + forces[i][2] * step_h).clamp(-10.0, 10.0);
                p.pos[0] += p.vel[0] * step_h;
                p.pos[1] += p.vel[1] * step_h;
                p.pos[2] += p.vel[2] * step_h;

                // Floor & walls.
                if p.pos[1] < r_pad {
                    p.pos[1] = r_pad;
                    if p.vel[1] < 0.0 {
                        p.vel[1] *= -0.32;
                    }
                    p.vel[0] *= 0.96;
                    p.vel[2] *= 0.96;
                }
                if p.pos[0] < -hx + r_pad {
                    p.pos[0] = -hx + r_pad;
                    if p.vel[0] < 0.0 {
                        p.vel[0] *= -0.38;
                    }
                } else if p.pos[0] > hx - r_pad {
                    p.pos[0] = hx - r_pad;
                    if p.vel[0] > 0.0 {
                        p.vel[0] *= -0.38;
                    }
                }
                if p.pos[2] < -hz + r_pad {
                    p.pos[2] = -hz + r_pad;
                    if p.vel[2] < 0.0 {
                        p.vel[2] *= -0.38;
                    }
                } else if p.pos[2] > hz - r_pad {
                    p.pos[2] = hz - r_pad;
                    if p.vel[2] > 0.0 {
                        p.vel[2] *= -0.38;
                    }
                }

                // Cylindrical brass deflector pillar inside tank.
                let pdx = p.pos[0] - self.pillar[0];
                let pdz = p.pos[2] - self.pillar[1];
                let pr_lim = self.pillar[2] + r_pad;
                let pd2 = pdx * pdx + pdz * pdz;
                if pd2 < pr_lim * pr_lim && p.pos[1] < 1.35 {
                    let pd = pd2.sqrt().max(1e-6);
                    let nx = pdx / pd;
                    let nz = pdz / pd;
                    p.pos[0] = self.pillar[0] + nx * pr_lim;
                    p.pos[2] = self.pillar[1] + nz * pr_lim;
                    let vn = p.vel[0] * nx + p.vel[2] * nz;
                    if vn < 0.0 {
                        p.vel[0] -= 1.35 * vn * nx;
                        p.vel[2] -= 1.35 * vn * nz;
                    }
                }
            }

            // Light pairwise core separation so liquid balls pack without collapsing.
            for i in 0..n {
                for j in (i + 1)..n {
                    let dx = self.particles[j].pos[0] - self.particles[i].pos[0];
                    let dy = self.particles[j].pos[1] - self.particles[i].pos[1];
                    let dz = self.particles[j].pos[2] - self.particles[i].pos[2];
                    let d2 = dx * dx + dy * dy + dz * dz;
                    if d2 < min_sep * min_sep && d2 > 1e-8 {
                        let d = d2.sqrt();
                        let push = 0.25 * (min_sep - d) / d;
                        self.particles[i].pos[0] -= dx * push;
                        self.particles[i].pos[1] -= dy * push;
                        self.particles[i].pos[2] -= dz * push;
                        self.particles[j].pos[0] += dx * push;
                        self.particles[j].pos[1] += dy * push;
                        self.particles[j].pos[2] += dz * push;
                    }
                }
            }
        }
        self.time += dt;
    }
}
