use core::cmp::Ordering;
use core::fmt;
use core::ops::{Add, AddAssign, Div, DivAssign, Mul, MulAssign, Neg, Sub, SubAssign};

use crate::traits::Field;

/// Exact algebraic sign of a geometric predicate.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Hash)]
pub enum Sign {
    Neg,
    Zero,
    Pos,
}

/// Exact reduced rational number `num / den` (`den > 0`, `gcd(|num|, den) == 1`).
///
/// Used for exact Cayley–Menger determinant signs and orientation predicates where
/// floating-point rounding could falsely flip degeneracy or simplex orientation.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Hash)]
pub struct Rational {
    num: i128,
    den: i128,
}

fn gcd_u128(mut a: u128, mut b: u128) -> u128 {
    while b != 0 {
        let r = a % b;
        a = b;
        b = r;
    }
    a
}

impl Rational {
    pub const ZERO: Self = Self { num: 0, den: 1 };
    pub const ONE: Self = Self { num: 1, den: 1 };

    pub fn new(num: i128, den: i128) -> Self {
        assert!(den != 0, "Rational denominator cannot be zero");
        if num == 0 {
            return Self::ZERO;
        }
        let (n, d) = if den < 0 { (-num, -den) } else { (num, den) };
        let g = gcd_u128(n.unsigned_abs(), d.unsigned_abs()) as i128;
        Self {
            num: n / g,
            den: d / g,
        }
    }

    #[inline]
    pub const fn from_int(v: i128) -> Self {
        Self { num: v, den: 1 }
    }

    #[inline]
    pub const fn num(self) -> i128 {
        self.num
    }

    #[inline]
    pub const fn den(self) -> i128 {
        self.den
    }

    #[inline]
    pub const fn sign(self) -> Sign {
        if self.num > 0 {
            Sign::Pos
        } else if self.num < 0 {
            Sign::Neg
        } else {
            Sign::Zero
        }
    }

    #[inline]
    pub fn to_f64(self) -> f64 {
        (self.num as f64) / (self.den as f64)
    }

    /// Converts an IEEE `f64` dyadic value cleanly into an exact rational `m / 2^k`
    /// (with bounded precision so denominators stay inside `i128`).
    pub fn from_dyadic_f64(x: f64, scale_bits: u32) -> Self {
        assert!(x.is_finite(), "Cannot convert non-finite f64 to Rational");
        assert!(scale_bits <= 52);
        let scale = (1u128 << scale_bits) as f64;
        let num = (x * scale).round() as i128;
        let den = 1i128 << scale_bits;
        Self::new(num, den)
    }
}

impl fmt::Display for Rational {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.den == 1 {
            write!(f, "{}", self.num)
        } else {
            write!(f, "{}/{}", self.num, self.den)
        }
    }
}

impl PartialOrd for Rational {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for Rational {
    fn cmp(&self, other: &Self) -> Ordering {
        // Reduce cross-multiplication risk by dividing out gcd of denominators.
        let g = gcd_u128(self.den.unsigned_abs(), other.den.unsigned_abs()) as i128;
        let lhs = self.num * (other.den / g);
        let rhs = other.num * (self.den / g);
        lhs.cmp(&rhs)
    }
}

impl Add for Rational {
    type Output = Self;
    fn add(self, rhs: Self) -> Self {
        let g = gcd_u128(self.den.unsigned_abs(), rhs.den.unsigned_abs()) as i128;
        let d1 = self.den / g;
        let d2 = rhs.den / g;
        Self::new(self.num * d2 + rhs.num * d1, d1 * rhs.den)
    }
}

impl Sub for Rational {
    type Output = Self;
    fn sub(self, rhs: Self) -> Self {
        self + (-rhs)
    }
}

impl Mul for Rational {
    type Output = Self;
    fn mul(self, rhs: Self) -> Self {
        if self.num == 0 || rhs.num == 0 {
            return Self::ZERO;
        }
        // Cross-cancel before multiplying to minimize intermediate bit growth.
        let g1 = gcd_u128(self.num.unsigned_abs(), rhs.den.unsigned_abs()) as i128;
        let g2 = gcd_u128(rhs.num.unsigned_abs(), self.den.unsigned_abs()) as i128;
        Self {
            num: (self.num / g1) * (rhs.num / g2),
            den: (self.den / g2) * (rhs.den / g1),
        }
    }
}

impl Div for Rational {
    type Output = Self;
    fn div(self, rhs: Self) -> Self {
        assert!(rhs.num != 0, "Division by zero Rational");
        self * Self::new(rhs.den, rhs.num)
    }
}

impl Neg for Rational {
    type Output = Self;
    fn neg(self) -> Self {
        Self {
            num: -self.num,
            den: self.den,
        }
    }
}

impl AddAssign for Rational {
    fn add_assign(&mut self, rhs: Self) {
        *self = *self + rhs;
    }
}
impl SubAssign for Rational {
    fn sub_assign(&mut self, rhs: Self) {
        *self = *self - rhs;
    }
}
impl MulAssign for Rational {
    fn mul_assign(&mut self, rhs: Self) {
        *self = *self * rhs;
    }
}
impl DivAssign for Rational {
    fn div_assign(&mut self, rhs: Self) {
        *self = *self / rhs;
    }
}

impl Field for Rational {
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
        Self::from_int(v as i128)
    }
}

/// Computes the exact determinant of an `N×N` matrix over [`Rational`] via Gaussian elimination.
pub fn det_exact_rational<const N: usize>(mut m: [[Rational; N]; N]) -> Rational {
    let mut det = Rational::ONE;
    for i in 0..N {
        let mut pivot_row = i;
        while pivot_row < N && m[pivot_row][i].num() == 0 {
            pivot_row += 1;
        }
        if pivot_row == N {
            return Rational::ZERO;
        }
        if pivot_row != i {
            m.swap(i, pivot_row);
            det = -det;
        }
        let pivot = m[i][i];
        det *= pivot;
        for r in (i + 1)..N {
            if m[r][i].num() != 0 {
                let factor = m[r][i] / pivot;
                for c in (i + 1)..N {
                    let sub = factor * m[i][c];
                    m[r][c] -= sub;
                }
            }
        }
    }
    det
}

/// Exact geometric determinant sign predicate immune to floating-point cancellation.
pub fn det_sign_exact<const N: usize>(m: [[Rational; N]; N]) -> Sign {
    det_exact_rational(m).sign()
}
