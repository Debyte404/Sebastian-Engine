//! 4D Plane-Based Cayley–Klein Geometric Algebra (`Cl(4, 0, 1)`, `Cl(5, 0, 0)`, `Cl(4, 1, 0)`).
//!
//! Basis vectors:
//! - bit 0 (`0b00001`): `e0` (ideal / curvature basis, `e0² = σ ∈ {-1, 0, +1}`)
//! - bit 1 (`0b00010`): `e1` (`e1² = +1`)
//! - bit 2 (`0b00100`): `e2` (`e2² = +1`)
//! - bit 3 (`0b01000`): `e3` (`e3² = +1`)
//! - bit 4 (`0b10000`): `e4` (`e4² = +1`)
//!
//! Setting a single metric parameter `σ` flips the entire 4D universe:
//! - `σ =  0`: 4D Euclidean PGA `R(4,0,1)` (group `SE(4)`)
//! - `σ = +1`: 4D Elliptic / Spherical `R(5,0,0)` (group `SO(5)`)
//! - `σ = -1`: 4D Hyperbolic `R(4,1,0)` (group `SO+(4,1)`)

use core::ops::{Add, AddAssign, Neg, Sub, SubAssign};
use sebastian_scalar::Scalar;

pub const BLADE_COUNT: usize = 32;

// Basis bitmasks
pub const E0: usize = 1 << 0;
pub const E1: usize = 1 << 1;
pub const E2: usize = 1 << 2;
pub const E3: usize = 1 << 3;
pub const E4: usize = 1 << 4;

// Common 4-vector point basis blades
pub const E1234: usize = E1 | E2 | E3 | E4;
pub const E0234: usize = E0 | E2 | E3 | E4;
pub const E0134: usize = E0 | E1 | E3 | E4;
pub const E0124: usize = E0 | E1 | E2 | E4;
pub const E0123: usize = E0 | E1 | E2 | E3;

// Spatial rotation bivector planes (6 planes in 4D)
pub const E12: usize = E1 | E2;
pub const E13: usize = E1 | E3;
pub const E14: usize = E1 | E4;
pub const E23: usize = E2 | E3;
pub const E24: usize = E2 | E4;
pub const E34: usize = E3 | E4;

// Translation / boost bivector planes (4 directions in 4D)
pub const E01: usize = E0 | E1;
pub const E02: usize = E0 | E2;
pub const E03: usize = E0 | E3;
pub const E04: usize = E0 | E4;

/// Metric signature determining the constant curvature of 4D space.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Metric4 {
    /// `e0² = -1` → Hyperbolic 4-space `H⁴` (`Cl(4,1,0)`).
    Hyperbolic,
    /// `e0² = 0` → Euclidean 4-space `E⁴` (`Cl(4,0,1)`).
    Euclidean,
    /// `e0² = +1` → Spherical / Elliptic 4-space `S⁴` (`Cl(5,0,0)`).
    Spherical,
    /// Arbitrary continuous curvature `e0² = σ` for live morphing.
    Custom(f64),
}

impl Metric4 {
    #[inline]
    pub fn e0_sq<T: Scalar>(self) -> T {
        match self {
            Metric4::Hyperbolic => -T::one(),
            Metric4::Euclidean => T::zero(),
            Metric4::Spherical => T::one(),
            Metric4::Custom(s) => T::from_f64(s),
        }
    }
}

/// Computes the sign (`±1`) and resulting blade index for multiplying two basis blades
/// `a` and `b`, plus whether `e0²` is triggered.
#[inline]
pub const fn blade_mul_info(a: usize, b: usize) -> (usize, i32, bool) {
    let mut swaps = 0u32;
    let mut bit = 0usize;
    while bit < 5 {
        if (b >> bit) & 1 != 0 {
            swaps += (a >> (bit + 1)).count_ones();
        }
        bit += 1;
    }
    let sign = if swaps.is_multiple_of(2) { 1 } else { -1 };
    let triggers_e0_sq = (a & b & E0) != 0;
    (a ^ b, sign, triggers_e0_sq)
}

/// 32-component multivector in the 5-generator 4D Cayley–Klein Geometric Algebra.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MultiVector4<T: Scalar> {
    pub c: [T; BLADE_COUNT],
}

impl<T: Scalar> Default for MultiVector4<T> {
    fn default() -> Self {
        Self::zero()
    }
}

impl<T: Scalar> MultiVector4<T> {
    #[inline]
    pub fn zero() -> Self {
        Self {
            c: [T::zero(); BLADE_COUNT],
        }
    }

    #[inline]
    pub fn scalar(v: T) -> Self {
        let mut mv = Self::zero();
        mv.c[0] = v;
        mv
    }

    #[inline]
    pub fn basis(blade: usize, v: T) -> Self {
        let mut mv = Self::zero();
        mv.c[blade] = v;
        mv
    }

    /// Embeds a homogeneous finite 4D point `(x, y, z, w)` as a grade-4 element.
    #[inline]
    pub fn point(x: T, y: T, z: T, w: T) -> Self {
        let mut mv = Self::zero();
        mv.c[E1234] = T::one();
        mv.c[E0234] = x;
        mv.c[E0134] = -y;
        mv.c[E0124] = z;
        mv.c[E0123] = -w;
        mv
    }

    /// Extracts normalized affine coordinates `(x, y, z, w)` from a grade-4 point.
    #[inline]
    pub fn to_point_coords(self) -> [T; 4] {
        let w_h = self.c[E1234];
        let inv = T::one() / w_h;
        [
            self.c[E0234] * inv,
            -self.c[E0134] * inv,
            self.c[E0124] * inv,
            -self.c[E0123] * inv,
        ]
    }

    /// Plane hyperplane `a*x + b*y + c*z + d*w + dist = 0`.
    #[inline]
    pub fn hyperplane(a: T, b: T, c: T, d: T, dist: T) -> Self {
        let mut mv = Self::zero();
        mv.c[E1] = a;
        mv.c[E2] = b;
        mv.c[E3] = c;
        mv.c[E4] = d;
        mv.c[E0] = dist;
        mv
    }

    /// Geometric product `self * rhs` under the given Cayley–Klein metric `σ = e0²`.
    pub fn geom_mul(self, rhs: Self, sigma: T) -> Self {
        let mut out = Self::zero();
        for (i, &ai) in self.c.iter().enumerate() {
            if ai.may_be_zero() && ai.approx_f64() == 0.0 {
                continue;
            }
            for (j, &bj) in rhs.c.iter().enumerate() {
                if bj.may_be_zero() && bj.approx_f64() == 0.0 {
                    continue;
                }
                let (idx, sign, hit_e0) = blade_mul_info(i, j);
                let mut term = ai * bj;
                if hit_e0 {
                    term *= sigma;
                }
                if sign < 0 {
                    out.c[idx] -= term;
                } else {
                    out.c[idx] += term;
                }
            }
        }
        out
    }

    /// Outer (wedge / meet) product `self ∧ rhs`. Independent of the metric!
    pub fn wedge(self, rhs: Self) -> Self {
        let mut out = Self::zero();
        for (i, &ai) in self.c.iter().enumerate() {
            if ai.approx_f64() == 0.0 && ai.may_be_zero() {
                continue;
            }
            for (j, &bj) in rhs.c.iter().enumerate() {
                if (i & j) != 0 {
                    continue;
                }
                if bj.approx_f64() == 0.0 && bj.may_be_zero() {
                    continue;
                }
                let (idx, sign, _) = blade_mul_info(i, j);
                let term = ai * bj;
                if sign < 0 {
                    out.c[idx] -= term;
                } else {
                    out.c[idx] += term;
                }
            }
        }
        out
    }

    /// Reversion `X̃`: reverses order of basis vectors in each blade (`(-1)^(k(k-1)/2)`).
    pub fn reverse(self) -> Self {
        let mut out = Self::zero();
        for i in 0..BLADE_COUNT {
            let g = i.count_ones();
            let sign = ((g * g.saturating_sub(1)) / 2) % 2;
            out.c[i] = if sign == 1 { -self.c[i] } else { self.c[i] };
        }
        out
    }

    /// Grade involution `X̂`: flips odd grades.
    pub fn involute(self) -> Self {
        let mut out = Self::zero();
        for i in 0..BLADE_COUNT {
            out.c[i] = if i.count_ones() % 2 == 1 {
                -self.c[i]
            } else {
                self.c[i]
            };
        }
        out
    }

    /// Extracts only components of grade `g`.
    pub fn grade(self, g: u32) -> Self {
        let mut out = Self::zero();
        for i in 0..BLADE_COUNT {
            if i.count_ones() == g {
                out.c[i] = self.c[i];
            }
        }
        out
    }

    /// Computes `M * self * M̃` (the universal sandwich action for motors & reflections).
    pub fn sandwich(self, x: Self, sigma: T) -> Self {
        self.geom_mul(x, sigma).geom_mul(self.reverse(), sigma)
    }

    /// Euclidean / metric squared norm scalar `(self * self̃)[0]`.
    pub fn norm_sq(self, sigma: T) -> T {
        self.geom_mul(self.reverse(), sigma).c[0]
    }

    /// Normalizes the multivector so `norm_sq == 1` (when positive).
    pub fn normalized(self, sigma: T) -> Self {
        let n = self.norm_sq(sigma).sqrt();
        self.scale(T::one() / n)
    }

    pub fn scale(self, s: T) -> Self {
        let mut out = Self::zero();
        for i in 0..BLADE_COUNT {
            out.c[i] = self.c[i] * s;
        }
        out
    }

    /// Exponential `exp(B)` computed via a truncated Lie-series expansion (works for
    /// arbitrary 4D bivectors, including **double/isoclinic rotations** and curved-space
    /// hyperbolic/spherical translations under any `σ`).
    pub fn exp_series(self, sigma: T, terms: usize) -> Self {
        let mut result = Self::scalar(T::one());
        let mut power = Self::scalar(T::one());
        let mut fact = T::one();
        for k in 1..=terms {
            power = power.geom_mul(self, sigma);
            fact *= T::from_i64(k as i64);
            result += power.scale(T::one() / fact);
        }
        result
    }
}

impl<T: Scalar> Add for MultiVector4<T> {
    type Output = Self;
    fn add(self, rhs: Self) -> Self {
        let mut out = Self::zero();
        for i in 0..BLADE_COUNT {
            out.c[i] = self.c[i] + rhs.c[i];
        }
        out
    }
}

impl<T: Scalar> Sub for MultiVector4<T> {
    type Output = Self;
    fn sub(self, rhs: Self) -> Self {
        let mut out = Self::zero();
        for i in 0..BLADE_COUNT {
            out.c[i] = self.c[i] - rhs.c[i];
        }
        out
    }
}

impl<T: Scalar> Neg for MultiVector4<T> {
    type Output = Self;
    fn neg(self) -> Self {
        let mut out = Self::zero();
        for i in 0..BLADE_COUNT {
            out.c[i] = -self.c[i];
        }
        out
    }
}

impl<T: Scalar> AddAssign for MultiVector4<T> {
    fn add_assign(&mut self, rhs: Self) {
        *self = *self + rhs;
    }
}

impl<T: Scalar> SubAssign for MultiVector4<T> {
    fn sub_assign(&mut self, rhs: Self) {
        *self = *self - rhs;
    }
}

/// 4D rigid-body motor (even-grade spinor in `Cl⁺(4,0,1)`, `Cl⁺(5,0,0)`, or `Cl⁺(4,1,0)`).
///
/// Unifies 4 translations + 6 rotational planes (10 DOF total) without Euler angles,
/// dual quaternions, or 5×5 matrices.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Motor4<T: Scalar> {
    pub mv: MultiVector4<T>,
}

impl<T: Scalar> Motor4<T> {
    pub fn identity() -> Self {
        Self {
            mv: MultiVector4::scalar(T::one()),
        }
    }

    /// Creates a simple rotation motor in one of the 6 coordinate 2-planes (e.g. `E12`, `E34`).
    pub fn plane_rotation(plane: usize, angle: T) -> Self {
        let half = angle / T::two();
        let (s, c) = half.sin_cos();
        let mut mv = MultiVector4::scalar(c);
        mv.c[plane] = -s;
        Self { mv }
    }

    /// Creates a **double / isoclinic rotation** spinning simultaneously in two orthogonal
    /// planes `(plane_a, plane_b)` (impossible in 3D!).
    ///
    /// Example: `(E12, E34)` with `angle_a == angle_b` is a true Clifford/isoclinic rotation
    /// where every point moves on a great circle of `S³`.
    pub fn double_rotation(
        plane_a: usize,
        angle_a: T,
        plane_b: usize,
        angle_b: T,
        sigma: T,
    ) -> Self {
        let ra = Self::plane_rotation(plane_a, angle_a);
        let rb = Self::plane_rotation(plane_b, angle_b);
        ra.compose(rb, sigma)
    }

    /// Creates a translation motor in Euclidean (`σ=0`), Spherical (`σ=+1`), or Hyperbolic
    /// (`σ=-1`) 4D space along `(dx, dy, dz, dw)`.
    pub fn translation(dx: T, dy: T, dz: T, dw: T, sigma: T) -> Self {
        let half = T::one() / T::two();
        let mut b = MultiVector4::zero();
        b.c[E01] = dx * half;
        b.c[E02] = dy * half;
        b.c[E03] = dz * half;
        b.c[E04] = dw * half;
        Self {
            mv: b.exp_series(sigma, 20),
        }
    }

    /// Builds a motor from a general bivector twist/angular velocity `exp(0.5 * B)`.
    pub fn from_bivector(b: MultiVector4<T>, sigma: T) -> Self {
        Self {
            mv: b.scale(T::one() / T::two()).exp_series(sigma, 20),
        }
    }

    /// Composes two motors: apply `rhs` first, then `self`.
    pub fn compose(self, rhs: Self, sigma: T) -> Self {
        Self {
            mv: self.mv.geom_mul(rhs.mv, sigma),
        }
    }

    /// Applies the motor to a multivector (point, line, plane, or bivector).
    pub fn transform(self, x: MultiVector4<T>, sigma: T) -> MultiVector4<T> {
        self.mv.sandwich(x, sigma)
    }

    /// Transforms an affine 4D point `(x, y, z, w)` and returns the transformed coordinates.
    pub fn transform_point(self, p: [T; 4], sigma: T) -> [T; 4] {
        let gp = MultiVector4::point(p[0], p[1], p[2], p[3]);
        self.transform(gp, sigma).to_point_coords()
    }

    /// Projects the motor back onto the Lie group manifold (`norm_sq == 1`).
    pub fn normalized(self, sigma: T) -> Self {
        Self {
            mv: self.mv.normalized(sigma),
        }
    }
}

/// 4D angular velocity / twist stored as a pure grade-2 bivector (6 rotation planes + 4 translation planes).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bivector4<T: Scalar> {
    /// Rotation rates in `[E12, E13, E14, E23, E24, E34]`.
    pub rot: [T; 6],
    /// Linear / boost velocities in `[E01, E02, E03, E04]`.
    pub trans: [T; 4],
}

/// Canonical ordering of the 6 rotational 2-planes in 4D (`so(4)` basis).
pub const ROT_PLANES: [usize; 6] = [E12, E13, E14, E23, E24, E34];

impl<T: Scalar> Bivector4<T> {
    pub fn zero() -> Self {
        Self {
            rot: [T::zero(); 6],
            trans: [T::zero(); 4],
        }
    }

    pub fn to_multivector(self) -> MultiVector4<T> {
        let mut mv = MultiVector4::zero();
        for (k, &plane) in ROT_PLANES.iter().enumerate() {
            mv.c[plane] = -self.rot[k];
        }
        mv.c[E01] = self.trans[0];
        mv.c[E02] = self.trans[1];
        mv.c[E03] = self.trans[2];
        mv.c[E04] = self.trans[3];
        mv
    }

    /// Extracts the 6 spatial rotation components `[E12, E13, E14, E23, E24, E34]` from a
    /// multivector written in the `-rot[k] * plane` convention.
    pub fn rot_from_multivector(mv: MultiVector4<T>) -> [T; 6] {
        let mut out = [T::zero(); 6];
        for (k, &plane) in ROT_PLANES.iter().enumerate() {
            out[k] = -mv.c[plane];
        }
        out
    }

    /// Builds a pure spatial `so(4)` multivector `B(r) = -Σ r_k * plane_k`.
    pub fn rot_to_multivector(rot: [T; 6]) -> MultiVector4<T> {
        let mut mv = MultiVector4::zero();
        for (k, &plane) in ROT_PLANES.iter().enumerate() {
            mv.c[plane] = -rot[k];
        }
        mv
    }
}

/// Principal 4D rigid-body inertia tensor over the 6 rotational 2-planes of `so(4)`.
///
/// Given principal mass second moments `λ = [∫ρx₁²dV, ∫ρx₂²dV, ∫ρx₃²dV, ∫ρx₄²dV]`,
/// the inertia component in plane `(i, j)` is `I_ij = λ_i + λ_j`, relating angular
/// velocity bivector `Ω` to angular momentum bivector `M` via `M_ij = I_ij * Ω_ij`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Inertia4<T: Scalar> {
    /// Principal second mass moments `[λ₁, λ₂, λ₃, λ₄]`.
    pub lambda: [T; 4],
}

impl<T: Scalar> Inertia4<T> {
    pub fn new(lambda: [T; 4]) -> Self {
        Self { lambda }
    }

    /// Uniform 4D hypercube (tesseract) of `mass` and `half_extent`: `λ_i = m * a² / 3`.
    pub fn tesseract(mass: T, half_extent: T) -> Self {
        let l = mass * half_extent * half_extent / T::from_i64(3);
        Self { lambda: [l; 4] }
    }

    /// Diagonal inertia components in `[E12, E13, E14, E23, E24, E34]` order.
    #[inline]
    pub fn plane_moments(&self) -> [T; 6] {
        let l = self.lambda;
        [
            l[0] + l[1],
            l[0] + l[2],
            l[0] + l[3],
            l[1] + l[2],
            l[1] + l[3],
            l[2] + l[3],
        ]
    }

    /// Maps body angular velocity bivector `Ω` to body angular momentum bivector `M = I Ω`.
    #[inline]
    pub fn angular_momentum(&self, omega: [T; 6]) -> [T; 6] {
        let im = self.plane_moments();
        let mut m = [T::zero(); 6];
        for i in 0..6 {
            m[i] = im[i] * omega[i];
        }
        m
    }

    /// Maps body angular momentum bivector `M` to body angular velocity bivector `Ω = I⁻¹ M`.
    #[inline]
    pub fn angular_velocity(&self, momentum: [T; 6]) -> [T; 6] {
        let im = self.plane_moments();
        let mut w = [T::zero(); 6];
        for i in 0..6 {
            w[i] = momentum[i] / im[i];
        }
        w
    }

    /// Rotational kinetic energy `T = 1/2 Σ_{i<j} M_ij Ω_ij`.
    #[inline]
    pub fn kinetic_energy(&self, momentum: [T; 6]) -> T {
        let w = self.angular_velocity(momentum);
        let mut sum = T::zero();
        for i in 0..6 {
            sum += momentum[i] * w[i];
        }
        sum / T::two()
    }
}

/// First quadratic Casimir of `so(4)`: total squared angular momentum `C₁ = Σ M_ij²`.
pub fn casimir_norm_sq<T: Scalar>(m: [T; 6]) -> T {
    let mut sum = T::zero();
    for &x in &m {
        sum += x * x;
    }
    sum
}

/// Second quadratic Casimir of `so(4)` (the 4D Pfaffian / helicity invariant,
/// impossible in 3D!): `C₂ = M₁₂ M₃₄ - M₁₃ M₂₄ + M₁₄ M₂₃`.
pub fn casimir_pfaffian<T: Scalar>(m: [T; 6]) -> T {
    m[0] * m[5] - m[1] * m[4] + m[2] * m[3]
}

/// Exact **Casimir-preserving Lie–Poisson midpoint step** for a free 4D rigid body
/// obeying the Euler–Arnold equation `Ṁ = [M, Ω]` on `so(4)` (Frahm 1874 / Manakov 1976).
///
/// Updates `(motor, body_momentum)` by pure `SO(4)` rotor conjugation:
/// - `M_{k+1} = ΔR̃ · M_k · ΔR`
/// - `R_{k+1} = R_k · ΔR`
///
/// This guarantees **machine-precision conservation** of:
/// 1. World-frame angular momentum bivector `L_world = R M R̃`
/// 2. Casimir 1: `||M||²`
/// 3. Casimir 2: Pfaffian `M₁₂ M₃₄ - M₁₃ M₂₄ + M₁₄ M₂₃`
///
/// while bounding rotational kinetic energy with second-order symmetric accuracy.
pub fn euler_arnold_step<T: Scalar>(
    motor: Motor4<T>,
    body_momentum: [T; 6],
    inertia: &Inertia4<T>,
    h: T,
    sigma: T,
) -> (Motor4<T>, [T; 6]) {
    let m_mv = Bivector4::rot_to_multivector(body_momentum);
    let half = T::one() / T::two();
    let quarter = half * half;

    // Implicit midpoint fixed-point iteration for symmetric energy behavior.
    let mut omega = inertia.angular_velocity(body_momentum);
    for _ in 0..5 {
        let half_b = Bivector4::rot_to_multivector(omega).scale(h * quarter);
        let r_half = half_b.exp_series(sigma, 16);
        let m_mid_mv = r_half.reverse().sandwich(m_mv, sigma);
        let m_mid = Bivector4::rot_from_multivector(m_mid_mv);
        omega = inertia.angular_velocity(m_mid);
    }

    let step_b = Bivector4::rot_to_multivector(omega).scale(h * half);
    let delta_r = Motor4 {
        mv: step_b.exp_series(sigma, 18),
    }
    .normalized(sigma);

    // Body angular momentum evolves on the coadjoint orbit by inverse conjugation.
    let next_m_mv = delta_r.mv.reverse().sandwich(m_mv, sigma);
    let next_m = Bivector4::rot_from_multivector(next_m_mv);

    // Body-frame orientation advances by right multiplication: R_{k+1} = R_k * ΔR.
    let next_motor = motor.compose(delta_r, sigma).normalized(sigma);
    (next_motor, next_m)
}

/// Computes the world-frame 4D angular momentum bivector `L_world = R · M_body · R̃`.
pub fn world_angular_momentum<T: Scalar>(
    motor: Motor4<T>,
    body_momentum: [T; 6],
    sigma: T,
) -> [T; 6] {
    let m_mv = Bivector4::rot_to_multivector(body_momentum);
    let lw_mv = motor.mv.sandwich(m_mv, sigma);
    Bivector4::rot_from_multivector(lw_mv)
}
