//! Generic numeric backends for Sebastian Engine.
//!
//! Physics and geometry crates are generic over [`Scalar`] so the exact same
//! 4D Geometric Algebra, Regge calculus, and Herglotz variational algorithms
//! can execute over:
//! - [`f64`]: fast baseline execution
//! - [`Interval`]: conservative `[lo, hi]` enclosures that rigorously flag
//!   degenerate simplices or uncertain sign predicates
//! - [`Dual<T>`]: exact first-order forward-mode automatic differentiation
//! - [`HyperDual<T>`]: exact second-order mixed derivatives without cancellation
//! - [`FixedI64`]: deterministic Q32.32 fixed-point math
//! - [`Rational`]: exact reduced rational numbers & sign-exact determinants

pub mod dual;
pub mod fixed;
pub mod interval;
pub mod rational;
pub mod traits;

pub use dual::{Dual, HyperDual};
pub use fixed::FixedI64;
pub use interval::Interval;
pub use rational::{Rational, Sign, det_exact_rational, det_sign_exact};
pub use traits::{Field, Scalar};
