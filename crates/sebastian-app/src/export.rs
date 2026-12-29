//! Exports real physics scene demos computed by Sebastian Engine to JSON for
//! Blender Cycles high-quality rendering, the Blender addon, and the promotional website.
//!
//! Run with: `cargo run -p sebastian-app -- --export-demos site/data/demos`
//! Single scene: `cargo run -p sebastian-app -- --export-scene wrecking-ball out.json`

use std::fs;
use std::path::Path;

use sebastian_dynamics::scenes::{ClothMesh, OrbitSystem, WaterSim, WreckingBallSim};
use sebastian_dynamics::{Body4D, GravityMode, Universe4D, step_contact_body};
use sebastian_ga4::{
    E12, E34, Inertia4, Metric4, Motor4, casimir_norm_sq, casimir_pfaffian, euler_arnold_step,
};
use sebastian_regge::{ReggeComplex, RelaxParams, Simplex4};
use sebastian_scalar::{Dual, Interval};

use crate::projection::{
    deficit_rgb, initial_star_embedding_4d, project_4d_to_3d_perspective,
    relax_embedding_to_edges, slice_edges_at_w, tesseract,
};

fn fmt_f(x: f64) -> String {
    if x.is_finite() {
        format!("{x:.4}")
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

/// Exports a single named scene demo (used by the Blender addon CLI bridge).
pub fn export_single_scene(scene: &str, out_path: &Path) -> std::io::Result<()> {
    match scene {
        "wrecking-ball" => export_wrecking_ball_demo(out_path),
        "fabric-cut" => export_fabric_cut_demo(out_path),
        "two-body-orbit" => export_two_body_demo(out_path),
        "three-body" => export_three_body_demo(out_path),
        "water-particles" => export_water_particles_demo(out_path),
        "euler-arnold-4d" => export_euler_arnold_demo(out_path),
        "regge-curvature-star" => export_regge_star_demo(out_path),
        other => Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            format!("Unknown scene '{other}'"),
        )),
    }
}

/// Exports all 5 classic physics demos + 2 exotic 4D/Regge demos + telemetry summary.
pub fn export_all_demos(out_dir: &Path) -> std::io::Result<()> {
    fs::create_dir_all(out_dir)?;
    export_wrecking_ball_demo(&out_dir.join("wrecking-ball.json"))?;
    export_fabric_cut_demo(&out_dir.join("fabric-cut.json"))?;
    export_two_body_demo(&out_dir.join("two-body-orbit.json"))?;
    export_three_body_demo(&out_dir.join("three-body.json"))?;
    export_water_particles_demo(&out_dir.join("water-particles.json"))?;
    export_euler_arnold_demo(&out_dir.join("euler-arnold-4d.json"))?;
    export_regge_star_demo(&out_dir.join("regge-curvature-star.json"))?;
    export_telemetry(&out_dir.join("telemetry.json"))?;
    println!(
        "Exported 7 real engine demos + telemetry to {}",
        out_dir.display()
    );
    Ok(())
}

/// Classic Demo 1: Heavy steel wrecking ball demolishing a staggered masonry brick wall.
fn export_wrecking_ball_demo(path: &Path) -> std::io::Result<()> {
    let mut sim = WreckingBallSim::new_default();
    let num_frames = 110;
    let dt = 1.0 / 36.0;
    let mut frames_json = Vec::with_capacity(num_frames);

    for f in 0..num_frames {
        let bricks_json: Vec<String> = sim
            .bricks
            .iter()
            .map(|b| format!("{{\"p\":{},\"q\":{}}}", fmt_vec3(b.pos), fmt_vec4(b.quat)))
            .collect();
        frames_json.push(format!(
            "{{\"frame\":{},\"t\":{},\"ball\":{},\"displaced\":{},\"bricks\":[{}]}}",
            f,
            fmt_f(sim.time),
            fmt_vec3(sim.ball_pos),
            sim.bricks_displaced(),
            bricks_json.join(",")
        ));
        sim.step(dt);
    }

    let brick_meta: Vec<String> = sim
        .bricks
        .iter()
        .map(|b| format!("{{\"h\":{},\"c\":{}}}", fmt_vec3(b.half), b.color_idx))
        .collect();

    let json = format!(
        "{{\n  \"slug\": \"wrecking-ball\",\n  \"category\": \"classic\",\n  \"title\": \"Wrecking ball vs brick wall\",\n  \"subtitle\": \"Heavy pendulum steel ball shattering a 33-brick staggered masonry wall with rigid impulses and spin\",\n  \"crates\": [\"sebastian-dynamics\"],\n  \"stats\": {{\n    \"bricks\": {},\n    \"bricks_displaced\": {},\n    \"ball_mass_kg\": {},\n    \"frames\": {}\n  }},\n  \"pivot\": {},\n  \"ball_radius\": {},\n  \"brick_meta\": [{}],\n  \"frames\": [\n    {}\n  ]\n}}\n",
        sim.bricks.len(),
        sim.bricks_displaced(),
        fmt_f(sim.ball_mass),
        num_frames,
        fmt_vec3(sim.pivot),
        fmt_f(sim.ball_radius),
        brick_meta.join(","),
        frames_json.join(",\n    ")
    );
    write_json(path, &json)
}

/// Classic Demo 2: Pinned woven cloth sheet sliced open across the middle by a razor pass.
fn export_fabric_cut_demo(path: &Path) -> std::io::Result<()> {
    let cols = 16;
    let rows = 12;
    let mut cloth = ClothMesh::new_default(cols, rows);
    // Pre-settle gently so frame 0 already hangs under gravity.
    for _ in 0..18 {
        cloth.step(1.0 / 60.0);
    }

    let num_frames = 100;
    let dt = 1.0 / 48.0;
    let mut frames_json = Vec::with_capacity(num_frames);

    for f in 0..num_frames {
        // Sweep a live cutting blade across the center between frames 16 and 52.
        let mut blade_active = false;
        let mut blade_pos = [-2.0, 1.5, 0.08];
        if (16..=52).contains(&f) {
            blade_active = true;
            let u = (f - 16) as f64 / 36.0;
            let bx = -1.75 + u * 3.5;
            let by = 1.58 - 0.16 * (u * core::f64::consts::PI).sin();
            blade_pos = [bx, by, 0.08];
            cloth.cut_at_xy(bx, by, 0.24);
        }
        cloth.blade_active = blade_active;
        cloth.blade_pos = blade_pos;

        let verts: Vec<String> = cloth.pos.iter().map(|&p| fmt_vec3(p)).collect();
        let tris: Vec<String> = cloth
            .intact_triangles()
            .into_iter()
            .map(|t| format!("[{},{},{}]", t[0], t[1], t[2]))
            .collect();

        frames_json.push(format!(
            "{{\"frame\":{},\"t\":{},\"alive_springs\":{},\"cuts\":{},\"blade_active\":{},\"blade\":{},\"verts\":[{}],\"tris\":[{}]}}",
            f,
            fmt_f(cloth.time),
            cloth.alive_springs(),
            cloth.cuts_made,
            if blade_active { "true" } else { "false" },
            fmt_vec3(blade_pos),
            verts.join(","),
            tris.join(",")
        ));

        for _ in 0..2 {
            cloth.step(dt);
        }
    }

    let json = format!(
        "{{\n  \"slug\": \"fabric-cut\",\n  \"category\": \"classic\",\n  \"title\": \"Fabric simulation with live cuts\",\n  \"subtitle\": \"Mass-spring woven cloth tearing apart as a moving blade severs structural and shear links\",\n  \"crates\": [\"sebastian-dynamics\"],\n  \"stats\": {{\n    \"vertices\": {},\n    \"total_springs\": {},\n    \"severed_links\": {},\n    \"frames\": {}\n  }},\n  \"cols\": {},\n  \"rows\": {},\n  \"frames\": [\n    {}\n  ]\n}}\n",
        cloth.pos.len(),
        cloth.springs.len(),
        cloth.cuts_made,
        num_frames,
        cols,
        rows,
        frames_json.join(",\n    ")
    );
    write_json(path, &json)
}

/// Classic Demo 3: 2-body unequal-mass mutual orbit (binary star + planet).
fn export_two_body_demo(path: &Path) -> std::io::Result<()> {
    let mut sys = OrbitSystem::two_body_default();
    let e0 = sys.total_energy();
    let num_frames = 140;
    let dt = 0.045;
    let mut frames_json = Vec::with_capacity(num_frames);

    for f in 0..num_frames {
        let bs: Vec<String> = sys.bodies.iter().map(|b| fmt_vec3(b.pos)).collect();
        frames_json.push(format!(
            "{{\"frame\":{},\"t\":{},\"energy\":{},\"bodies\":[{}]}}",
            f,
            fmt_f(sys.time),
            fmt_f(sys.total_energy()),
            bs.join(",")
        ));
        sys.step(dt);
    }

    let radii: Vec<String> = sys.bodies.iter().map(|b| fmt_f(b.radius)).collect();
    let masses: Vec<String> = sys.bodies.iter().map(|b| fmt_f(b.mass)).collect();
    let e_drift = (sys.total_energy() - e0).abs();

    let json = format!(
        "{{\n  \"slug\": \"two-body-orbit\",\n  \"category\": \"classic\",\n  \"title\": \"Two bodies orbiting\",\n  \"subtitle\": \"Mutual gravitational binary system integrated with symplectic splitting for bounded long-term orbits\",\n  \"crates\": [\"sebastian-dynamics\", \"sebastian-scalar\"],\n  \"stats\": {{\n    \"bodies\": 2,\n    \"energy_0\": {},\n    \"energy_drift\": \"{:.2e}\",\n    \"frames\": {}\n  }},\n  \"radii\": [{}],\n  \"masses\": [{}],\n  \"frames\": [\n    {}\n  ]\n}}\n",
        fmt_f(e0),
        e_drift,
        num_frames,
        radii.join(","),
        masses.join(","),
        frames_json.join(",\n    ")
    );
    write_json(path, &json)
}

/// Classic Demo 4: Chaotic 3-body gravitational choreography.
fn export_three_body_demo(path: &Path) -> std::io::Result<()> {
    let mut sys = OrbitSystem::three_body_default();
    let e0 = sys.total_energy();
    let num_frames = 180;
    let dt = 0.055;
    let mut frames_json = Vec::with_capacity(num_frames);

    for f in 0..num_frames {
        let bs: Vec<String> = sys.bodies.iter().map(|b| fmt_vec3(b.pos)).collect();
        frames_json.push(format!(
            "{{\"frame\":{},\"t\":{},\"energy\":{},\"bodies\":[{}]}}",
            f,
            fmt_f(sys.time),
            fmt_f(sys.total_energy()),
            bs.join(",")
        ));
        sys.step(dt);
    }

    let radii: Vec<String> = sys.bodies.iter().map(|b| fmt_f(b.radius)).collect();
    let masses: Vec<String> = sys.bodies.iter().map(|b| fmt_f(b.mass)).collect();
    let e_drift = (sys.total_energy() - e0).abs();

    let json = format!(
        "{{\n  \"slug\": \"three-body\",\n  \"category\": \"classic\",\n  \"title\": \"Three-body problem\",\n  \"subtitle\": \"Perturbed Chenciner-Montgomery figure-eight choreography evolving into braided gravitational chaos\",\n  \"crates\": [\"sebastian-dynamics\", \"sebastian-scalar\"],\n  \"stats\": {{\n    \"bodies\": 3,\n    \"energy_0\": {},\n    \"energy_drift\": \"{:.2e}\",\n    \"frames\": {}\n  }},\n  \"radii\": [{}],\n  \"masses\": [{}],\n  \"frames\": [\n    {}\n  ]\n}}\n",
        fmt_f(e0),
        e_drift,
        num_frames,
        radii.join(","),
        masses.join(","),
        frames_json.join(",\n    ")
    );
    write_json(path, &json)
}

/// Classic Demo 5: Water physics using glossy SPH particle balls crashing around a pillar.
fn export_water_particles_demo(path: &Path) -> std::io::Result<()> {
    let mut sim = WaterSim::new_default();
    let num_frames = 96;
    let dt = 1.0 / 34.0;
    let mut frames_json = Vec::with_capacity(num_frames);

    for f in 0..num_frames {
        let ps: Vec<String> = sim.particles.iter().map(|p| fmt_vec3(p.pos)).collect();
        frames_json.push(format!(
            "{{\"frame\":{},\"t\":{},\"avg_speed\":{},\"particles\":[{}]}}",
            f,
            fmt_f(sim.time),
            fmt_f(sim.avg_speed()),
            ps.join(",")
        ));
        sim.step(dt);
    }

    let json = format!(
        "{{\n  \"slug\": \"water-particles\",\n  \"category\": \"classic\",\n  \"title\": \"Water particle liquid simulation\",\n  \"subtitle\": \"225 SPH liquid spheres crashing across a tank around a brass deflector pillar with pressure and viscosity\",\n  \"crates\": [\"sebastian-dynamics\"],\n  \"stats\": {{\n    \"particles\": {},\n    \"viscosity\": {},\n    \"rest_density\": {},\n    \"frames\": {}\n  }},\n  \"tank_half\": [{},{}],\n  \"particle_radius\": {},\n  \"pillar\": {},\n  \"frames\": [\n    {}\n  ]\n}}\n",
        sim.particles.len(),
        fmt_f(sim.viscosity),
        fmt_f(sim.rest_density),
        num_frames,
        fmt_f(sim.tank_half[0]),
        fmt_f(sim.tank_half[1]),
        fmt_f(sim.particle_radius),
        fmt_vec3(sim.pillar),
        frames_json.join(",\n    ")
    );
    write_json(path, &json)
}

/// Bonus Core Demo 6: Asymmetric 4D Euler-Arnold tumbling tesseract.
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
        "{{\n  \"slug\": \"euler-arnold-4d\",\n  \"category\": \"core\",\n  \"title\": \"4D Euler-Arnold tesseract\",\n  \"subtitle\": \"Asymmetric 6-plane so(4) rigid body with Casimir-preserving rotor conjugation\",\n  \"crates\": [\"sebastian-ga4\", \"sebastian-dynamics\"],\n  \"stats\": {{\n    \"casimir_1\": {},\n    \"casimir_1_drift\": \"{:.2e}\",\n    \"pfaffian_c2\": {},\n    \"pfaffian_c2_drift\": \"{:.2e}\",\n    \"energy_drift\": \"{:.2e}\",\n    \"frames\": {}\n  }},\n  \"edges\": [{}],\n  \"orbit_trail\": [{}],\n  \"frames\": [\n    {}\n  ]\n}}\n",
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

/// Bonus Core Demo 7: Coordinate-free 4D Regge 5-simplex star.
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
        "{{\n  \"slug\": \"regge-curvature-star\",\n  \"category\": \"core\",\n  \"title\": \"Regge 4-simplex curvature star\",\n  \"subtitle\": \"Coordinate-free 4-simplices evolving via Dual-AD action gradients with SO(4) holonomy tracking\",\n  \"crates\": [\"sebastian-regge\", \"sebastian-scalar\"],\n  \"stats\": {{\n    \"simplices\": {},\n    \"edges\": {},\n    \"initial_deficit_rad\": {},\n    \"final_deficit_rad\": {},\n    \"holonomy_trace_diff\": \"{:.2e}\",\n    \"interval_status\": \"{:?}\",\n    \"frames\": {}\n  }},\n  \"hinge\": [0,1,2],\n  \"edges\": [{}],\n  \"frames\": [\n    {}\n  ]\n}}\n",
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
