# Sebastian Engine Project Context

Last updated: 2026-07-15

## Project identity

Sebastian Engine is a from-scratch 3D rigid-body physics engine in C++17 or later. The engine should be useful as a learning project and strong enough to become a portfolio piece.

## Architecture rule

The physics engine is headless. Rendering, input, camera, and window management belong in the raylib sandbox app. Math and physics code should not depend on raylib.

## Tutorial rule

The tutorial is not a copy-paste code dump. It should teach:

- the reason for each concept
- the file or module where it belongs
- the functions or types to create
- the parameters and data flow between those functions
- how to verify the result

Full engine-file snippets should be avoided. Small function-level snippets are allowed only when the surrounding caller, inputs, outputs, and connection points are explained.

## Version naming

Use learning versions rather than software release versions:

- 0.1 Setup Ground
- 0.3 Project Skeleton
- 0.5 Foundations
- 1.0 Getting Things On Screen
- 1.5 Math First
- 2.0 First Body

Future names can be added as the project grows.
