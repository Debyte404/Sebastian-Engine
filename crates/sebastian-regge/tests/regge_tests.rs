use core::f64::consts::TAU;
use sebastian_regge::{
    EDGES_4, ReggeComplex, RelaxParams, Simplex4, SimplexStatus, exact_simplex4_validity,
};
use sebastian_scalar::{Dual, Interval, Rational, Sign};

#[test]
fn regular_4_simplex_volume_and_dihedral_angle_match_exact_theory() {
    let s = Simplex4::regular(1.0_f64);
    let expected_vol = 5.0_f64.sqrt() / 96.0;
    assert!((s.volume4() - expected_vol).abs() < 1e-13);

    let expected_angle = (0.25_f64).acos();
    let hdata = s.hinge_data().expect("regular simplex must have valid angles");
    for &(area, angle) in &hdata {
        let expected_area = 3.0_f64.sqrt() / 4.0;
        assert!((area - expected_area).abs() < 1e-13);
        assert!((angle - expected_angle).abs() < 1e-13);
    }
}

#[test]
fn schlaefli_identity_holds_exactly_via_dual_autodiff() {
    let base_edges = [1.0, 1.15, 0.92, 1.08, 1.22, 0.97, 1.04, 1.11, 0.89, 1.18];
    let dir = [0.3, -0.5, 0.2, 0.7, -0.4, 0.1, -0.6, 0.5, 0.25, -0.35];

    let mut dual_edges = [Dual::constant(0.0); 10];
    for i in 0..10 {
        dual_edges[i] = Dual {
            val: base_edges[i],
            deriv: dir[i],
        };
    }

    let s = Simplex4::from_squared_edges(dual_edges);
    assert_eq!(s.status(), SimplexStatus::Valid);

    let hdata = s.hinge_data().expect("perturbed simplex must remain valid");
    let mut schlaefli = 0.0_f64;
    for &(area, angle) in &hdata {
        schlaefli += area.val * angle.deriv;
    }
    assert!(
        schlaefli.abs() < 1e-12,
        "Schläfli identity violated: Σ A_t dθ_t = {schlaefli}"
    );
}

#[test]
fn interval_and_exact_rational_detect_degenerate_4_simplex() {
    let mut sq_ok = [[Rational::ZERO; 5]; 5];
    for &(i, j) in &EDGES_4 {
        sq_ok[i][j] = Rational::ONE;
        sq_ok[j][i] = Rational::ONE;
    }
    assert_eq!(exact_simplex4_validity(sq_ok), Sign::Pos);

    let mut sq_bad = sq_ok;
    sq_bad[0][1] = Rational::from_int(100);
    sq_bad[1][0] = Rational::from_int(100);
    assert_eq!(exact_simplex4_validity(sq_bad), Sign::Neg);

    let mut bad_edges = [Interval::exact(1.0); 10];
    bad_edges[0] = Interval::exact(100.0);
    let bad_s = Simplex4::from_squared_edges(bad_edges);
    assert_eq!(bad_s.status(), SimplexStatus::Degenerate);

    let near_edges = [Interval::around(1.0, 1e-4); 10];
    assert_eq!(Simplex4::from_squared_edges(near_edges).status(), SimplexStatus::Valid);
}

#[test]
fn regge_deficit_angle_and_action_gradient_via_dual() {
    let complex = ReggeComplex::star_around_hinge(3, 1.0);
    let deficits = complex.deficit_angles().expect("valid complex");
    let hinge_idx = complex.hinges.iter().position(|&h| h == [0, 1, 2]).unwrap();
    let expected_deficit = TAU - 3.0 * (0.25_f64).acos();
    assert!((deficits[hinge_idx] - expected_deficit).abs() < 1e-12);

    let grad = complex.action_gradient(0.1).expect("gradient computes via Dual<f64>");
    let h = 1e-6;
    for e in 0..complex.edges.len() {
        let mut s_plus = complex.edge_len_sq.clone();
        let mut s_minus = complex.edge_len_sq.clone();
        s_plus[e] += h;
        s_minus[e] -= h;
        let ap = complex.action_generic(&s_plus, 0.1).unwrap();
        let am = complex.action_generic(&s_minus, 0.1).unwrap();
        let fd = (ap - am) / (2.0 * h);
        assert!(
            (grad[e] - fd).abs() < 1e-7,
            "edge {e}: AD grad {} vs FD {}",
            grad[e],
            fd
        );
    }
}

#[test]
fn star_5_has_negative_hyperbolic_deficit_angle() {
    let complex = ReggeComplex::star_around_hinge(5, 1.0);
    let deficits = complex.deficit_angles().expect("valid 5-simplex star");
    let hinge_idx = complex.hinges.iter().position(|&h| h == [0, 1, 2]).unwrap();
    let expected = TAU - 5.0 * (0.25_f64).acos();
    assert!(expected < 0.0, "5 unit 4-simplices around a triangle exceed 2π");
    assert!((deficits[hinge_idx] - expected).abs() < 1e-12);
}

#[test]
fn dynamic_regge_edge_relaxation_decreases_action_and_preserves_validity() {
    let mut complex = ReggeComplex::star_around_hinge(5, 1.0);
    let rest_sq = complex.edge_len_sq.clone();
    let fixed = complex.boundary_fixed_mask();
    assert_eq!(fixed.iter().filter(|&&f| !f).count(), 3, "interior hinge has 3 free edges");

    let params = RelaxParams {
        lambda: 0.5,
        step_size: 0.08,
        anchor_stiffness: 2.0,
    };

    let mut initial_action = None;
    let mut last_report = None;
    for _ in 0..80 {
        let rep = complex.relax_step(&rest_sq, &fixed, params).expect("step succeeds");
        if initial_action.is_none() {
            initial_action = Some(rep.action_before);
        }
        assert!(
            rep.action_after <= rep.action_before + 1e-12,
            "relaxation must monotonically decrease regularized action"
        );
        last_report = Some(rep);
    }

    let rep = last_report.unwrap();
    assert!(rep.action_after < initial_action.unwrap());
    assert!(rep.grad_norm < 1e-2, "expected convergence near stationary point, got grad_norm={}", rep.grad_norm);
    assert_eq!(complex.verify_all_interval(1e-4), SimplexStatus::Valid);
}

#[test]
fn loop_holonomy_trace_matches_regge_deficit_angle_across_all_curvatures() {
    use sebastian_regge::holonomy::{mat4_mul, mat4_transpose, mat4_vec};

    for ring_len in [3usize, 4, 5] {
        let mut complex = ReggeComplex::star_around_hinge(ring_len, 1.0);
        // Slightly deform interior edges asymmetrically so it's NOT just a symmetric toy case!
        let rest_sq = complex.edge_len_sq.clone();
        let fixed = complex.boundary_fixed_mask();
        let _ = complex.relax_step(
            &rest_sq,
            &fixed,
            RelaxParams {
                lambda: 0.35,
                step_size: 0.05,
                anchor_stiffness: 1.5,
            },
        );

        let hinge_idx = complex.hinges.iter().position(|&h| h == [0, 1, 2]).unwrap();
        let deficits = complex.deficit_angles().expect("deficits");
        let eps = deficits[hinge_idx];

        let test_vec = [0.4, -0.7, 1.0, 0.0];
        let res = complex
            .parallel_transport_around_hinge(hinge_idx, test_vec)
            .expect("holonomy succeeds");

        // 1. Holonomy matrix H ∈ SO(4): H^T * H == I.
        let prod = mat4_mul(mat4_transpose(res.matrix), res.matrix);
        for (i, row) in prod.iter().enumerate() {
            for (j, &val) in row.iter().enumerate() {
                let target = if i == j { 1.0 } else { 0.0 };
                assert!(
                    (val - target).abs() < 1e-12,
                    "H not orthogonal at ({i},{j})"
                );
            }
        }

        // 2. Any vector tangent to hinge (0,1,2) is left strictly invariant.
        let tangent = [0.6, -0.8, 0.0, 0.0];
        let moved_t = mat4_vec(res.matrix, tangent);
        assert!((moved_t[0] - tangent[0]).abs() < 1e-12);
        assert!((moved_t[1] - tangent[1]).abs() < 1e-12);
        assert!(moved_t[2].abs() < 1e-12 && moved_t[3].abs() < 1e-12);

        // 3. Exact trace theorem: arccos((tr(H) - 2) / 2) == |ε_t| (wrapped to [0, π]).
        let mut expected_abs = eps.abs() % core::f64::consts::TAU;
        if expected_abs > core::f64::consts::PI {
            expected_abs = core::f64::consts::TAU - expected_abs;
        }
        assert!(
            (res.holonomy_angle - expected_abs).abs() < 1e-11,
            "ring {ring_len}: holonomy angle {} != |deficit| {}",
            res.holonomy_angle,
            expected_abs
        );
        assert!((res.deficit_angle - eps).abs() < 1e-11);
        assert_eq!(res.transported_vectors.len(), ring_len + 1);
    }
}
