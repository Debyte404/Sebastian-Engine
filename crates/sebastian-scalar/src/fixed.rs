use core::fmt;
use core::ops::{Add, AddAssign, Div, DivAssign, Mul, MulAssign, Neg, Sub, SubAssign};

use crate::traits::Field;

/// Deterministic signed Q32.32 fixed-point scalar (`raw = value * 2^32`).
///
/// Guarantees bit-exact cross-platform arithmetic with zero IEEE-754 rounding drift.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Ord, PartialOrd, Hash)]
pub struct FixedI64(pub i64);

impl FixedI64 {
    pub const SHIFT: u32 = 32;
    pub const SCALE: f64 = 4_294_967_296.0; // 2^32
    pub const ZERO: Self = Self(0);
    pub const ONE: Self = Self(1i64 << Self::SHIFT);

    #[inline]
    pub const fn from_raw(raw: i64) -> Self {
        Self(raw)
    }

    #[inline]
    pub const fn raw(self) -> i64 {
        self.0
    }

    #[inline]
    pub const fn from_int(v: i32) -> Self {
        Self((v as i64) << Self::SHIFT)
    }

    #[inline]
    pub fn from_f64(v: f64) -> Self {
        Self((v * Self::SCALE).round() as i64)
    }

    #[inline]
    pub fn to_f64(self) -> f64 {
        (self.0 as f64) / Self::SCALE
    }

    #[inline]
    pub const fn checked_mul(self, rhs: Self) -> Option<Self> {
        let wide = (self.0 as i128) * (rhs.0 as i128);
        let shifted = wide >> Self::SHIFT;
        if shifted >= i64::MIN as i128 && shifted <= i64::MAX as i128 {
            Some(Self(shifted as i64))
        } else {
            None
        }
    }

    #[inline]
    pub const fn abs(self) -> Self {
        Self(self.0.abs())
    }
}

impl fmt::Display for FixedI64 {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:.9}", self.to_f64())
    }
}

impl Add for FixedI64 {
    type Output = Self;
    #[inline]
    fn add(self, rhs: Self) -> Self {
        Self(self.0.wrapping_add(rhs.0))
    }
}

impl Sub for FixedI64 {
    type Output = Self;
    #[inline]
    fn sub(self, rhs: Self) -> Self {
        Self(self.0.wrapping_sub(rhs.0))
    }
}

impl Mul for FixedI64 {
    type Output = Self;
    #[inline]
    fn mul(self, rhs: Self) -> Self {
        let wide = (self.0 as i128) * (rhs.0 as i128);
        Self((wide >> Self::SHIFT) as i64)
    }
}

impl Div for FixedI64 {
    type Output = Self;
    #[inline]
    fn div(self, rhs: Self) -> Self {
        let wide = (self.0 as i128) << Self::SHIFT;
        Self((wide / (rhs.0 as i128)) as i64)
    }
}

impl Neg for FixedI64 {
    type Output = Self;
    #[inline]
    fn neg(self) -> Self {
        Self(-self.0)
    }
}

impl AddAssign for FixedI64 {
    #[inline]
    fn add_assign(&mut self, rhs: Self) {
        *self = *self + rhs;
    }
}
impl SubAssign for FixedI64 {
    #[inline]
    fn sub_assign(&mut self, rhs: Self) {
        *self = *self - rhs;
    }
}
impl MulAssign for FixedI64 {
    #[inline]
    fn mul_assign(&mut self, rhs: Self) {
        *self = *self * rhs;
    }
}
impl DivAssign for FixedI64 {
    #[inline]
    fn div_assign(&mut self, rhs: Self) {
        *self = *self / rhs;
    }
}

impl Field for FixedI64 {
    #[inline]
    fn zero() -> Self {
        Self::ZERO
    }
    #[inline]
    fn one() -> Self {
        Self::ONE
    }
    #[inline]
    fn from_i64(v: i64) -> Self {
        Self(v << Self::SHIFT)
    }
}
