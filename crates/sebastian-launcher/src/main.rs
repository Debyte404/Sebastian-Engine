//! Sebastian Engine Launcher — Native cross-platform desktop app (Windows `.exe`, Linux, macOS).
//!
//! Run interactively with:
//!   cargo run --release -p sebastian-launcher
//!
//! Provides a tactile skeuomorphic rack-instrument UI to browse, simulate, slice, orbit,
//! and inspect all 5 classic physics demos + the 2 core 4D/Regge engine showcases live:
//!   1. Wrecking Ball vs Brick Wall
//!   2. Fabric Cloth Simulation with Live Cuts (click/drag in viewport or hit Slice!)
//!   3. Two-Body Binary Orbit
//!   4. Three-Body Problem
//!   5. Water Particle Liquid Tank (225 SPH balls)
//!   6. 4D Euler-Arnold Tumbling Tesseract
//!   7. Coordinate-Free Regge Curvature Star

use eframe::egui;
use sebastian_dynamics::Universe4D;
use sebastian_dynamics::scenes::{ClothMesh, OrbitSystem, WaterSim, WreckingBallSim};
use sebastian_ga4::Metric4;

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("Sebastian Engine Launcher")
            .with_inner_size([1280.0, 760.0])
            .with_min_inner_size([900.0, 560.0]),
        ..Default::default()
    };
    eframe::run_native(
        "Sebastian Engine Launcher",
        options,
        Box::new(|cc| {
            apply_hardware_theme(&cc.egui_ctx);
            Ok(Box::new(LauncherApp::default()))
        }),
    )
}

fn apply_hardware_theme(ctx: &egui::Context) {
    let mut style = (*ctx.global_style()).clone();
    style.visuals = egui::Visuals::dark();
    style.visuals.panel_fill = egui::Color32::from_rgb(22, 24, 29);
    style.visuals.window_fill = egui::Color32::from_rgb(17, 19, 23);
    style.visuals.widgets.inactive.bg_fill = egui::Color32::from_rgb(35, 38, 46);
    style.visuals.widgets.hovered.bg_fill = egui::Color32::from_rgb(47, 51, 61);
    style.visuals.widgets.active.bg_fill = egui::Color32::from_rgb(212, 149, 67);
    style.visuals.selection.bg_fill = egui::Color32::from_rgb(190, 128, 52);
    style.visuals.widgets.inactive.corner_radius = egui::CornerRadius::same(6);
    style.visuals.widgets.hovered.corner_radius = egui::CornerRadius::same(6);
    style.visuals.widgets.active.corner_radius = egui::CornerRadius::same(6);
    ctx.set_global_style(style);
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ActiveDemo {
    WreckingBall,
    FabricCut,
    TwoBody,
    ThreeBody,
    WaterParticles,
    Tesseract4D,
    ReggeStar,
}

impl ActiveDemo {
    const ALL: [Self; 7] = [
        Self::WreckingBall,
        Self::FabricCut,
        Self::TwoBody,
        Self::ThreeBody,
        Self::WaterParticles,
        Self::Tesseract4D,
        Self::ReggeStar,
    ];

    fn title(self) -> &'static str {
        match self {
            Self::WreckingBall => "01  Wrecking Ball",
            Self::FabricCut => "02  Fabric Cut",
            Self::TwoBody => "03  2-Body Orbit",
            Self::ThreeBody => "04  3-Body Problem",
            Self::WaterParticles => "05  Water Particles",
            Self::Tesseract4D => "06  4D Tesseract",
            Self::ReggeStar => "07  Regge Star",
        }
    }

    fn summary(self) -> &'static str {
        match self {
            Self::WreckingBall => "Steel pendulum smashing a 33-brick masonry wall with impulse spin.",
            Self::FabricCut => "Mass-spring cloth with live blade slicing. Drag right-click or press Slice!",
            Self::TwoBody => "Unequal-mass binary star system integrated with symplectic splitting.",
            Self::ThreeBody => "Chaotic figure-eight choreography with bounded Hamiltonian drift.",
            Self::WaterParticles => "225 SPH liquid spheres colliding around a brass deflector pillar.",
            Self::Tesseract4D => "Asymmetric so(4) rigid body preserving C1 and Pfaffian C2 Casimirs.",
            Self::ReggeStar => "Coordinate-free 4-simplices relaxing under Dual-AD action gradients.",
        }
    }
}

struct LauncherApp {
    active: ActiveDemo,
    playing: bool,
    speed: f32,
    yaw: f64,
    pitch: f64,
    zoom: f64,
    wrecking: WreckingBallSim,
    cloth: ClothMesh,
    two_body: OrbitSystem,
    three_body: OrbitSystem,
    water: WaterSim,
    universe4d: Universe4D,
    slice_cursor: f64,
}

impl Default for LauncherApp {
    fn default() -> Self {
        Self {
            active: ActiveDemo::WreckingBall,
            playing: true,
            speed: 1.0,
            yaw: 0.65,
            pitch: 0.28,
            zoom: 1.0,
            wrecking: WreckingBallSim::new_default(),
            cloth: ClothMesh::new_default(16, 12),
            two_body: OrbitSystem::two_body_default(),
            three_body: OrbitSystem::three_body_default(),
            water: WaterSim::new_default(),
            universe4d: Universe4D::new_default(),
            slice_cursor: -1.6,
        }
    }
}

impl LauncherApp {
    fn reset_active(&mut self) {
        match self.active {
            ActiveDemo::WreckingBall => self.wrecking = WreckingBallSim::new_default(),
            ActiveDemo::FabricCut => {
                self.cloth = ClothMesh::new_default(16, 12);
                self.slice_cursor = -1.6;
            }
            ActiveDemo::TwoBody => self.two_body = OrbitSystem::two_body_default(),
            ActiveDemo::ThreeBody => self.three_body = OrbitSystem::three_body_default(),
            ActiveDemo::WaterParticles => self.water = WaterSim::new_default(),
            ActiveDemo::Tesseract4D | ActiveDemo::ReggeStar => {
                self.universe4d = Universe4D::new_default();
            }
        }
    }

    fn step_active(&mut self) {
        let dt = (1.0 / 60.0) * (self.speed as f64);
        match self.active {
            ActiveDemo::WreckingBall => self.wrecking.step(dt),
            ActiveDemo::FabricCut => self.cloth.step(dt * 0.75),
            ActiveDemo::TwoBody => self.two_body.step(dt * 1.4),
            ActiveDemo::ThreeBody => self.three_body.step(dt * 1.6),
            ActiveDemo::WaterParticles => self.water.step(dt * 0.9),
            ActiveDemo::Tesseract4D => self.universe4d.step(dt * 0.8),
            ActiveDemo::ReggeStar => {
                self.universe4d.regge_relax_enabled = true;
                self.universe4d.step(dt * 0.5);
            }
        }
    }

    fn project(&self, p: [f64; 3], center: egui::Pos2, base_scale: f64) -> (egui::Pos2, f64) {
        let (sy, cy) = self.yaw.sin_cos();
        let (sp, cp) = self.pitch.sin_cos();
        let x1 = cy * p[0] + sy * p[2];
        let z1 = -sy * p[0] + cy * p[2];
        let y2 = cp * p[1] - sp * z1;
        let z2 = sp * p[1] + cp * z1;
        let d = 7.2 / self.zoom.max(0.4);
        let persp = d / (d - z2).max(0.4);
        (
            egui::pos2(
                center.x + (x1 * persp * base_scale) as f32,
                center.y - (y2 * persp * base_scale) as f32,
            ),
            persp,
        )
    }
}

impl eframe::App for LauncherApp {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        if self.playing {
            self.step_active();
        }
        ui.ctx().request_repaint();

        egui::Panel::left("scenes")
            .resizable(false)
            .exact_size(240.0)
            .show(ui, |ui| {
                ui.add_space(6.0);
                ui.heading(
                    egui::RichText::new("SEBASTIAN ENGINE")
                        .color(egui::Color32::from_rgb(220, 158, 76)),
                );
                ui.label(
                    egui::RichText::new("Physics Launcher · v0.2")
                        .color(egui::Color32::from_rgb(142, 146, 156))
                        .small(),
                );
                ui.separator();
                ui.label(
                    egui::RichText::new("SIMULATION DECK")
                        .color(egui::Color32::from_rgb(130, 134, 145))
                        .small(),
                );
                ui.add_space(4.0);
                for demo in ActiveDemo::ALL {
                    let selected = self.active == demo;
                    if ui
                        .selectable_label(
                            selected,
                            egui::RichText::new(demo.title()).monospace(),
                        )
                        .clicked()
                    {
                        self.active = demo;
                    }
                }
                ui.separator();
                ui.label(self.active.summary());
                ui.add_space(8.0);
                ui.horizontal(|ui| {
                    if ui
                        .button(if self.playing { "Pause" } else { "Play" })
                        .clicked()
                    {
                        self.playing = !self.playing;
                    }
                    if ui.button("Reset").clicked() {
                        self.reset_active();
                    }
                });
                ui.add_space(6.0);
                ui.add(egui::Slider::new(&mut self.speed, 0.25..=2.5).text("Speed"));

                match self.active {
                    ActiveDemo::FabricCut => {
                        ui.separator();
                        if ui.button("Slice Horizontal Tear").clicked() {
                            for i in 0..18 {
                                let x = -1.6 + (i as f64) * 0.19;
                                self.cloth.cut_at_xy(x, 1.55, 0.26);
                            }
                        }
                        if ui.button("Step Blade Cut").clicked() {
                            self.cloth.cut_at_xy(self.slice_cursor, 1.52, 0.28);
                            self.slice_cursor += 0.24;
                        }
                        ui.add(
                            egui::Slider::new(&mut self.cloth.wind_strength, 0.0..=4.0)
                                .text("Wind"),
                        );
                    }
                    ActiveDemo::WaterParticles => {
                        ui.separator();
                        ui.add(
                            egui::Slider::new(&mut self.water.viscosity, 0.05..=1.2)
                                .text("Viscosity"),
                        );
                    }
                    ActiveDemo::TwoBody => {
                        ui.separator();
                        ui.add(
                            egui::Slider::new(&mut self.two_body.gamma, 0.0..=0.25)
                                .text("Dissipation γ"),
                        );
                    }
                    ActiveDemo::ThreeBody => {
                        ui.separator();
                        ui.add(
                            egui::Slider::new(&mut self.three_body.gamma, 0.0..=0.2)
                                .text("Dissipation γ"),
                        );
                    }
                    ActiveDemo::Tesseract4D | ActiveDemo::ReggeStar => {
                        ui.separator();
                        ui.add(
                            egui::Slider::new(&mut self.universe4d.gamma, 0.0..=0.8)
                                .text("Contact γ"),
                        );
                    }
                    ActiveDemo::WreckingBall => {}
                }

                ui.add_space(12.0);
                ui.separator();
                ui.monospace(self.telemetry_line());
            });

        egui::CentralPanel::default().show(ui, |ui| {
            let rect = ui.max_rect();
            let resp = ui.allocate_rect(rect, egui::Sense::click_and_drag());
            if resp.dragged_by(egui::PointerButton::Primary) {
                let d = resp.drag_delta();
                self.yaw += d.x as f64 * 0.008;
                self.pitch = (self.pitch + d.y as f64 * 0.008).clamp(-1.35, 1.35);
            }
            let scroll = ui.input(|i| i.smooth_scroll_delta.y);
            if scroll.abs() > 0.0 {
                self.zoom = (self.zoom * (1.0 + scroll as f64 * 0.0015)).clamp(0.45, 2.6);
            }

            let painter = ui.painter_at(rect);
            painter.rect_filled(rect, 8.0, egui::Color32::from_rgb(12, 14, 18));
            painter.rect_stroke(
                rect,
                8.0,
                egui::Stroke::new(1.5, egui::Color32::from_rgb(48, 52, 62)),
                egui::StrokeKind::Inside,
            );

            let center = egui::pos2(rect.center().x, rect.center().y + 18.0);
            let scale = (rect.height().min(rect.width()) as f64) * 0.16;

            match self.active {
                ActiveDemo::WreckingBall => self.draw_wrecking(&painter, center, scale),
                ActiveDemo::FabricCut => self.draw_fabric(&painter, center, scale),
                ActiveDemo::TwoBody => self.draw_orbits(&painter, center, scale, &self.two_body),
                ActiveDemo::ThreeBody => self.draw_orbits(&painter, center, scale, &self.three_body),
                ActiveDemo::WaterParticles => self.draw_water(&painter, center, scale),
                ActiveDemo::Tesseract4D => self.draw_tesseract(&painter, center, scale),
                ActiveDemo::ReggeStar => self.draw_regge(&painter, center, scale),
            }

            painter.text(
                egui::pos2(rect.left() + 14.0, rect.bottom() - 18.0),
                egui::Align2::LEFT_BOTTOM,
                "Drag to orbit  ·  Scroll to zoom  ·  Powered by Sebastian Engine (Rust)",
                egui::FontId::monospace(11.0),
                egui::Color32::from_rgb(120, 126, 138),
            );
        });
    }
}

impl LauncherApp {
    fn telemetry_line(&self) -> String {
        match self.active {
            ActiveDemo::WreckingBall => format!(
                "t: {:.2}s\ndisplaced: {}/{}",
                self.wrecking.time,
                self.wrecking.bricks_displaced(),
                self.wrecking.bricks.len()
            ),
            ActiveDemo::FabricCut => format!(
                "t: {:.2}s\nlinks: {}/{}\ncuts: {}",
                self.cloth.time,
                self.cloth.alive_springs(),
                self.cloth.springs.len(),
                self.cloth.cuts_made
            ),
            ActiveDemo::TwoBody => format!(
                "t: {:.2}s\nE: {:.4}",
                self.two_body.time,
                self.two_body.total_energy()
            ),
            ActiveDemo::ThreeBody => format!(
                "t: {:.2}s\nE: {:.4}",
                self.three_body.time,
                self.three_body.total_energy()
            ),
            ActiveDemo::WaterParticles => format!(
                "t: {:.2}s\nballs: {}\nv_avg: {:.2}",
                self.water.time,
                self.water.particles.len(),
                self.water.avg_speed()
            ),
            ActiveDemo::Tesseract4D => format!(
                "t: {:.2}s\nC1: {:.4}\nC2: {:.4}",
                self.universe4d.time,
                self.universe4d.body.casimir_1(),
                self.universe4d.body.casimir_2_pfaffian()
            ),
            ActiveDemo::ReggeStar => format!(
                "t: {:.2}s\nΣ|ε|: {:.4} rad",
                self.universe4d.time,
                self.universe4d.total_regge_curvature()
            ),
        }
    }

    fn draw_wrecking(&self, painter: &egui::Painter, center: egui::Pos2, scale: f64) {
        let shift = [0.0, -1.6, 0.0];
        let (piv, _) = self.project(
            [self.wrecking.pivot[0], self.wrecking.pivot[1] + shift[1], self.wrecking.pivot[2]],
            center,
            scale,
        );
        let (ball, bp) = self.project(
            [
                self.wrecking.ball_pos[0],
                self.wrecking.ball_pos[1] + shift[1],
                self.wrecking.ball_pos[2],
            ],
            center,
            scale,
        );
        // Bricks.
        for b in &self.wrecking.bricks {
            let (pos, p) = self.project([b.pos[0], b.pos[1] + shift[1], b.pos[2]], center, scale);
            let col = if b.broken_free {
                egui::Color32::from_rgb(206, 114, 72)
            } else {
                egui::Color32::from_rgb(168, 86, 62)
            };
            let w = (b.half[2] * 2.0 * scale * p) as f32;
            let h = (b.half[1] * 2.0 * scale * p) as f32;
            painter.rect_filled(
                egui::Rect::from_center_size(pos, egui::vec2(w.max(6.0), h.max(6.0))),
                2.0,
                col,
            );
            painter.rect_stroke(
                egui::Rect::from_center_size(pos, egui::vec2(w.max(6.0), h.max(6.0))),
                2.0,
                egui::Stroke::new(1.0, egui::Color32::from_rgb(48, 30, 26)),
                egui::StrokeKind::Inside,
            );
        }
        // Cable + steel ball.
        painter.line_segment(
            [piv, ball],
            egui::Stroke::new(2.0, egui::Color32::from_rgb(175, 182, 195)),
        );
        let br = (self.wrecking.ball_radius * scale * bp) as f32;
        painter.circle_filled(ball, br.max(8.0), egui::Color32::from_rgb(218, 162, 82));
        painter.circle_stroke(
            ball,
            br.max(8.0),
            egui::Stroke::new(1.5, egui::Color32::from_rgb(255, 224, 168)),
        );
    }

    fn draw_fabric(&self, painter: &egui::Painter, center: egui::Pos2, scale: f64) {
        let shift = -1.25;
        for s in &self.cloth.springs {
            if !s.alive {
                continue;
            }
            let a = self.cloth.pos[s.a];
            let b = self.cloth.pos[s.b];
            let (pa, _) = self.project([a[0], a[1] + shift, a[2]], center, scale * 1.15);
            let (pb, _) = self.project([b[0], b[1] + shift, b[2]], center, scale * 1.15);
            let col = if s.is_structural {
                egui::Color32::from_rgb(214, 154, 80)
            } else {
                egui::Color32::from_rgba_unmultiplied(150, 165, 190, 90)
            };
            painter.line_segment([pa, pb], egui::Stroke::new(1.3, col));
        }
    }

    fn draw_orbits(&self, painter: &egui::Painter, center: egui::Pos2, scale: f64, sys: &OrbitSystem) {
        let palette = [
            egui::Color32::from_rgb(232, 162, 76),
            egui::Color32::from_rgb(96, 186, 220),
            egui::Color32::from_rgb(214, 114, 102),
        ];
        for (i, trail) in sys.trails.iter().enumerate() {
            let col = palette[i % palette.len()];
            for win in trail.windows(2) {
                let (p0, _) = self.project(win[0], center, scale * 1.1);
                let (p1, _) = self.project(win[1], center, scale * 1.1);
                painter.line_segment([p0, p1], egui::Stroke::new(1.8, col));
            }
        }
        for (i, b) in sys.bodies.iter().enumerate() {
            let col = palette[i % palette.len()];
            let (p, persp) = self.project(b.pos, center, scale * 1.1);
            let r = (b.radius * scale * 1.1 * persp) as f32;
            painter.circle_filled(p, r.max(6.0), col);
        }
    }

    fn draw_water(&self, painter: &egui::Painter, center: egui::Pos2, scale: f64) {
        let [hx, hz] = self.water.tank_half;
        let corners = [
            [-hx, -0.7, -hz],
            [hx, -0.7, -hz],
            [hx, -0.7, hz],
            [-hx, -0.7, hz],
        ];
        for i in 0..4 {
            let (p0, _) = self.project(corners[i], center, scale * 1.25);
            let (p1, _) = self.project(corners[(i + 1) % 4], center, scale * 1.25);
            painter.line_segment(
                [p0, p1],
                egui::Stroke::new(1.3, egui::Color32::from_rgb(88, 98, 114)),
            );
        }
        for p in &self.water.particles {
            let (sp, persp) = self.project([p.pos[0], p.pos[1] - 0.7, p.pos[2]], center, scale * 1.25);
            let r = (self.water.particle_radius * scale * 1.25 * persp) as f32;
            let spd = (p.vel[0] * p.vel[0] + p.vel[1] * p.vel[1] + p.vel[2] * p.vel[2]).sqrt();
            let t = (spd / 4.5).clamp(0.0, 1.0);
            let col = egui::Color32::from_rgb(
                (58.0 + 130.0 * t) as u8,
                (148.0 + 80.0 * t) as u8,
                (218.0 + 30.0 * t) as u8,
            );
            painter.circle_filled(sp, r.max(4.0), col);
        }
    }

    fn draw_tesseract(&self, painter: &egui::Painter, center: egui::Pos2, scale: f64) {
        let sigma = Metric4::Euclidean.e0_sq::<f64>();
        let mut verts = [[0.0; 4]; 16];
        for (i, v) in verts.iter_mut().enumerate() {
            for (axis, c) in v.iter_mut().enumerate() {
                *c = if (i >> axis) & 1 == 1 { 0.85 } else { -0.85 };
            }
            *v = self.universe4d.body.motor.transform_point(*v, sigma);
        }
        for i in 0..16 {
            for axis in 0..4 {
                let j = i ^ (1 << axis);
                if i < j {
                    let a = verts[i];
                    let b = verts[j];
                    let sa = 3.0 / (3.0 - a[3]).max(0.2);
                    let sb = 3.0 / (3.0 - b[3]).max(0.2);
                    let (pa, _) = self.project([a[0] * sa, a[1] * sa, a[2] * sa], center, scale * 1.15);
                    let (pb, _) = self.project([b[0] * sb, b[1] * sb, b[2] * sb], center, scale * 1.15);
                    let col = if 0.5 * (a[3] + b[3]) < 0.0 {
                        egui::Color32::from_rgb(218, 152, 68)
                    } else {
                        egui::Color32::from_rgb(160, 174, 198)
                    };
                    painter.line_segment([pa, pb], egui::Stroke::new(1.7, col));
                }
            }
        }
    }

    fn draw_regge(&self, painter: &egui::Painter, center: egui::Pos2, scale: f64) {
        let mut pts = Vec::new();
        let n = self.universe4d.regge.num_vertices;
        let r_tri = 1.0 / 3.0_f64.sqrt();
        for k in 0..3 {
            let ang = (k as f64) * core::f64::consts::TAU / 3.0;
            pts.push([r_tri * ang.cos(), r_tri * ang.sin(), 0.0]);
        }
        let ring = n.saturating_sub(3).max(1);
        for i in 0..ring {
            let ang = (i as f64) * core::f64::consts::TAU / (ring as f64);
            let stretch = self.universe4d.regge.edge_len_sq.get(i).copied().unwrap_or(1.0).sqrt();
            pts.push([0.3 * ang.sin(), 0.65 * ang.cos(), 0.9 * stretch * ang.sin()]);
        }
        for (ei, &(u, v)) in self.universe4d.regge.edges.iter().enumerate() {
            let (p0, _) = self.project(pts[u], center, scale * 1.5);
            let (p1, _) = self.project(pts[v], center, scale * 1.5);
            let col = if self.universe4d.regge_fixed[ei] {
                egui::Color32::from_rgb(100, 118, 145)
            } else {
                egui::Color32::from_rgb(220, 160, 74)
            };
            painter.line_segment([p0, p1], egui::Stroke::new(2.0, col));
        }
    }
}
