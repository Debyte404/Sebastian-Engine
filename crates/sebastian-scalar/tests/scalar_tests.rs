use sebastian_scalar::{Dual, FixedI64, HyperDual, Interval, Rational, Scalar, Sign, det_exact_rational, det_sign_exact};

#[test]
fn interval_encloses_arithmetic_and_trig() {
    let a = Interval::around(1.0, 0.01);
    let b = Interval::around(2.0, 0.02);
    let sum = a + b;
    assert!(sum.contains(3.0));
    assert!(sum.is_certainly_positive());

    // Interval crossing pi/2 must include +1.0.
    let angle = Interval::new(1.2, 2.0);
    let s = angle.sin();
    assert!(s.hi == 1.0);
    assert!(s.contains(core::f64::consts::FRAC_PI_2.sin()));

    // Interval straddling zero reports uncertainty.
    let uncertain = Interval::new(-0.001, 0.001);
    assert!(uncertain.may_be_zero());
    assert!(!uncertain.is_certainly_positive());
    assert!(!uncertain.is_certainly_negative());
}

#[test]
fn dual_computes_exact_first_derivative() {
    // f(x) = sqrt(x) * acos(x/2) + sin(x)
    let x0 = 0.7_f64;
    let x = Dual::variable(x0);
    let y = x.sqrt() * (x / Dual::from_f64(2.0)).acos() + x.sin();

    let h = 1e-7;
    let f = |v: f64| v.sqrt() * (v / 2.0).acos() + v.sin();
    let fd = (f(x0 + h) - f(x0 - h)) / (2.0 * h);
    assert!((y.val - f(x0)).abs() < 1e-14);
    assert!((y.deriv - fd).abs() < 1e-8);
}

#[test]
fn hyperdual_computes_exact_mixed_second_derivative() {
    // f(x, y) = exp(x * y) * cos(x + 2*y)
    let (x0, y0) = (0.4_f64, -0.3_f64);
    let x = HyperDual::var1(x0);
    let y = HyperDual::var2(y0);
    let z = (x * y).exp() * (x + HyperDual::from_f64(2.0) * y).cos();

    let u = x0 + 2.0 * y0;
    let ex = (x0 * y0).exp();
    let exact_fx = ex * (y0 * u.cos() - u.sin());
    let exact_fy = ex * (x0 * u.cos() - 2.0 * u.sin());
    let exact_fxy = ex * ((x0 * y0 - 1.0) * u.cos() - (x0 + 2.0 * y0) * u.sin());

    assert!((z.f1 - exact_fx).abs() < 1e-14);
    assert!((z.f2 - exact_fy).abs() < 1e-14);
    assert!((z.f12 - exact_fxy).abs() < 1e-14);
}

#[test]
fn fixed_i64_is_deterministic() {
    let a = FixedI64::from_f64(1.5);
    let b = FixedI64::from_f64(2.25);
    let c = a * b;
    assert!((c.to_f64() - 3.375).abs() < 1e-9);
    assert!(((c / b).to_f64() - 1.5).abs() < 1e-9);
}

#[test]
fn rational_exact_determinant_detects_tiny_perturbation() {
    // Nearly singular matrix where naive floats can lose precision.
    let eps = Rational::new(1, 1_000_000_000_000_000_000);
    let m = [
        [Rational::ONE, Rational::ONE],
        [Rational::ONE, Rational::ONE + eps],
    ];
    assert_eq!(det_exact_rational(m), eps);
    assert_eq!(det_sign_exact(m), Sign::Pos);

    let zero_m = [
        [Rational::from_int(1), Rational::from_int(2), Rational::from_int(3)],
        [Rational::from_int(4), Rational::from_int(5), Rational::from_int(6)],
        [Rational::from_int(7), Rational::from_int(8), Rational::from_int(9)],
    ];
    assert_eq!(det_sign_exact(zero_m), Sign::Zero);
}
