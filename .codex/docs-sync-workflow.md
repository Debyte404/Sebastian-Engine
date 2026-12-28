# Documentation Sync Workflow

Last updated: 2026-07-15

## Goal

Keep the tutorial aligned with the codebase approach as Sebastian Engine grows.

## What counts as a meaningful sync issue

Update the tutorial when code changes alter:

- project architecture or folder responsibilities
- build system approach
- dependency strategy
- physics engine ownership boundaries
- math or physics concept order
- function responsibilities or data flow
- testing strategy
- demo behavior that a learner is asked to verify

## What does not require noisy documentation churn

Do not update tutorial pages only because of:

- a function rename with the same responsibility
- a local variable rename
- formatting changes
- comments changing without behavior or approach changing
- file movement that does not change the conceptual module boundary

## Sync routine before adding a new tutorial unit

1. Check `git status --short`.
2. Review changed source, build, and test files.
3. Ask whether the approach changed, not just the spelling.
4. If the approach changed, update the relevant tutorial page and this checklist.
5. If the approach did not change, leave old tutorial wording alone unless it actively misleads the learner.

## Sync routine after the user changes code

1. Identify files changed since the last tutorial update.
2. Compare the code responsibilities with the latest tutorial claims.
3. Mark one of three outcomes:
   - In sync
   - Needs tutorial update
   - Needs code/tutorial decision because approaches diverged
4. Update `.codex/progress-checklist.md` with the outcome.

## Current sync state

**Outcome: In sync.** The tutorial (`tutorial/index.html`, Units 0–2, and responsive CSS), `README.md`, `.codex/architecture.md`, `.codex/project-context.md`, and `.codex/progress-checklist.md` are fully aligned with the 5-crate Rust workspace (`sebastian-scalar`, `sebastian-ga4`, `sebastian-regge`, `sebastian-dynamics`, `sebastian-app`).
