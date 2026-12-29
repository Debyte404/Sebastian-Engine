use sebastian_dynamics::scenes::{ClothMesh, OrbitSystem, WaterSim, WreckingBallSim};

#[test]
fn wrecking_ball_smashes_wall_cleanly_without_nans() {
    let mut sim = WreckingBallSim::new_default();
    assert_eq!(sim.bricks_displaced(), 0);
    for _ in 0..110 {
        sim.step(1.0 / 60.0);
    }
    assert!(sim.bricks_displaced() >= 5, "wrecking ball must shatter bricks, got {}", sim.bricks_displaced());
    assert!(sim.ball_pos.iter().all(|x| x.is_finite()));
    assert!(sim.bricks.iter().all(|b| b.pos.iter().all(|x| x.is_finite())));
}

#[test]
fn fabric_cut_severs_springs_and_drops_sheet() {
    let mut cloth = ClothMesh::new_default(14, 10);
    let before = cloth.alive_springs();
    let severed = cloth.cut_at_xy(0.0, 1.5, 0.72);
    assert!(severed > 0, "expected razor cut to sever springs");
    assert!(cloth.alive_springs() < before);
    for _ in 0..90 {
        cloth.step(1.0 / 60.0);
    }
    assert!(cloth.pos.iter().all(|p| p.iter().all(|x| x.is_finite())));
    assert!(!cloth.intact_triangles().is_empty());
}

#[test]
fn two_body_and_three_body_orbits_bound_energy() {
    let mut two = OrbitSystem::two_body_default();
    let e2_0 = two.total_energy();
    for _ in 0..300 {
        two.step(0.015);
    }
    assert!((two.total_energy() - e2_0).abs() < 0.05);

    let mut three = OrbitSystem::three_body_default();
    let e3_0 = three.total_energy();
    for _ in 0..300 {
        three.step(0.015);
    }
    assert!((three.total_energy() - e3_0).abs() < 0.05);
}

#[test]
fn water_particles_stay_inside_tank_and_move() {
    let mut sim = WaterSim::new_default();
    let count = sim.particles.len();
    assert!(count >= 200);
    for _ in 0..75 {
        sim.step(1.0 / 60.0);
    }
    assert!(sim.avg_speed() > 0.1);
    let [hx, hz] = sim.tank_half;
    for p in &sim.particles {
        assert!(p.pos[0].is_finite() && p.pos[1].is_finite() && p.pos[2].is_finite());
        assert!(p.pos[0].abs() <= hx + 0.02);
        assert!(p.pos[2].abs() <= hz + 0.02);
        assert!(p.pos[1] >= 0.0);
    }
}
