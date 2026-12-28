use crate::projection::{
    deficit_rgb, initial_star_embedding_4d, project_4d_to_3d_perspective,
    relax_embedding_to_edges, slice_edges_at_w, tesseract,
};
use sebastian_regge::ReggeComplex;

#[test]
fn tesseract_w_slice_intersects_expected_edges() {
    let (verts, edges) = tesseract(1.0);
    // At w = 0.0, all 8 edges spanning w = -1 -> w = +1 cross the hyperplane.
    let slice = slice_edges_at_w(&verts, &edges, 0.0);
    assert_eq!(slice.len(), 8);

    // Perspective projection of a point at w=0 leaves (x,y,z) unchanged.
    let p3 = project_4d_to_3d_perspective([1.0, -2.0, 3.0, 0.0], 4.0);
    assert_eq!(p3, [1.0, -2.0, 3.0]);
}

#[test]
fn regge_display_embedding_stays_finite_and_colors_curvature_sign() {
    let star = ReggeComplex::star_around_hinge(5, 1.0);
    let mut pts = initial_star_embedding_4d(star.num_vertices);
    relax_embedding_to_edges(&mut pts, &star.edges, &star.edge_len_sq, 40);
    assert_eq!(pts.len(), 8);
    assert!(pts.iter().all(|p| p.iter().all(|x| x.is_finite())));

    let neg = deficit_rgb(-1.0);
    let flat = deficit_rgb(0.0);
    let pos = deficit_rgb(1.0);
    // Positive curvature warms red channel; negative boosts blue/magenta relative to green.
    assert!(pos[0] > flat[0]);
    assert!(neg[2] > neg[1]);
}
