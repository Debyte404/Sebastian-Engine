//! Built-in, immediately recognizable physics simulator scenes powered by
//! Sebastian Engine's headless core (`sebastian-dynamics`, `sebastian-ga4`, `sebastian-scalar`).
//!
//! All five scenes remain 100% deterministic, allocation-light, dependency-free,
//! and strictly `unsafe_code = "forbid"`:
//! - [`wrecking_ball`]: Pendulum steel wrecking ball demolishing a stacked brick wall.
//! - [`fabric_cut`]: Pinned cloth mesh with structural/shear springs and dynamic cutting.
//! - [`orbits`]: 2-body binary orbit and chaotic 3-body gravitational systems.
//! - [`water_particles`]: SPH particle liquid pouring and splashing inside a glass tank.

pub mod fabric_cut;
pub mod orbits;
pub mod water_particles;
pub mod wrecking_ball;

pub use fabric_cut::{ClothMesh, ClothSpring};
pub use orbits::{OrbitBody, OrbitSystem};
pub use water_particles::{FluidParticle, WaterSim};
pub use wrecking_ball::{Brick, WreckingBallSim};
