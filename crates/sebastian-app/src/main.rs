mod export;

#[cfg_attr(not(feature = "gui"), allow(dead_code))]
mod projection;

#[cfg(test)]
mod projection_tests;

#[cfg(feature = "gui")]
mod gui;

#[cfg(not(feature = "gui"))]
use sebastian_dynamics::Universe4D;
#[cfg(not(feature = "gui"))]
use sebastian_ga4::{E12, E34, Metric4, Motor4};
#[cfg(not(feature = "gui"))]
use sebastian_regge::Simplex4;
#[cfg(not(feature = "gui"))]
use sebastian_scalar::{Dual, Interval};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if let Some(pos) = args.iter().position(|a| a == "--export-demos") {
        let dir = args
            .get(pos + 1)
            .map(String::as_str)
            .unwrap_or("site/data/demos");
        if let Err(e) = export::export_all_demos(std::path::Path::new(dir)) {
            eprintln!("Export failed: {e}");
            std::process::exit(1);
        }
        return;
    }
    if let Some(pos) = args.iter().position(|a| a == "--export-scene") {
        let scene = args.get(pos + 1).map(String::as_str).unwrap_or("wrecking-ball");
        let out = args.get(pos + 2).map(String::as_str).unwrap_or("scene.json");
        if let Err(e) = export::export_single_scene(scene, std::path::Path::new(out)) {
            eprintln!("Scene export failed: {e}");
            std::process::exit(1);
        }
        return;
    }

    #[cfg(feature = "gui")]
    if let Err(e) = gui::run_gui() {
        eprintln!("GUI telescope error: {e}");
        std::process::exit(1);
    }

    #[cfg(not(feature = "gui"))]
    run_headless_report();
}

#[cfg(not(feature = "gui"))]
fn run_headless_report() {
    println!("=== Sebastian Engine — Headless 4D + Regge Telemetry ===");
    println!("(Run with `--features gui` for the native wgpu + egui + winit 4D telescope.)\n");

    // 1. 4D Cayley–Klein curvature comparison for the same unit translation bivector.
    let origin = [0.0, 0.0, 0.0, 0.0];
    for (name, metric) in [
        ("Hyperbolic (σ = -1)", Metric4::Hyperbolic),
        ("Euclidean  (σ =  0)", Metric4::Euclidean),
        ("Spherical  (σ = +1)", Metric4::Spherical),
    ] {
        let sigma = metric.e0_sq::<f64>();
        let moved = Motor4::translation(1.0, 0.0, 0.0, 0.0, sigma).transform_point(origin, sigma);
        println!("  {name}: translate(1,0,0,0) -> x = {:.6}", moved[0]);
    }

    // 2. 4D double/isoclinic rotation (impossible in 3D).
    let sigma_e = Metric4::Euclidean.e0_sq::<f64>();
    let m = Motor4::double_rotation(
        E12,
        core::f64::consts::FRAC_PI_2,
        E34,
        core::f64::consts::FRAC_PI_2,
        sigma_e,
    );
    let rot_p = m.transform_point([1.0, 0.0, 1.0, 0.0], sigma_e);
    println!("\n  Double rotation (E12, E34 by π/2): [1,0,1,0] -> [{:.2}, {:.2}, {:.2}, {:.2}]",
        rot_p[0], rot_p[1], rot_p[2], rot_p[3]);

    // 3. Coordinate-free 4-simplex Regge calculus + Interval enclosure + Schläfli identity.
    let iv = Simplex4::from_squared_edges([Interval::around(1.0, 1e-4); 10]).volume4();
    println!("  Regular 4-simplex V₄ (Interval ±1e-4): {iv}");

    let mut dual_edges = [Dual::constant(1.0); 10];
    let dir = [0.3, -0.5, 0.2, 0.7, -0.4, 0.1, -0.6, 0.5, 0.25, -0.35];
    for (e, d) in dual_edges.iter_mut().zip(dir.iter()) {
        e.deriv = *d;
    }
    let hdata = Simplex4::from_squared_edges(dual_edges)
        .hinge_data()
        .expect("valid simplex");
    let schlaefli: f64 = hdata.iter().map(|&(a, th)| a.val * th.deriv).sum();
    println!("  Schläfli residual Σ A_t δθ_t (Dual<f64>): {:.3e}", schlaefli);

    // 4. Dynamic Regge edge relaxation + loop holonomy + Euler–Arnold 4D rigid body.
    let mut world = Universe4D::new_default();
    let e0 = world.total_energy();
    let c1_0 = world.body.casimir_1();
    let c2_0 = world.body.casimir_2_pfaffian();
    let curv_before = world.total_regge_curvature();
    let mut first_a = 0.0;
    let mut last_rep = None;
    for i in 0..40 {
        if let Some(rep) = world.relax_regge_once() {
            if i == 0 {
                first_a = rep.action_before;
            }
            last_rep = Some(rep);
        }
    }
    let curv_after = world.total_regge_curvature();
    let hol = world.primary_holonomy([0.0, 0.0, 1.0, 0.0]);
    for _ in 0..100 {
        world.step(0.01);
    }
    println!("\n  Regge 5-simplex star deficit Σ|ε|: {curv_before:.6} -> {curv_after:.6} rad");
    if let Some(rep) = last_rep {
        println!(
            "  Dynamic Regge relaxation (40 steps): S_reg {first_a:.6} -> {:.6}, ||∇S_R||={:.3e}, Interval={:?}",
            rep.action_after,
            rep.grad_norm,
            world.regge.verify_all_interval(1e-4)
        );
    }
    if let Some(h) = hol {
        println!(
            "  Regge loop holonomy tr(H)=2+2cos(α): α={:.6} rad vs |ε|={:.6} rad (diff={:.2e})",
            h.holonomy_angle,
            h.deficit_angle.abs(),
            (h.holonomy_angle - h.deficit_angle.abs()).abs()
        );
    }
    println!(
        "  Euler–Arnold Casimirs (100 steps): C1 {c1_0:.8}->{:.8}, Pfaffian C2 {c2_0:.8}->{:.8}",
        world.body.casimir_1(),
        world.body.casimir_2_pfaffian()
    );
    println!(
        "  Herglotz contact run (100 steps, γ=0): E0={e0:.6} -> E1={:.6}, action s={:.6}",
        world.total_energy(),
        world.body.action
    );
}
