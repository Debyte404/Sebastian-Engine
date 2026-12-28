use core::ops::{Add, AddAssign, Div, DivAssign, Mul, MulAssign, Neg, Sub, SubAssign};

use crate::traits::{Field, Scalar};

/// First-order dual number `val + deriv * ε` with `ε² = 0`.
///
/// Gives exact forward-mode automatic differentiation without heap allocation
/// or autograd tapes — used directly for Regge action gradients and Herglotz
/// variational residuals.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Dual<T: Scalar> {
    pub val: T,
    pub deriv: T,
}

impl<T: Scalar> Dual<T> {
    #[inline]
    pub fn constant(val: T) -> Self {
        Self {
            val,
            deriv: T::zero(),
        }
    }

    #[inline]
    pub fn variable(val: T) -> Self {
        Self {
            val,
            deriv: T::one(),
        }
    }
}

impl<T: Scalar> Add for Dual<T> {
    type Output = Self;
    #[inline]
    fn add(self, rhs: Self) -> Self {
        Self {
            val: self.val + rhs.val,
            deriv: self.deriv + rhs.deriv,
        }
    }
}

impl<T: Scalar> Sub for Dual<T> {
    type Output = Self;
    #[inline]
    fn sub(self, rhs: Self) -> Self {
        Self {
            val: self.val - rhs.val,
            deriv: self.deriv - rhs.deriv,
        }
    }
}

impl<T: Scalar> Mul for Dual<T> {
    type Output = Self;
    #[inline]
    fn mul(self, rhs: Self) -> Self {
        Self {
            val: self.val * rhs.val,
            deriv: self.deriv * rhs.val + self.val * rhs.deriv,
        }
    }
}

impl<T: Scalar> Div for Dual<T> {
    type Output = Self;
    #[inline]
    fn div(self, rhs: Self) -> Self {
        let inv = T::one() / rhs.val;
        Self {
            val: self.val * inv,
            deriv: (self.deriv * rhs.val - self.val * rhs.deriv) * (inv * inv),
        }
    }
}

impl<T: Scalar> Neg for Dual<T> {
    type Output = Self;
    #[inline]
    fn neg(self) -> Self {
        Self {
            val: -self.val,
            deriv: -self.deriv,
        }
    }
}

impl<T: Scalar> AddAssign for Dual<T> {
    #[inline]
    fn add_assign(&mut self, rhs: Self) {
        *self = *self + rhs;
    }
}
impl<T: Scalar> SubAssign for Dual<T> {
    #[inline]
    fn sub_assign(&mut self, rhs: Self) {
        *self = *self - rhs;
    }
}
impl<T: Scalar> MulAssign for Dual<T> {
    #[inline]
    fn mul_assign(&mut self, rhs: Self) {
        *self = *self * rhs;
    }
}
impl<T: Scalar> DivAssign for Dual<T> {
    #[inline]
    fn div_assign(&mut self, rhs: Self) {
        *self = *self / rhs;
    }
}

impl<T: Scalar> Field for Dual<T> {
    #[inline]
    fn zero() -> Self {
        Self::constant(T::zero())
    }
    #[inline]
    fn one() -> Self {
        Self::constant(T::one())
    }
    #[inline]
    fn from_i64(v: i64) -> Self {
        Self::constant(T::from_i64(v))
    }
}

impl<T: Scalar> Scalar for Dual<T> {
    #[inline]
    fn from_f64(v: f64) -> Self {
        Self::constant(T::from_f64(v))
    }

    #[inline]
    fn approx_f64(self) -> f64 {
        self.val.approx_f64()
    }

    #[inline]
    fn abs(self) -> Self {
        if self.val.is_certainly_negative() {
            -self
        } else {
            self
        }
    }

    #[inline]
    fn sqrt(self) -> Self {
        let s = self.val.sqrt();
        Self {
            val: s,
            deriv: self.deriv / (T::two() * s),
        }
    }

    #[inline]
    fn sin(self) -> Self {
        let (s, c) = self.val.sin_cos();
        Self {
            val: s,
            deriv: c * self.deriv,
        }
    }

    #[inline]
    fn cos(self) -> Self {
        let (s, c) = self.val.sin_cos();
        Self {
            val: c,
            deriv: -s * self.deriv,
        }
    }

    #[inline]
    fn acos(self) -> Self {
        let denom = (T::one() - self.val * self.val).sqrt();
        Self {
            val: self.val.acos(),
            deriv: -self.deriv / denom,
        }
    }

    #[inline]
    fn sinh(self) -> Self {
        let (sh, ch) = self.val.sinh_cosh();
        Self {
            val: sh,
            deriv: ch * self.deriv,
        }
    }

    #[inline]
    fn cosh(self) -> Self {
        let (sh, ch) = self.val.sinh_cosh();
        Self {
            val: ch,
            deriv: sh * self.deriv,
        }
    }

    #[inline]
    fn exp(self) -> Self {
        let e = self.val.exp();
        Self {
            val: e,
            deriv: e * self.deriv,
        }
    }

    #[inline]
    fn ln(self) -> Self {
        Self {
            val: self.val.ln(),
            deriv: self.deriv / self.val,
        }
    }

    #[inline]
    fn is_certainly_positive(self) -> bool {
        self.val.is_certainly_positive()
    }

    #[inline]
    fn is_certainly_negative(self) -> bool {
        self.val.is_certainly_negative()
    }

    #[inline]
    fn may_be_zero(self) -> bool {
        self.val.may_be_zero()
    }

    #[inline]
    fn is_finite_val(self) -> bool {
        self.val.is_finite_val() && self.deriv.is_finite_val()
    }

    #[inline]
    fn clamp_unit(self) -> Self {
        let v = self.val.approx_f64();
        if v > 1.0 {
            Self::constant(T::one())
        } else if v < -1.0 {
            Self::constant(-T::one())
        } else {
            self
        }
    }
}

/// Second-order hyper-dual number `f0 + f1·ε₁ + f2·ε₂ + f12·ε₁ε₂` with `ε₁² = ε₂² = 0`.
///
/// Computes exact first derivatives (`f1`, `f2`) and exact second/mixed partial
/// derivatives (`f12 = ∂²f / ∂x₁ ∂x₂`) with zero finite-difference subtraction error.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HyperDual<T: Scalar> {
    pub f0: T,
    pub f1: T,
    pub f2: T,
    pub f12: T,
}

impl<T: Scalar> HyperDual<T> {
    #[inline]
    pub fn constant(v: T) -> Self {
        Self {
            f0: v,
            f1: T::zero(),
            f2: T::zero(),
            f12: T::zero(),
        }
    }

    /// Seed variable 1: evaluates `∂f/∂x` in `f1`.
    #[inline]
    pub fn var1(v: T) -> Self {
        Self {
            f0: v,
            f1: T::one(),
            f2: T::zero(),
            f12: T::zero(),
        }
    }

    /// Seed variable 2: evaluates `∂f/∂y` in `f2` (and `∂²f/∂x∂y` in `f12`).
    #[inline]
    pub fn var2(v: T) -> Self {
        Self {
            f0: v,
            f1: T::zero(),
            f2: T::one(),
            f12: T::zero(),
        }
    }

    /// Seed both directions for computing pure second derivative `∂²f/∂x²` in `f12`.
    #[inline]
    pub fn var_both(v: T) -> Self {
        Self {
            f0: v,
            f1: T::one(),
            f2: T::one(),
            f12: T::zero(),
        }
    }

    /// Generic chain rule helper for `g(f)` given `(g(f0), g'(f0), g''(f0))`.
    #[inline]
    fn unary(self, g: T, g1: T, g2: T) -> Self {
        Self {
            f0: g,
            f1: g1 * self.f1,
            f2: g1 * self.f2,
            f12: g1 * self.f12 + g2 * self.f1 * self.f2,
        }
    }
}

impl<T: Scalar> Add for HyperDual<T> {
    type Output = Self;
    #[inline]
    fn add(self, r: Self) -> Self {
        Self {
            f0: self.f0 + r.f0,
            f1: self.f1 + r.f1,
            f2: self.f2 + r.f2,
            f12: self.f12 + r.f12,
        }
    }
}

impl<T: Scalar> Sub for HyperDual<T> {
    type Output = Self;
    #[inline]
    fn sub(self, r: Self) -> Self {
        Self {
            f0: self.f0 - r.f0,
            f1: self.f1 - r.f1,
            f2: self.f2 - r.f2,
            f12: self.f12 - r.f12,
        }
    }
}

impl<T: Scalar> Mul for HyperDual<T> {
    type Output = Self;
    #[inline]
    fn mul(self, r: Self) -> Self {
        Self {
            f0: self.f0 * r.f0,
            f1: self.f0 * r.f1 + self.f1 * r.f0,
            f2: self.f0 * r.f2 + self.f2 * r.f0,
            f12: self.f0 * r.f12 + self.f1 * r.f2 + self.f2 * r.f1 + self.f12 * r.f0,
        }
    }
}

impl<T: Scalar> Div for HyperDual<T> {
    type Output = Self;
    #[inline]
    fn div(self, r: Self) -> Self {
        let inv = T::one() / r.f0;
        let inv2 = inv * inv;
        let inv3 = inv2 * inv;
        let reciprocal = Self {
            f0: inv,
            f1: -r.f1 * inv2,
            f2: -r.f2 * inv2,
            f12: (T::two() * r.f1 * r.f2) * inv3 - r.f12 * inv2,
        };
        self * reciprocal
    }
}

impl<T: Scalar> Neg for HyperDual<T> {
    type Output = Self;
    #[inline]
    fn neg(self) -> Self {
        Self {
            f0: -self.f0,
            f1: -self.f1,
            f2: -self.f2,
            f12: -self.f12,
        }
    }
}

impl<T: Scalar> AddAssign for HyperDual<T> {
    #[inline]
    fn add_assign(&mut self, r: Self) {
        *self = *self + r;
    }
}
impl<T: Scalar> SubAssign for HyperDual<T> {
    #[inline]
    fn sub_assign(&mut self, r: Self) {
        *self = *self - r;
    }
}
impl<T: Scalar> MulAssign for HyperDual<T> {
    #[inline]
    fn mul_assign(&mut self, r: Self) {
        *self = *self * r;
    }
}
impl<T: Scalar> DivAssign for HyperDual<T> {
    #[inline]
    fn div_assign(&mut self, r: Self) {
        *self = *self / r;
    }
}

impl<T: Scalar> Field for HyperDual<T> {
    #[inline]
    fn zero() -> Self {
        Self::constant(T::zero())
    }
    #[inline]
    fn one() -> Self {
        Self::constant(T::one())
    }
    #[inline]
    fn from_i64(v: i64) -> Self {
        Self::constant(T::from_i64(v))
    }
}

impl<T: Scalar> Scalar for HyperDual<T> {
    #[inline]
    fn from_f64(v: f64) -> Self {
        Self::constant(T::from_f64(v))
    }
    #[inline]
    fn approx_f64(self) -> f64 {
        self.f0.approx_f64()
    }
    #[inline]
    fn abs(self) -> Self {
        if self.f0.is_certainly_negative() {
            -self
        } else {
            self
        }
    }
    #[inline]
    fn sqrt(self) -> Self {
        let s = self.f0.sqrt();
        let g1 = T::one() / (T::two() * s);
        let g2 = -T::one() / (T::from_i64(4) * s * self.f0);
        self.unary(s, g1, g2)
    }
    #[inline]
    fn sin(self) -> Self {
        let (s, c) = self.f0.sin_cos();
        self.unary(s, c, -s)
    }
    #[inline]
    fn cos(self) -> Self {
        let (s, c) = self.f0.sin_cos();
        self.unary(c, -s, -c)
    }
    #[inline]
    fn acos(self) -> Self {
        let one_m_x2 = T::one() - self.f0 * self.f0;
        let denom = one_m_x2.sqrt();
        let g1 = -T::one() / denom;
        let g2 = -self.f0 / (denom * one_m_x2);
        self.unary(self.f0.acos(), g1, g2)
    }
    #[inline]
    fn sinh(self) -> Self {
        let (sh, ch) = self.f0.sinh_cosh();
        self.unary(sh, ch, sh)
    }
    #[inline]
    fn cosh(self) -> Self {
        let (sh, ch) = self.f0.sinh_cosh();
        self.unary(ch, sh, ch)
    }
    #[inline]
    fn exp(self) -> Self {
        let e = self.f0.exp();
        self.unary(e, e, e)
    }
    #[inline]
    fn ln(self) -> Self {
        let inv = T::one() / self.f0;
        self.unary(self.f0.ln(), inv, -inv * inv)
    }
    #[inline]
    fn is_certainly_positive(self) -> bool {
        self.f0.is_certainly_positive()
    }
    #[inline]
    fn is_certainly_negative(self) -> bool {
        self.f0.is_certainly_negative()
    }
    #[inline]
    fn may_be_zero(self) -> bool {
        self.f0.may_be_zero()
    }
    #[inline]
    fn is_finite_val(self) -> bool {
        self.f0.is_finite_val()
            && self.f1.is_finite_val()
            && self.f2.is_finite_val()
            && self.f12.is_finite_val()
    }
    #[inline]
    fn clamp_unit(self) -> Self {
        let v = self.f0.approx_f64();
        if v > 1.0 {
            Self::constant(T::one())
        } else if v < -1.0 {
            Self::constant(-T::one())
        } else {
            self
        }
    }
}
