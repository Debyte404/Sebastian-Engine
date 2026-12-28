use core::f64::consts::FRAC_PI_2;
use sebastian_ga4::{E12, E34, Metric4, Motor4};
use sebastian_scalar::{Dual, Interval};

fn assert_close4(a: [f64; 4], b: [f64; 4], tol: f64) {
    for i in 0..4 {
        assert!(
            (a[i] - b[i]).abs() < tol,
            "mismatch at axis {i}: got {:?}, expected {:?}",
            a,
            b
        );
    }
}

#[test]
fn euclidean_translation_and_rotation_motor() {
    let sigma = Metric4::Euclidean.e0_sq::<f64>();
    let t = Motor4::translation(2.0, -3.0, 4.0, 5.0, sigma);
    assert_close4(t.transform_point([1.0, 1.0, 1.0, 1.0], sigma), [3.0, -2.0, 5.0, 6.0], 1e-12);

    let r = Motor4::plane_rotation(E12, FRAC_PI_2);
    assert_close4(r.transform_point([1.0, 0.0, 2.0, 3.0], sigma), [0.0, 1.0, 2.0, 3.0], 1e-12);
}

#[test]
fn double_isoclinic_rotation_spins_two_orthogonal_planes_simultaneously() {
    let sigma = Metric4::Euclidean.e0_sq::<f64>();
    let m = Motor4::double_rotation(E12, FRAC_PI_2, E34, FRAC_PI_2, sigma);
    // (x, y) rotates 90 deg -> (0, 1); (z, w) rotates 90 deg -> (0, 1).
    let out = m.transform_point([1.0, 0.0, 1.0, 0.0], sigma);
    assert_close4(out, [0.0, 1.0, 0.0, 1.0], 1e-12);
}

#[test]
fn curvature_toggle_switches_translation_geometry() {
    // Same translation bivector produces distinct group actions for σ ∈ {-1, 0, +1}.
    let p = [0.0, 0.0, 0.0, 0.0];
    let d = 1.0;

    let s_euc = Metric4::Euclidean.e0_sq::<f64>();
    let p_euc = Motor4::translation(d, 0.0, 0.0, 0.0, s_euc).transform_point(p, s_euc);
    assert_close4(p_euc, [1.0, 0.0, 0.0, 0.0], 1e-12);

    // Spherical: x = tan(d)
    let s_sph = Metric4::Spherical.e0_sq::<f64>();
    let p_sph = Motor4::translation(d, 0.0, 0.0, 0.0, s_sph).transform_point(p, s_sph);
    assert!((p_sph[0] - d.tan()).abs() < 1e-10, "expected tan(1)={}, got {}", d.tan(), p_sph[0]);

    // Hyperbolic: x = tanh(d)
    let s_hyp = Metric4::Hyperbolic.e0_sq::<f64>();
    let p_hyp = Motor4::translation(d, 0.0, 0.0, 0.0, s_hyp).transform_point(p, s_hyp);
    assert!((p_hyp[0] - d.tanh()).abs() < 1e-10, "expected tanh(1)={}, got {}", d.tanh(), p_hyp[0]);
}

#[test]
fn motor_runs_generically_over_interval_and_dual() {
    // Interval enclosure catches exact rotated point.
    let s_i = Metric4::Euclidean.e0_sq::<Interval>();
    let r_i = Motor4::plane_rotation(E12, Interval::around(FRAC_PI_2, 1e-4));
    let out_i = r_i.transform_point(
        [
            Interval::exact(1.0),
            Interval::exact(0.0),
            Interval::exact(0.0),
            Interval::exact(0.0),
        ],
        s_i,
    );
    assert!(out_i[0].contains(0.0));
    assert!(out_i[1].contains(1.0));

    // Dual computes exact ∂(cos θ)/∂θ = -sin θ at θ = pi/2 -> -1.0.
    let s_d = Metric4::Euclidean.e0_sq::<Dual<f64>>();
    let r_d = Motor4::plane_rotation(E12, Dual::variable(FRAC_PI_2));
    let out_d = r_d.transform_point(
        [
            Dual::constant(1.0),
            Dual::constant(0.0),
            Dual::constant(0.0),
            Dual::constant(0.0),
        ],
        s_d,
    );
    assert!((out_d[0].deriv - (-1.0)).abs() < 1e-12);
    assert!((out_d[1].deriv - 0.0).abs() < 1e-12);
}

#[test]
fn euler_arnold_4d_preserves_world_momentum_both_casimirs_and_energy() {
    use sebastian_ga4::{
        Inertia4, casimir_norm_sq, casimir_pfaffian, euler_arnold_step, world_angular_momentum,
    };

    let sigma = Metric4::Euclidean.e0_sq::<f64>();
    // Asymmetric 4D body so all 6 rotation planes genuinely tumble and exchange momentum!
    let inertia = Inertia4::new([0.4, 0.9, 1.7, 2.8]);
    let omega0 = [0.7, -0.3, 0.5, 0.4, -0.6, 0.9];
    let m0 = inertia.angular_momentum(omega0);
    let mut motor = Motor4::double_rotation(E12, 0.3, E34, -0.2, sigma);
    let mut m = m0;

    let l_world_0 = world_angular_momentum(motor, m, sigma);
    let c1_0 = casimir_norm_sq(m);
    let c2_0 = casimir_pfaffian(m);
    let e0 = inertia.kinetic_energy(m);

    for _ in 0..800 {
        let (nm, n_mom) = euler_arnold_step(motor, m, &inertia, 0.02, sigma);
        motor = nm;
        m = n_mom;
    }

    // Momentum must genuinely have tumbled in body frame (not static!).
    let body_diff: f64 = (0..6).map(|i| (m[i] - m0[i]).abs()).sum();
    assert!(body_diff > 0.5, "expected nontrivial 4D body tumbling, diff={body_diff}");

    let l_world_1 = world_angular_momentum(motor, m, sigma);
    for i in 0..6 {
        assert!(
            (l_world_1[i] - l_world_0[i]).abs() < 1e-11,
            "world angular momentum drifted at plane {i}: {} vs {}",
            l_world_1[i],
            l_world_0[i]
        );
    }

    let c1_1 = casimir_norm_sq(m);
    let c2_1 = casimir_pfaffian(m);
    let e1 = inertia.kinetic_energy(m);

    assert!((c1_1 - c1_0).abs() < 1e-11, "Casimir 1 drifted: {c1_0} -> {c1_1}");
    assert!((c2_1 - c2_0).abs() < 1e-11, "Pfaffian Casimir 2 drifted: {c2_0} -> {c2_1}");
    assert!((e1 - e0).abs() < 1e-4, "Kinetic energy drifted: {e0} -> {e1}");
}
