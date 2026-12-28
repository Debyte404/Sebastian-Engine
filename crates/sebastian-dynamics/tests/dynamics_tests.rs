use sebastian_dynamics::{Body4D, GravityMode, Universe4D, step_contact_body};
use sebastian_ga4::Metric4;

#[test]
fn contact_integrator_conserves_energy_when_gamma_is_zero() {
    let mut body = Body4D::new([1.5, -0.5, 0.3, 0.2], [0.0, 0.8, -0.2, 0.4], 1.0);
    let mode = GravityMode::Harmonic4D { k: 2.0 };
    let e0 = body.kinetic_energy() + 0.5 * 2.0 * (body.radius() * body.radius());

    for _ in 0..2000 {
        step_contact_body(&mut body, 0.01, 0.0, mode, Metric4::Euclidean, 0.0);
    }
    let e1 = body.kinetic_energy() + 0.5 * 2.0 * (body.radius() * body.radius());
    assert!(
        (e1 - e0).abs() < 1e-4,
        "symplectic limit drifted: e0={e0}, e1={e1}"
    );
}

#[test]
fn contact_dissipation_decays_energy_monotonically_without_hacks() {
    let mut body = Body4D::new([2.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], 1.0);
    let mode = GravityMode::Harmonic4D { k: 1.0 };
    let e0 = body.kinetic_energy() + 0.5 * body.radius() * body.radius();

    for _ in 0..500 {
        step_contact_body(&mut body, 0.01, 0.4, mode, Metric4::Euclidean, 0.0);
    }
    let e1 = body.kinetic_energy() + 0.5 * body.radius() * body.radius();
    assert!(e1 < e0 * 0.25, "expected strong geometric dissipation: e0={e0}, e1={e1}");
}

#[test]
fn universe_4d_runs_with_regge_curvature_coupling() {
    let mut u = Universe4D::new_default();
    let curv = u.total_regge_curvature();
    assert!(
        curv > 0.25,
        "expected nonzero deficit angle curvature from 5-simplex star, got {curv}"
    );

    let c1_0 = u.body.casimir_1();
    let c2_0 = u.body.casimir_2_pfaffian();
    u.regge_relax_enabled = true;
    u.gravity = GravityMode::ReggeDeficit {
        coupling: 1.0,
        softening: 0.2,
    };
    for _ in 0..50 {
        u.step(0.01);
    }
    assert!(u.time > 0.49);
    assert!(u.last_relax.is_some());
    assert!((u.body.casimir_1() - c1_0).abs() < 1e-11);
    assert!((u.body.casimir_2_pfaffian() - c2_0).abs() < 1e-11);
    let hol = u.primary_holonomy([0.0, 0.0, 1.0, 0.0]).expect("holonomy");
    assert!((hol.holonomy_angle - hol.deficit_angle.abs()).abs() < 1e-10);
    assert!(u.body.q[0].is_finite() && u.body.q[3].is_finite());
}
