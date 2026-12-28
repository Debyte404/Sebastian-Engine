use core::fmt::Debug;
use core::ops::{Add, AddAssign, Div, DivAssign, Mul, MulAssign, Neg, Sub, SubAssign};

/// Basic algebraic field operations required by multivectors and linear algebra.
pub trait Field:
    Copy
    + Debug
    + PartialEq
    + Add<Output = Self>
    + Sub<Output = Self>
    + Mul<Output = Self>
    + Div<Output = Self>
    + Neg<Output = Self>
    + AddAssign
    + SubAssign
    + MulAssign
    + DivAssign
{
    fn zero() -> Self;
    fn one() -> Self;
    fn two() -> Self {
        Self::one() + Self::one()
    }
    fn from_i64(v: i64) -> Self;
}

/// Real-like scalar abstraction supporting elementary functions and conservative
/// sign queries (essential for [`crate::Interval`] uncertainty detection).
pub trait Scalar: Field {
    fn from_f64(v: f64) -> Self;
    fn approx_f64(self) -> f64;

    fn abs(self) -> Self;
    fn sqrt(self) -> Self;
    fn sin(self) -> Self;
    fn cos(self) -> Self;
    fn acos(self) -> Self;
    fn sinh(self) -> Self;
    fn cosh(self) -> Self;
    fn exp(self) -> Self;
    fn ln(self) -> Self;

    fn sin_cos(self) -> (Self, Self) {
        (self.sin(), self.cos())
    }

    fn sinh_cosh(self) -> (Self, Self) {
        (self.sinh(), self.cosh())
    }

    fn is_certainly_positive(self) -> bool;
    fn is_certainly_negative(self) -> bool;
    fn may_be_zero(self) -> bool;

    fn is_finite_val(self) -> bool {
        self.approx_f64().is_finite()
    }

    /// Clamps a cosine value into `[-1, 1]` before `acos`.
    fn clamp_unit(self) -> Self {
        let v = self.approx_f64();
        if v > 1.0 {
            Self::one()
        } else if v < -1.0 {
            -Self::one()
        } else {
            self
        }
    }
}

impl Field for f64 {
    #[inline]
    fn zero() -> Self {
        0.0
    }

    #[inline]
    fn one() -> Self {
        1.0
    }

    #[inline]
    fn from_i64(v: i64) -> Self {
        v as f64
    }
}

impl Scalar for f64 {
    #[inline]
    fn from_f64(v: f64) -> Self {
        v
    }

    #[inline]
    fn approx_f64(self) -> f64 {
        self
    }

    #[inline]
    fn abs(self) -> Self {
        f64::abs(self)
    }

    #[inline]
    fn sqrt(self) -> Self {
        f64::sqrt(self)
    }

    #[inline]
    fn sin(self) -> Self {
        f64::sin(self)
    }

    #[inline]
    fn cos(self) -> Self {
        f64::cos(self)
    }

    #[inline]
    fn acos(self) -> Self {
        f64::acos(self)
    }

    #[inline]
    fn sinh(self) -> Self {
        f64::sinh(self)
    }

    #[inline]
    fn cosh(self) -> Self {
        f64::cosh(self)
    }

    #[inline]
    fn exp(self) -> Self {
        f64::exp(self)
    }

    #[inline]
    fn ln(self) -> Self {
        f64::ln(self)
    }

    #[inline]
    fn sin_cos(self) -> (Self, Self) {
        f64::sin_cos(self)
    }

    #[inline]
    fn is_certainly_positive(self) -> bool {
        self > 0.0
    }

    #[inline]
    fn is_certainly_negative(self) -> bool {
        self < 0.0
    }

    #[inline]
    fn may_be_zero(self) -> bool {
        self == 0.0
    }

    #[inline]
    fn is_finite_val(self) -> bool {
        self.is_finite()
    }
}
