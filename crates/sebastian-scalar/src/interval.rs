use core::f64::consts::{FRAC_PI_2, PI, TAU};
use core::fmt;
use core::ops::{Add, AddAssign, Div, DivAssign, Mul, MulAssign, Neg, Sub, SubAssign};

use crate::traits::{Field, Scalar};

/// Conservative closed interval `[lo, hi]` with outward rounding via `next_down`/`next_up`.
///
/// Transcendental functions add a small conservative ULPs margin (2 ULPs via repeated
/// `next_down`/`next_up`) so rounded IEEE libm results remain enclosed in practice without
/// requiring platform-specific FPU rounding mode changes (`unsafe`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Interval {
    pub lo: f64,
    pub hi: f64,
}

#[inline]
fn down(x: f64) -> f64 {
    if x.is_nan() { x } else { x.next_down() }
}

#[inline]
fn up(x: f64) -> f64 {
    if x.is_nan() { x } else { x.next_up() }
}

#[inline]
fn down2(x: f64) -> f64 {
    down(down(x))
}

#[inline]
fn up2(x: f64) -> f64 {
    up(up(x))
}

impl Interval {
    #[inline]
    pub const fn new(lo: f64, hi: f64) -> Self {
        Self { lo, hi }
    }

    #[inline]
    pub const fn exact(v: f64) -> Self {
        Self { lo: v, hi: v }
    }

    /// Creates an interval `[v - eps, v + eps]`.
    #[inline]
    pub fn around(v: f64, eps: f64) -> Self {
        let e = eps.abs();
        Self {
            lo: down(v - e),
            hi: up(v + e),
        }
    }

    #[inline]
    pub fn hull(self, other: Self) -> Self {
        Self {
            lo: self.lo.min(other.lo),
            hi: self.hi.max(other.hi),
        }
    }

    #[inline]
    pub fn midpoint(self) -> f64 {
        0.5 * (self.lo + self.hi)
    }

    #[inline]
    pub fn width(self) -> f64 {
        self.hi - self.lo
    }

    #[inline]
    pub fn contains(self, x: f64) -> bool {
        self.lo <= x && x <= self.hi
    }

    #[inline]
    pub fn contains_interval(self, other: Self) -> bool {
        self.lo <= other.lo && other.hi <= self.hi
    }

    #[inline]
    pub fn overlaps(self, other: Self) -> bool {
        self.lo <= other.hi && other.lo <= self.hi
    }

    #[inline]
    pub fn is_valid(self) -> bool {
        !self.lo.is_nan() && !self.hi.is_nan() && self.lo <= self.hi
    }

    #[inline]
    pub fn is_empty_or_invalid(self) -> bool {
        !self.is_valid()
    }
}

impl fmt::Display for Interval {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{:.6e}, {:.6e}]", self.lo, self.hi)
    }
}

impl Add for Interval {
    type Output = Self;
    #[inline]
    fn add(self, rhs: Self) -> Self {
        Self {
            lo: down(self.lo + rhs.lo),
            hi: up(self.hi + rhs.hi),
        }
    }
}

impl Sub for Interval {
    type Output = Self;
    #[inline]
    fn sub(self, rhs: Self) -> Self {
        Self {
            lo: down(self.lo - rhs.hi),
            hi: up(self.hi - rhs.lo),
        }
    }
}

impl Mul for Interval {
    type Output = Self;
    #[inline]
    fn mul(self, rhs: Self) -> Self {
        let p1 = self.lo * rhs.lo;
        let p2 = self.lo * rhs.hi;
        let p3 = self.hi * rhs.lo;
        let p4 = self.hi * rhs.hi;
        let lo = p1.min(p2).min(p3).min(p4);
        let hi = p1.max(p2).max(p3).max(p4);
        Self {
            lo: down(lo),
            hi: up(hi),
        }
    }
}

impl Div for Interval {
    type Output = Self;
    #[inline]
    fn div(self, rhs: Self) -> Self {
        if rhs.lo <= 0.0 && rhs.hi >= 0.0 {
            return Self {
                lo: f64::NEG_INFINITY,
                hi: f64::INFINITY,
            };
        }
        let inv = Self {
            lo: down(1.0 / rhs.hi),
            hi: up(1.0 / rhs.lo),
        };
        self * inv
    }
}

impl Neg for Interval {
    type Output = Self;
    #[inline]
    fn neg(self) -> Self {
        Self {
            lo: -self.hi,
            hi: -self.lo,
        }
    }
}

impl AddAssign for Interval {
    #[inline]
    fn add_assign(&mut self, rhs: Self) {
        *self = *self + rhs;
    }
}

impl SubAssign for Interval {
    #[inline]
    fn sub_assign(&mut self, rhs: Self) {
        *self = *self - rhs;
    }
}

impl MulAssign for Interval {
    #[inline]
    fn mul_assign(&mut self, rhs: Self) {
        *self = *self * rhs;
    }
}

impl DivAssign for Interval {
    #[inline]
    fn div_assign(&mut self, rhs: Self) {
        *self = *self / rhs;
    }
}

impl Field for Interval {
    #[inline]
    fn zero() -> Self {
        Self::exact(0.0)
    }

    #[inline]
    fn one() -> Self {
        Self::exact(1.0)
    }

    #[inline]
    fn from_i64(v: i64) -> Self {
        Self::exact(v as f64)
    }
}

impl Scalar for Interval {
    #[inline]
    fn from_f64(v: f64) -> Self {
        Self::exact(v)
    }

    #[inline]
    fn approx_f64(self) -> f64 {
        self.midpoint()
    }

    #[inline]
    fn abs(self) -> Self {
        if self.lo >= 0.0 {
            self
        } else if self.hi <= 0.0 {
            -self
        } else {
            Self {
                lo: 0.0,
                hi: self.lo.abs().max(self.hi.abs()),
            }
        }
    }

    #[inline]
    fn sqrt(self) -> Self {
        if self.hi < 0.0 {
            return Self {
                lo: f64::NAN,
                hi: f64::NAN,
            };
        }
        let lo = if self.lo <= 0.0 {
            0.0
        } else {
            down(self.lo.sqrt())
        };
        let hi = up(self.hi.sqrt());
        Self { lo, hi }
    }

    fn sin(self) -> Self {
        if self.width() >= TAU {
            return Self::new(-1.0, 1.0);
        }
        let s1 = self.lo.sin();
        let s2 = self.hi.sin();
        let mut lo = down2(s1.min(s2));
        let mut hi = up2(s1.max(s2));

        // Check if interval crosses pi/2 + 2k*pi (maximum +1)
        let k_max = ((self.hi - FRAC_PI_2) / TAU).floor();
        let peak = FRAC_PI_2 + k_max * TAU;
        if peak >= self.lo && peak <= self.hi {
            hi = 1.0;
        }
        // Check if interval crosses -pi/2 + 2k*pi (minimum -1)
        let k_min = ((self.hi + FRAC_PI_2) / TAU).floor();
        let trough = -FRAC_PI_2 + k_min * TAU;
        if trough >= self.lo && trough <= self.hi {
            lo = -1.0;
        }
        Self {
            lo: lo.max(-1.0),
            hi: hi.min(1.0),
        }
    }

    fn cos(self) -> Self {
        if self.width() >= TAU {
            return Self::new(-1.0, 1.0);
        }
        let c1 = self.lo.cos();
        let c2 = self.hi.cos();
        let mut lo = down2(c1.min(c2));
        let mut hi = up2(c1.max(c2));

        // Check if interval crosses 2k*pi (maximum +1)
        let k_max = (self.hi / TAU).floor();
        let peak = k_max * TAU;
        if peak >= self.lo && peak <= self.hi {
            hi = 1.0;
        }
        // Check if interval crosses pi + 2k*pi (minimum -1)
        let k_min = ((self.hi - PI) / TAU).floor();
        let trough = PI + k_min * TAU;
        if trough >= self.lo && trough <= self.hi {
            lo = -1.0;
        }
        Self {
            lo: lo.max(-1.0),
            hi: hi.min(1.0),
        }
    }

    fn acos(self) -> Self {
        if self.hi < -1.0 || self.lo > 1.0 {
            return Self {
                lo: f64::NAN,
                hi: f64::NAN,
            };
        }
        let lo_arg = self.lo.clamp(-1.0, 1.0);
        let hi_arg = self.hi.clamp(-1.0, 1.0);
        // acos is strictly decreasing
        Self {
            lo: down2(hi_arg.acos()).max(0.0),
            hi: up2(lo_arg.acos()).min(PI),
        }
    }

    fn sinh(self) -> Self {
        Self {
            lo: down2(self.lo.sinh()),
            hi: up2(self.hi.sinh()),
        }
    }

    fn cosh(self) -> Self {
        if self.lo >= 0.0 {
            Self {
                lo: down2(self.lo.cosh()).max(1.0),
                hi: up2(self.hi.cosh()),
            }
        } else if self.hi <= 0.0 {
            Self {
                lo: down2(self.hi.cosh()).max(1.0),
                hi: up2(self.lo.cosh()),
            }
        } else {
            Self {
                lo: 1.0,
                hi: up2(self.lo.cosh().max(self.hi.cosh())),
            }
        }
    }

    fn exp(self) -> Self {
        Self {
            lo: down2(self.lo.exp()).max(0.0),
            hi: up2(self.hi.exp()),
        }
    }

    fn ln(self) -> Self {
        if self.hi <= 0.0 {
            return Self {
                lo: f64::NAN,
                hi: f64::NAN,
            };
        }
        let lo = if self.lo <= 0.0 {
            f64::NEG_INFINITY
        } else {
            down2(self.lo.ln())
        };
        Self {
            lo,
            hi: up2(self.hi.ln()),
        }
    }

    #[inline]
    fn is_certainly_positive(self) -> bool {
        self.is_valid() && self.lo > 0.0
    }

    #[inline]
    fn is_certainly_negative(self) -> bool {
        self.is_valid() && self.hi < 0.0
    }

    #[inline]
    fn may_be_zero(self) -> bool {
        self.is_valid() && self.lo <= 0.0 && self.hi >= 0.0
    }

    #[inline]
    fn is_finite_val(self) -> bool {
        self.lo.is_finite() && self.hi.is_finite()
    }

    #[inline]
    fn clamp_unit(self) -> Self {
        Self {
            lo: self.lo.clamp(-1.0, 1.0),
            hi: self.hi.clamp(-1.0, 1.0),
        }
    }
}
