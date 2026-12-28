//! Exports real physics scene demos computed by Sebastian Engine to JSON for
//! Blender Cycles high-quality rendering and the promotional website.
//!
//! Run with: `cargo run -p sebastian-app -- --export-demos site/data/demos`

use std::fs;
use std::path::Path;

use sebastian_dynamics::{Body4D, GravityMode, Universe4D, step_contact_body};
use sebastian_ga4::{E12, E34, Inertia4, Metric4, Motor4, casimir_norm_sq, casimir_pfaffian, euler_arnold_step};
use sebastian_regge::{ReggeComplex, RelaxParams, Simplex4};
use sebastian_scalar::{Dual, Interval};

use crate::projection::{
    deficit_rgb, initial_star_embedding_4d, project_4d_to_3d_perspective,
    relax_embedding_to_edges, slice_edges_at_w, tesseract,
};

fn fmt_f(x: f64) -> String {
    if x.is_finite() {
        format!("{x:.6}")
    } else {
        "0.0".to_string()
    }
}

fn fmt_vec3(v: [f64; 3]) -> String {
    format!("[{},{},{}]", fmt_f(v[0]), fmt_f(v[1]), fmt_f(v[2]))
}

fn fmt_vec4(v: [f64; 4]) -> String {
    format!(
        "[{},{},{},{}]",
        fmt_f(v[0]),
        fmt_f(v[1]),
        fmt_f(v[2]),
        fmt_f(v[3])
    )
}

fn write_json(path: &Path, body: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, body)
}

/// Exports all built-in scene demos and a live telemetry summary into `out_dir`.
pub fn export_all_demos(out_dir: &Path) -> std::io::Result<()> {
    fs::create_dir_all(out_dir)?;
    export_euler_arnold_demo(&out_dir.join("euler-arnold-4d.json"))?;
    export_regge_star_demo(&out_dir.join("regge-curvature-star.json"))?;
    export_curvature_lattice_demo(&out_dir.join("curvature-dial-ga4.json"))?;
    export_contact_orbits_demo(&out_dir.join("contact-ehrenfest-orbits.json"))?;
    export_telemetry(&out_dir.join("telemetry.json"))?;
    println!("Exported 4 real engine demos + telemetry to {}", out_dir.display());
    Ok(())
}

/// Demo 1: Asymmetric 4D rigid body (tesseract) tumbling via exact Casimir-preserving
/// Euler–Arnold equations on `so(4)`, with `w`-hyperplane slice points.
fn export_euler_arnold_demo(path: &Path) -> std::io::Result<()> {
    let (verts, edges) = tesseract(0.95);
    let sigma = Metric4::Euclidean.e0_sq::<f64>();
    let inertia = Inertia4::new([0.42, 0.88, 1.48, 2.25]);
    let omega0 = [0.75, -0.32, 0.48, 0.25, -0.58, 0.92];
    let mut motor = Motor4::double_rotation(E12, 0.35, E34, -0.22, sigma);
    let mut m = inertia.angular_momentum(omega0);

    let c1_0 = casimir_norm_sq(m);
    let c2_0 = casimir_pfaffian(m);
    let e0 = inertia.kinetic_energy(m);

    // Also compute a matching 4D curved-space orbital ribbon around the tesseract.
    let mut orbiter = Body4D::new([2.15, 0.0, 0.35, 0.15], [0.0, 0.82, 0.0, 0.32], 1.0);
    let orb_mode = GravityMode::CurvedSpace {
        mu: 2.35,
        sigma: 0.45,
        softening: 0.25,
    };

    let num_frames = 120;
    let dt = 0.045;
    let mut frames_json = Vec::with_capacity(num_frames);
    let mut trail_3d = Vec::with_capacity(num_frames);

    for f in 0..num_frames {
        let mut verts3 = Vec::with_capacity(16);
        let mut ws = Vec::with_capacity(16);
        let mut transformed4 = [[0.0_f64; 4]; 16];
        for (i, &v) in verts.iter().enumerate() {
            let tv = motor.transform_point(v, sigma);
            transformed4[i] = tv;
            verts3.push(fmt_vec3(project_4d_to_3d_perspective(tv, 3.25)));
            ws.push(fmt_f(tv[3]));
        }
        let slice_pts: Vec<String> = slice_edges_at_w(&transformed4, &edges, 0.0)
            .into_iter()
            .map(fmt_vec3)
            .collect();

        let p3 = project_4d_to_3d_perspective(orbiter.q, 4.2);
        trail_3d.push(fmt_vec3(p3));

        frames_json.push(format!(
            "{{\"frame\":{},\"t\":{},\"c1\":{},\"c2\":{},\"energy\":{},\"verts3\":[{}],\"w\":[{}],\"slice\":[{}],\"orbiter\":{}}}",
            f,
            fmt_f(f as f64 * dt),
            fmt_f(casimir_norm_sq(m)),
            fmt_f(casimir_pfaffian(m)),
            fmt_f(inertia.kinetic_energy(m)),
            verts3.join(","),
            ws.join(","),
            slice_pts.join(","),
            fmt_vec3(p3),
        ));

        for _ in 0..2 {
            let (nm, nmom) = euler_arnold_step(motor, m, &inertia, dt * 0.5, sigma);
            motor = nm;
            m = nmom;
            step_contact_body(&mut orbiter, dt * 0.5, 0.0, orb_mode, Metric4::Euclidean, 0.0);
        }
    }

    let c1_drift = (casimir_norm_sq(m) - c1_0).abs();
    let c2_drift = (casimir_pfaffian(m) - c2_0).abs();
    let e_drift = (inertia.kinetic_energy(m) - e0).abs();

    let edges_json: Vec<String> = edges.iter().map(|&(a, b)| format!("[{a},{b}]")).collect();
    let json = format!(
        "{{\n  \"slug\": \"euler-arnold-4d\",\n  \"title\": \"4D Euler-Arnold Tumbling Tesseract\",\n  \"subtitle\": \"Asymmetric 6-plane so(4) rigid body with Casimir-preserving rotor conjugation\",\n  \"crates\": [\"sebastian-ga4\", \"sebastian-dynamics\"],\n  \"stats\": {{\n    \"casimir_1\": {},\n    \"casimir_1_drift\": \"{:.2e}\",\n    \"pfaffian_c2\": {},\n    \"pfaffian_c2_drift\": \"{:.2e}\",\n    \"energy_drift\": \"{:.2e}\",\n    \"frames\": {}\n  }},\n  \"edges\": [{}],\n  \"orbit_trail\": [{}],\n  \"frames\": [\n    {}\n  ]\n}}\n",
        fmt_f(c1_0),
        c1_drift,
        fmt_f(c2_0),
        c2_drift,
        e_drift,
        num_frames,
        edges_json.join(","),
        trail_3d.join(","),
        frames_json.join(",\n    ")
    );
    write_json(path, &json)
}

/// Demo 2: Coordinate-free 4D Regge 5-simplex star relaxing under `Dual<f64>` action
/// gradients with exact `SO(4)` holonomy tracking at the interior triangular hinge.
fn export_regge_star_demo(path: &Path) -> std::io::Result<()> {
    let mut star = ReggeComplex::star_around_hinge(5, 1.0);
    let rest_sq = star.edge_len_sq.clone();
    let fixed = star.boundary_fixed_mask();
    let mut pts = initial_star_embedding_4d(star.num_vertices);
    relax_embedding_to_edges(&mut pts, &star.edges, &star.edge_len_sq, 100);

    let hinge_idx = star.hinges.iter().position(|&h| h == [0, 1, 2]).unwrap();
    let num_frames = 96;
    let mut frames_json = Vec::with_capacity(num_frames);

    let mut initial_deficit = 0.0;
    let mut final_deficit = 0.0;
    let mut last_hol_diff = 0.0;

    for f in 0..num_frames {
        // Sweep cosmological constant Λ gently so the hinge breathes between hyperbolic and positive regimes.
        let phase = (f as f64) / (num_frames as f64) * core::f64::consts::TAU;
        let lambda = 0.55 + 1.15 * phase.sin();
        let rep = star.relax_step(
            &rest_sq,
            &fixed,
            RelaxParams {
                lambda,
                step_size: 0.045,
                anchor_stiffness: 1.4,
            },
        );
        relax_embedding_to_edges(&mut pts, &star.edges, &star.edge_len_sq, 8);

        let defs = star.deficit_angles().unwrap_or_default();
        let eps = defs.get(hinge_idx).copied().unwrap_or(0.0);
        if f == 0 {
            initial_deficit = eps;
        }
        final_deficit = eps;

        let hol = star.parallel_transport_around_hinge(hinge_idx, [0.0, 0.0, 1.0, 0.0]);
        let (hol_ang, hol_vec) = if let Some(h) = hol {
            last_hol_diff = (h.holonomy_angle - h.deficit_angle.abs()).abs();
            let vf = h.transported_vectors.last().copied().unwrap_or([0.0, 0.0, 1.0, 0.0]);
            (h.holonomy_angle, [vf[2], vf[3], 0.0])
        } else {
            (0.0, [1.0, 0.0, 0.0])
        };

        let pts3: Vec<String> = pts
            .iter()
            .map(|&p| fmt_vec3(project_4d_to_3d_perspective(p, 3.6)))
            .collect();
        let rgb = deficit_rgb(eps);
        let grad_norm = rep.map(|r| r.grad_norm).unwrap_or(0.0);
        let action = rep.map(|r| r.action_after).unwrap_or(0.0);

        frames_json.push(format!(
            "{{\"frame\":{},\"lambda\":{},\"deficit\":{},\"holonomy_angle\":{},\"action\":{},\"grad_norm\":{},\"hinge_rgb\":[{},{},{}],\"hol_vec\":{},\"pts3\":[{}]}}",
            f,
            fmt_f(lambda),
            fmt_f(eps),
            fmt_f(hol_ang),
            fmt_f(action),
            fmt_f(grad_norm),
            rgb[0],
            rgb[1],
            rgb[2],
            fmt_vec3(hol_vec),
            pts3.join(",")
        ));
    }

    let edges_json: Vec<String> = star
        .edges
        .iter()
        .enumerate()
        .map(|(i, &(u, v))| format!("[{u},{v},{}]", if fixed[i] { 1 } else { 0 }))
        .collect();
    let json = format!(
        "{{\n  \"slug\": \"regge-curvature-star\",\n  \"title\": \"Coordinate-Free 4D Regge Curvature Star\",\n  \"subtitle\": \"5 glued 4-simplices evolving purely from squared edge lengths via Dual-AD action gradients\",\n  \"crates\": [\"sebastian-regge\", \"sebastian-scalar\"],\n  \"stats\": {{\n    \"simplices\": {},\n    \"edges\": {},\n    \"initial_deficit_rad\": {},\n    \"final_deficit_rad\": {},\n    \"holonomy_trace_diff\": \"{:.2e}\",\n    \"interval_status\": \"{:?}\",\n    \"frames\": {}\n  }},\n  \"hinge\": [0,1,2],\n  \"edges\": [{}],\n  \"frames\": [\n    {}\n  ]\n}}\n",
        star.simplices.len(),
        star.edges.len(),
        fmt_f(initial_deficit),
        fmt_f(final_deficit),
        last_hol_diff,
        star.verify_all_interval(1e-4),
        num_frames,
        edges_json.join(","),
        frames_json.join(",\n    ")
    );
    write_json(path, &json)
}

/// Demo 3: Identical 3D/4D grid transformed by the exact same `Motor4::translation`
/// bivector across Hyperbolic (`σ = -1`), Euclidean (`σ = 0`), and Spherical (`σ = +1`).
fn export_curvature_lattice_demo(path: &Path) -> std::io::Result<()> {
    let origin = [0.0, 0.0, 0.0, 0.0];
    let samples = [-1.05, -0.7, -0.35, 0.0, 0.35, 0.7, 1.05];
    let mut edges = Vec::new();
    let n = samples.len();
    for x in 0..n {
        for y in 0..n {
            for z in 0..n {
                let idx = (x * n + y) * n + z;
                if x + 1 < n {
                    edges.push(format!("[{idx},{}]", ((x + 1) * n + y) * n + z));
                }
                if y + 1 < n {
                    edges.push(format!("[{idx},{}]", (x * n + (y + 1)) * n + z));
                }
                if z + 1 < n {
                    edges.push(format!("[{idx},{}]", (x * n + y) * n + (z + 1)));
                }
            }
        }
    }

    let build_points = |metric: Metric4| -> String {
        let sigma = metric.e0_sq::<f64>();
        let mut pts = Vec::with_capacity(n * n * n);
        for &x in &samples {
            for &y in &samples {
                for &z in &samples {
                    // Use pure Motor4::translation for every lattice node!
                    let p = Motor4::translation(x, y, z, 0.0, sigma).transform_point(origin, sigma);
                    let clamped = [
                        p[0].clamp(-2.1, 2.1),
                        p[1].clamp(-2.1, 2.1),
                        p[2].clamp(-2.1, 2.1),
                    ];
                    pts.push(fmt_vec3(clamped));
                }
            }
        }
        pts.join(",")
    };

    let json = format!(
        "{{\n  \"slug\": \"curvature-dial-ga4\",\n  \"title\": \"Cayley-Klein Curvature Dial (H4, E4, S4)\",\n  \"subtitle\": \"The exact same Motor4::translation applied under σ = -1, σ = 0, and σ = +1\",\n  \"crates\": [\"sebastian-ga4\"],\n  \"stats\": {{\n    \"nodes_per_lattice\": {},\n    \"tanh_1\": {},\n    \"euclid_1\": 1.0,\n    \"tan_1\": {}\n  }},\n  \"edges\": [{}],\n  \"lattices\": {{\n    \"hyperbolic\": [{}],\n    \"euclidean\": [{}],\n    \"spherical\": [{}]\n  }}\n}}\n",
        n * n * n,
        fmt_f(1.0_f64.tanh()),
        fmt_f(1.0_f64.tan()),
        edges.join(","),
        build_points(Metric4::Hyperbolic),
        build_points(Metric4::Euclidean),
        build_points(Metric4::Spherical),
    );
    write_json(path, &json)
}

/// Demo 4: Real Herglotz contact dynamics comparing flat 4D `1/r³` instability,
/// curved `σ > 0` orbital confinement, and geometric contact dissipation (`γ = 0.22`).
fn export_contact_orbits_demo(path: &Path) -> std::io::Result<()> {
    let run_track = |mode: GravityMode, gamma: f64, steps: usize, dt: f64| -> (String, f64, f64) {
        let mut b = Body4D::new([1.75, 0.0, 0.35, 0.12], [0.0, 0.88, 0.0, 0.28], 1.0);
        b.use_euler_arnold = false;
        let e0 = b.kinetic_energy()
            + sebastian_dynamics::eval_potential(b.q, mode, 0.0);
        let mut pts = Vec::with_capacity(steps);
        for _ in 0..steps {
            let p3 = project_4d_to_3d_perspective(b.q, 4.8);
            pts.push(fmt_vec3([
                p3[0].clamp(-3.5, 3.5),
                p3[1].clamp(-3.5, 3.5),
                p3[2].clamp(-3.5, 3.5),
            ]));
            step_contact_body(&mut b, dt, gamma, mode, Metric4::Euclidean, 0.0);
        }
        let e1 = b.kinetic_energy()
            + sebastian_dynamics::eval_potential(b.q, mode, 0.0);
        (pts.join(","), e0, e1)
    };

    let (inv_cube, ic0, ic1) = run_track(
        GravityMode::InverseCube4D {
            mu: 2.0,
            softening: 0.2,
        },
        0.0,
        420,
        0.015,
    );
    let (curved, cv0, cv1) = run_track(
        GravityMode::CurvedSpace {
            mu: 2.2,
            sigma: 0.65,
            softening: 0.22,
        },
        0.0,
        420,
        0.015,
    );
    let (damped, dm0, dm1) = run_track(
        GravityMode::Harmonic4D { k: 1.4 },
        0.22,
        420,
        0.015,
    );

    let json = format!(
        "{{\n  \"slug\": \"contact-ehrenfest-orbits\",\n  \"title\": \"Herglotz Contact Orbits & 4D Gravity\",\n  \"subtitle\": \"Comparing flat 4D 1/r3 instability, curved σ-confinement, and geometric contact dissipation\",\n  \"crates\": [\"sebastian-dynamics\", \"sebastian-scalar\"],\n  \"stats\": {{\n    \"steps\": 420,\n    \"inverse_cube_e0\": {},\n    \"inverse_cube_e1\": {},\n    \"curved_e0\": {},\n    \"curved_e1\": {},\n    \"damped_e0\": {},\n    \"damped_e1\": {}\n  }},\n  \"tracks\": {{\n    \"inverse_cube\": [{}],\n    \"curved_confined\": [{}],\n    \"contact_damped\": [{}]\n  }}\n}}\n",
        fmt_f(ic0),
        fmt_f(ic1),
        fmt_f(cv0),
        fmt_f(cv1),
        fmt_f(dm0),
        fmt_f(dm1),
        inv_cube,
        curved,
        damped,
    );
    write_json(path, &json)
}

/// Exports verified live invariants straight from running Sebastian Engine.
fn export_telemetry(path: &Path) -> std::io::Result<()> {
    let origin = [0.0, 0.0, 0.0, 0.0];
    let hyp = Motor4::translation(1.0, 0.0, 0.0, 0.0, -1.0).transform_point(origin, -1.0)[0];
    let euc = Motor4::translation(1.0, 0.0, 0.0, 0.0, 0.0).transform_point(origin, 0.0)[0];
    let sph = Motor4::translation(1.0, 0.0, 0.0, 0.0, 1.0).transform_point(origin, 1.0)[0];

    let iv = Simplex4::from_squared_edges([Interval::around(1.0, 1e-4); 10]).volume4();
    let mut dual_edges = [Dual::constant(1.0); 10];
    let dir = [0.3, -0.5, 0.2, 0.7, -0.4, 0.1, -0.6, 0.5, 0.25, -0.35];
    for (e, d) in dual_edges.iter_mut().zip(dir.iter()) {
        e.deriv = *d;
    }
    let hdata = Simplex4::from_squared_edges(dual_edges).hinge_data().unwrap();
    let schlaefli: f64 = hdata.iter().map(|&(a, th)| a.val * th.deriv).sum();

    let mut world = Universe4D::new_default();
    let e0 = world.total_energy();
    let c1_0 = world.body.casimir_1();
    let c2_0 = world.body.casimir_2_pfaffian();
    for _ in 0..40 {
        world.relax_regge_once();
    }
    let hol = world.primary_holonomy([0.0, 0.0, 1.0, 0.0]).unwrap();
    for _ in 0..100 {
        world.step(0.01);
    }
    let rot_p = Motor4::double_rotation(
        E12,
        core::f64::consts::FRAC_PI_2,
        E34,
        core::f64::consts::FRAC_PI_2,
        0.0,
    )
    .transform_point([1.0, 0.0, 1.0, 0.0], 0.0);

    let json = format!(
        "{{\n  \"curvature\": {{ \"hyperbolic\": {}, \"euclidean\": {}, \"spherical\": {} }},\n  \"double_rotation\": {},\n  \"interval_v4\": {{ \"lo\": {:.8e}, \"hi\": {:.8e}, \"width\": {:.3e} }},\n  \"schlaefli_residual\": \"{:.3e}\",\n  \"holonomy\": {{ \"alpha\": {}, \"deficit\": {}, \"diff\": \"{:.2e}\" }},\n  \"casimirs\": {{ \"c1_before\": {}, \"c1_after\": {}, \"c2_before\": {}, \"c2_after\": {} }},\n  \"contact_energy\": {{ \"e0\": {}, \"e1\": {}, \"action\": {} }},\n  \"regge_interval_status\": \"{:?}\"\n}}\n",
        fmt_f(hyp),
        fmt_f(euc),
        fmt_f(sph),
        fmt_vec4(rot_p),
        iv.lo,
        iv.hi,
        iv.width(),
        schlaefli.abs(),
        fmt_f(hol.holonomy_angle),
        fmt_f(hol.deficit_angle.abs()),
        (hol.holonomy_angle - hol.deficit_angle.abs()).abs(),
        fmt_f(c1_0),
        fmt_f(world.body.casimir_1()),
        fmt_f(c2_0),
        fmt_f(world.body.casimir_2_pfaffian()),
        fmt_f(e0),
        fmt_f(world.total_energy()),
        fmt_f(world.body.action),
        world.regge.verify_all_interval(1e-4)
    );
    write_json(path, &json)
}
