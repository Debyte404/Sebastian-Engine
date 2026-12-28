//! Native desktop telescope built on `eframe` (`wgpu` + `egui` + `winit`).
//! Run with: `cargo run -p sebastian-app --features gui`

use eframe::egui;
use sebastian_dynamics::{GravityMode, Universe4D};
use sebastian_ga4::Metric4;
use sebastian_regge::SimplexStatus;

use crate::projection::{
    deficit_rgb, initial_star_embedding_4d, project_3d_to_2d, project_4d_to_3d_perspective,
    project_4d_to_3d_stereographic, relax_embedding_to_edges, slice_edges_at_w, tesseract,
};

pub fn run_gui() -> eframe::Result<()> {
    let options = eframe::NativeOptions::default();
    eframe::run_native(
        "Sebastian Engine — 4D Curved GA + Regge Telescope",
        options,
        Box::new(|_cc| Ok(Box::new(TelescopeApp::default()))),
    )
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum GravityChoice {
    InverseCube4D,
    CurvedSpace,
    ReggeDeficit,
    Harmonic4D,
}

struct TelescopeApp {
    world: Universe4D,
    /// Display-only 4D embedding for the coordinate-free Regge complex.
    regge_pts: Vec<[f64; 4]>,
    show_tesseract: bool,
    show_regge_network: bool,
    running: bool,
    sigma_slider: f64,
    w_slice: f64,
    stereographic: bool,
    gravity_choice: GravityChoice,
    yaw: f64,
    pitch: f64,
}

impl Default for TelescopeApp {
    fn default() -> Self {
        let world = Universe4D::new_default();
        let mut regge_pts = initial_star_embedding_4d(world.regge.num_vertices);
        relax_embedding_to_edges(&mut regge_pts, &world.regge.edges, &world.regge.edge_len_sq, 60);
        Self {
            world,
            regge_pts,
            show_tesseract: true,
            show_regge_network: true,
            running: true,
            sigma_slider: 0.0,
            w_slice: 0.0,
            stereographic: false,
            gravity_choice: GravityChoice::CurvedSpace,
            yaw: 0.55,
            pitch: 0.35,
        }
    }
}

impl TelescopeApp {
    fn sync_params(&mut self) {
        self.world.metric = Metric4::Custom(self.sigma_slider);
        self.world.gravity = match self.gravity_choice {
            GravityChoice::InverseCube4D => GravityMode::InverseCube4D {
                mu: 2.2,
                softening: 0.25,
            },
            GravityChoice::CurvedSpace => GravityMode::CurvedSpace {
                mu: 2.2,
                sigma: self.sigma_slider,
                softening: 0.25,
            },
            GravityChoice::ReggeDeficit => GravityMode::ReggeDeficit {
                coupling: 1.0,
                softening: 0.25,
            },
            GravityChoice::Harmonic4D => GravityMode::Harmonic4D { k: 1.6 },
        };
    }

    fn rebuild_regge_star(&mut self, ring_len: usize) {
        self.world.set_regge_star(ring_len);
        self.regge_pts = initial_star_embedding_4d(self.world.regge.num_vertices);
        relax_embedding_to_edges(
            &mut self.regge_pts,
            &self.world.regge.edges,
            &self.world.regge.edge_len_sq,
            60,
        );
    }
}

impl eframe::App for TelescopeApp {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        self.sync_params();
        if self.running {
            for _ in 0..2 {
                self.world.step(0.008);
            }
        }
        // Keep the display-only 4D embedding synced with the coordinate-free Regge edge lengths.
        relax_embedding_to_edges(
            &mut self.regge_pts,
            &self.world.regge.edges,
            &self.world.regge.edge_len_sq,
            if self.world.regge_relax_enabled { 6 } else { 1 },
        );
        ui.ctx().request_repaint();

        egui::Panel::right("controls").show(ui, |ui| {
            egui::ScrollArea::vertical().show(ui, |ui| {
                ui.heading("Sebastian Engine");
                ui.label("4D Cayley–Klein GA + Regge Spacetime");
                ui.separator();

                ui.horizontal(|ui| {
                    if ui
                        .button(if self.running { "Pause" } else { "Resume" })
                        .clicked()
                    {
                        self.running = !self.running;
                    }
                    if ui.button("Reset").clicked() {
                        *self = Self::default();
                    }
                });

                ui.separator();
                ui.label("Layers");
                ui.checkbox(&mut self.show_tesseract, "4D Tesseract (GA Motor)");
                ui.checkbox(&mut self.show_regge_network, "Regge 4-Simplex Hinges");
                ui.checkbox(&mut self.stereographic, "Stereographic S³ projection");

                ui.separator();
                ui.label("Curvature σ = e₀² (-1 H⁴ | 0 E⁴ | +1 S⁴)");
                ui.add(egui::Slider::new(&mut self.sigma_slider, -1.0..=1.0));
                ui.label("Herglotz contact dissipation γ");
                ui.add(egui::Slider::new(&mut self.world.gamma, 0.0..=1.2));
                ui.label("w-hyperplane slice");
                ui.add(egui::Slider::new(&mut self.w_slice, -1.2..=1.2));

                ui.separator();
                ui.label("Regge Edge Relaxation (Coordinate-Free)");
                ui.horizontal(|ui| {
                    for (label, n) in [("3-star (+ε)", 3), ("4-star (+ε)", 4), ("5-star (−ε)", 5)] {
                        if ui
                            .selectable_label(self.world.regge_ring_len == n, label)
                            .clicked()
                        {
                            self.rebuild_regge_star(n);
                        }
                    }
                });
                ui.checkbox(&mut self.world.regge_relax_enabled, "Live Dual-AD relaxation");
                if ui.button("Single relax step").clicked() {
                    self.world.relax_regge_once();
                }
                ui.add(
                    egui::Slider::new(&mut self.world.regge_params.lambda, -2.0..=2.0)
                        .text("Λ (cosmo)"),
                );
                ui.add(
                    egui::Slider::new(&mut self.world.regge_params.anchor_stiffness, 0.2..=5.0)
                        .text("Anchor k"),
                );
                ui.add(
                    egui::Slider::new(&mut self.world.regge_params.step_size, 0.005..=0.1)
                        .text("Step η"),
                );

                ui.separator();
                ui.label("4D Gravity Mode");
                ui.radio_value(
                    &mut self.gravity_choice,
                    GravityChoice::InverseCube4D,
                    "Flat 4D 1/r³ (Ehrenfest unstable)",
                );
                ui.radio_value(
                    &mut self.gravity_choice,
                    GravityChoice::CurvedSpace,
                    "Curved σ-space geodesic",
                );
                ui.radio_value(
                    &mut self.gravity_choice,
                    GravityChoice::ReggeDeficit,
                    "Regge simplex deficit angle",
                );
                ui.radio_value(
                    &mut self.gravity_choice,
                    GravityChoice::Harmonic4D,
                    "4D Harmonic (contact test)",
                );

                ui.separator();
                ui.label("4D Euler–Arnold Rigid Body (so(4))");
                ui.checkbox(
                    &mut self.world.body.use_euler_arnold,
                    "Euler–Arnold inertia tumbling",
                );
                let mut spin_changed = false;
                spin_changed |= ui
                    .add(
                        egui::Slider::new(&mut self.world.body.spin.rot[0], -2.0..=2.0)
                            .text("E12 (XY)"),
                    )
                    .changed();
                spin_changed |= ui
                    .add(
                        egui::Slider::new(&mut self.world.body.spin.rot[5], -2.0..=2.0)
                            .text("E34 (ZW)"),
                    )
                    .changed();
                spin_changed |= ui
                    .add(
                        egui::Slider::new(&mut self.world.body.spin.rot[2], -2.0..=2.0)
                            .text("E14 (XW)"),
                    )
                    .changed();
                if spin_changed {
                    self.world.body.sync_momentum_from_spin();
                }

                ui.separator();
                let validity = self.world.regge.verify_all_interval(1e-4);
                let validity_str = match validity {
                    SimplexStatus::Valid => "Valid (Interval)",
                    SimplexStatus::Uncertain => "Uncertain",
                    SimplexStatus::Degenerate => "Degenerate!",
                };
                ui.monospace(format!("t         : {:.2}", self.world.time));
                ui.monospace(format!("E_total   : {:.5}", self.world.total_energy()));
                ui.monospace(format!("action s  : {:.5}", self.world.body.action));
                ui.monospace(format!("Casimir C1: {:.6}", self.world.body.casimir_1()));
                ui.monospace(format!(
                    "Pfaff  C2 : {:.6}",
                    self.world.body.casimir_2_pfaffian()
                ));
                ui.monospace(format!(
                    "Regge Σ|ε|: {:.4} rad",
                    self.world.total_regge_curvature()
                ));
                ui.monospace(format!("Simplices : {validity_str}"));
                if let Some(rep) = self.world.last_relax {
                    ui.monospace(format!("||∇S_R||  : {:.3e}", rep.grad_norm));
                    ui.monospace(format!("S_reg     : {:.5}", rep.action_after));
                }

                if let Some(hol) = self.world.primary_holonomy([0.0, 0.0, 1.0, 0.0]) {
                    ui.separator();
                    ui.label("Parallel-Transport Holonomy Compass");
                    ui.monospace(format!(
                        "α_hol: {:.4} | ε: {:+.4} rad",
                        hol.holonomy_angle, hol.deficit_angle
                    ));
                    let (resp, cp) =
                        ui.allocate_painter(egui::vec2(130.0, 96.0), egui::Sense::hover());
                    let r = resp.rect;
                    let c = r.center();
                    let rad = 36.0;
                    cp.circle_stroke(
                        c,
                        rad,
                        egui::Stroke::new(1.0, egui::Color32::from_rgb(70, 90, 118)),
                    );
                    // Initial normal vector (cyan, +x on compass).
                    cp.line_segment(
                        [c, egui::pos2(c.x + rad, c.y)],
                        egui::Stroke::new(2.0, egui::Color32::from_rgb(96, 195, 220)),
                    );
                    // Vector after 1 closed loop around the 4-simplex hinge (colored by deficit).
                    let vf = hol
                        .transported_vectors
                        .last()
                        .copied()
                        .unwrap_or([0.0, 0.0, 1.0, 0.0]);
                    let [cr, cg, cb] = deficit_rgb(hol.deficit_angle);
                    let end = egui::pos2(c.x + vf[2] as f32 * rad, c.y - vf[3] as f32 * rad);
                    cp.line_segment(
                        [c, end],
                        egui::Stroke::new(2.6, egui::Color32::from_rgb(cr, cg, cb)),
                    );
                    cp.circle_filled(end, 3.5, egui::Color32::from_rgb(cr, cg, cb));
                }
            });
        });

        egui::CentralPanel::default().show(ui, |ui| {
            let rect = ui.max_rect();
            let response = ui.allocate_rect(rect, egui::Sense::drag());
            if response.dragged() {
                let d = response.drag_delta();
                self.yaw += d.x as f64 * 0.008;
                self.pitch = (self.pitch + d.y as f64 * 0.008).clamp(-1.4, 1.4);
            }

            let painter = ui.painter_at(rect);
            painter.rect_filled(rect, 0.0, egui::Color32::from_rgb(12, 16, 24));
            let center = [rect.center().x as f64, rect.center().y as f64];
            let scale = rect.height().min(rect.width()) as f64 * 0.24;

            let proj4 = |p: [f64; 4]| {
                if self.stereographic {
                    project_4d_to_3d_stereographic(p)
                } else {
                    project_4d_to_3d_perspective(p, 3.0)
                }
            };

            // 1. Render coordinate-free Regge 4-simplex hinge network colored by deficit angle ε.
            if self.show_regge_network
                && let Some(deficits) = self.world.regge.deficit_angles()
            {
                    let proj_pts: Vec<egui::Pos2> = self
                        .regge_pts
                        .iter()
                        .map(|&p| {
                            let p2 = project_3d_to_2d(proj4(p), self.yaw, self.pitch, scale * 1.15, center);
                            egui::pos2(p2[0] as f32, p2[1] as f32)
                        })
                        .collect();

                    // Outer skeleton edges (subtle slate).
                    for (ei, &(u, v)) in self.world.regge.edges.iter().enumerate() {
                        let color = if self.world.regge_fixed[ei] {
                            egui::Color32::from_rgba_unmultiplied(120, 140, 168, 95)
                        } else {
                            egui::Color32::from_rgba_unmultiplied(245, 220, 140, 210)
                        };
                        painter.line_segment(
                            [proj_pts[u], proj_pts[v]],
                            egui::Stroke::new(if self.world.regge_fixed[ei] { 1.1 } else { 2.6 }, color),
                        );
                    }

                    // Interior triangular hinges filled & outlined using diverging deficit colormap.
                    for (hi, &hinge) in self.world.regge.hinges.iter().enumerate() {
                        if !self.world.regge_is_interior_check(hi) {
                            continue;
                        }
                        let eps = deficits[hi];
                        let [r, g, b] = deficit_rgb(eps);
                        let fill = egui::Color32::from_rgba_unmultiplied(r, g, b, 92);
                        let stroke = egui::Color32::from_rgb(r, g, b);
                        let tri = vec![proj_pts[hinge[0]], proj_pts[hinge[1]], proj_pts[hinge[2]]];
                        painter.add(egui::Shape::convex_polygon(
                            tri,
                            fill,
                            egui::Stroke::new(2.8, stroke),
                        ));
                    }

                    // Vertices of the Regge star.
                    for (vi, &pos) in proj_pts.iter().enumerate() {
                        let col = if vi < 3 {
                            egui::Color32::from_rgb(255, 232, 160)
                        } else {
                            egui::Color32::from_rgb(150, 175, 210)
                        };
                        painter.circle_filled(pos, if vi < 3 { 4.5 } else { 3.0 }, col);
                    }
            }

            // 2. Render double-rotating 4D tesseract (GA Motor4) + w-slice points.
            if self.show_tesseract {
                let (verts, edges) = tesseract(0.85);
                let sigma = self.world.metric.e0_sq::<f64>();
                let transformed: Vec<[f64; 4]> = verts
                    .iter()
                    .map(|&v| self.world.body.motor.transform_point(v, sigma))
                    .collect();

                for &(a, b) in &edges {
                    let pa = project_3d_to_2d(proj4(transformed[a]), self.yaw, self.pitch, scale, center);
                    let pb = project_3d_to_2d(proj4(transformed[b]), self.yaw, self.pitch, scale, center);
                    painter.line_segment(
                        [
                            egui::pos2(pa[0] as f32, pa[1] as f32),
                            egui::pos2(pb[0] as f32, pb[1] as f32),
                        ],
                        egui::Stroke::new(1.5, egui::Color32::from_rgb(88, 166, 255)),
                    );
                }

                for sp in slice_edges_at_w(&transformed, &edges, self.w_slice) {
                    let p2 = project_3d_to_2d(sp, self.yaw, self.pitch, scale, center);
                    painter.circle_filled(
                        egui::pos2(p2[0] as f32, p2[1] as f32),
                        4.0,
                        egui::Color32::from_rgb(255, 198, 92),
                    );
                }
            }

            // 3. Orbiting 4D body trail.
            for win in self.world.trail.windows(2) {
                let p0 = project_3d_to_2d(proj4(win[0]), self.yaw, self.pitch, scale, center);
                let p1 = project_3d_to_2d(proj4(win[1]), self.yaw, self.pitch, scale, center);
                painter.line_segment(
                    [
                        egui::pos2(p0[0] as f32, p0[1] as f32),
                        egui::pos2(p1[0] as f32, p1[1] as f32),
                    ],
                    egui::Stroke::new(1.8, egui::Color32::from_rgb(104, 224, 168)),
                );
            }
        });
    }
}

trait ReggeUiExt {
    fn regge_is_interior_check(&self, hi: usize) -> bool;
}

impl ReggeUiExt for Universe4D {
    fn regge_is_interior_check(&self, hi: usize) -> bool {
        self.regge.is_interior_hinge.get(hi).copied().unwrap_or(false)
    }
}
