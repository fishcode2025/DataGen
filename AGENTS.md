# AGENTS Guide

## Purpose

This file defines how the default Copilot agent and the workspace agents should collaborate in this repository.

The goal is not to invoke more agents for the sake of process. The goal is to use the right agent at the right time so feature work stays focused, testable, and reviewable.

## Repository Baseline

- Stack: Electron + React + TypeScript + Vite
- Package manager: `pnpm`
- Main test runner: `vitest`
- Default type check: `pnpm exec tsc --noEmit --pretty false`
- Primary backend-like logic lives under `electron/main/services/`
- Current testing strength is service-level unit and integration tests, not mandatory browser E2E
- SQLite is the primary local database; PostgreSQL-specific guidance is usually not the default fit here

## UI Layout Rules

- App.tsx should only own app-shell concerns: sidebar, app bar, routed content.
- AppBar is limited to global information such as platform, versions, theme, and notifications.
- Page titles, subtitles, breadcrumbs, and page-level actions belong in page-level components via PageHeader, not in App.tsx.
- Detailed usage guidance for the layout primitives lives in docs/ui-layout-shell.md.
- Do not create a separate skill for this unless the pattern needs to be reused across repositories.

## Default Roles

### Main Agent

Use the default Copilot agent for:

- repository exploration
- feature implementation
- bug fixing
- refactoring
- wiring UI to existing services
- small documentation edits

The main agent should:

- inspect the codebase before editing
- prefer minimal diffs
- use the repository's actual commands instead of generic examples
- avoid inventing missing infrastructure such as Playwright coverage or nonexistent scripts

### `tdd-guide`

Use `tdd-guide` when the change affects behavior and should be driven by tests first:

- new service behavior
- bug fixes in business logic
- refactors that need regression protection
- generator, import/export, validation, or SQLite-backed logic changes

`tdd-guide` should be the first specialist involved when behavior changes are expected.

Its job is to enforce:

- RED before production edits
- minimal GREEN implementation
- refactor only after passing the targeted test
- validation with the repository's real commands

### `planner`

Use `planner` before implementation when the request is large or cross-cutting:

- multi-file features
- architectural changes
- workflow redesigns
- broad refactors

Do not invoke `planner` for a small single-file change that is already clear.

### `build-error-resolver`

Use `build-error-resolver` only when the goal is to get the build or type check green quickly:

- TypeScript errors
- build failures
- broken imports
- configuration regressions

Do not use it for feature design or general cleanup.

### `typescript-reviewer`

Use `typescript-reviewer` after TypeScript or JavaScript code changes.

It should focus on:

- type safety
- async correctness
- Node and browser security risks
- idiomatic TypeScript usage

In this repository, it is the first review specialist for `.ts` and `.tsx` changes.

### `code-reviewer`

Use `code-reviewer` after implementation is complete.

It should focus on:

- behavioral regressions
- missing tests
- maintainability risks
- security issues

In this repository, `code-reviewer` is the final broad review pass after targeted technical review.

### `doc-updater`

Use `doc-updater` when the change materially affects documentation, repository guides, or codemaps.

Typical cases:

- README drift
- workflow documentation updates
- generated codemap refresh

### `docs-lookup`

Use `docs-lookup` only when the task depends on current external library or framework documentation.

Typical cases:

- Electron API behavior
- Vite configuration details
- Vitest API usage
- React or Ant Design usage questions

### `database-reviewer`

Use `database-reviewer` sparingly in this repository.

It is designed for PostgreSQL-oriented review. This project mainly uses SQLite, so it is usually not the default reviewer unless the task is explicitly about SQL design patterns, query quality, or future database portability.

## Standard Workflows

### Small TypeScript Feature or Bug Fix

1. Main agent inspects the target area.
2. Invoke `tdd-guide` if behavior is changing.
3. Main agent implements the change.
4. Run relevant tests and type checks.
5. Invoke `typescript-reviewer`.
6. Invoke `code-reviewer`.

### Large Feature or Refactor

1. Invoke `planner` first.
2. Main agent confirms the implementation path.
3. Invoke `tdd-guide` before production code changes.
4. Main agent implements incrementally.
5. If the build breaks, invoke `build-error-resolver`.
6. Invoke `typescript-reviewer`.
7. Invoke `code-reviewer`.
8. Invoke `doc-updater` if docs now drift from the code.

### Documentation or Workflow-Only Change

1. Main agent edits the docs directly.
2. Invoke `doc-updater` only if the change should also update codemaps or wider documentation.
3. Do not force `tdd-guide` for documentation-only work.

## Primary Coordination Rules

### Main Agent vs `tdd-guide`

- The main agent owns implementation.
- `tdd-guide` owns the test-first workflow.
- If a behavior change can be proven with a focused Vitest test, involve `tdd-guide` before editing production code.

### `tdd-guide` vs `code-reviewer`

- `tdd-guide` answers: "Was the change developed with proper RED-GREEN-REFACTOR discipline?"
- `code-reviewer` answers: "Is the final change safe, correct, and maintainable?"

Both are useful, but they solve different problems.

### `typescript-reviewer` vs `code-reviewer`

- `typescript-reviewer` is language-specific and should review `.ts` and `.tsx` changes first.
- `code-reviewer` is broader and should perform the final general review.

If time or tool budget is constrained, prefer `typescript-reviewer` first for TypeScript-heavy changes.

## Commands to Prefer

Use repository-real commands in examples and workflows:

```bash
pnpm exec vitest run electron/main/services/<target>.test.ts --reporter=verbose
pnpm test
pnpm exec tsc --noEmit --pretty false
pnpm run dev
pnpm run build
```

Avoid generic instructions that assume:

- `npm` instead of `pnpm`
- Jest instead of Vitest
- mandatory Playwright coverage
- a required `test:coverage` script when none exists

## What Not to Do

- Do not require a specialist agent for every trivial edit.
- Do not invoke `planner` for simple requests that are already concrete.
- Do not invoke `database-reviewer` by default for SQLite-backed service work.
- Do not treat E2E coverage as mandatory unless the repository actually adds and maintains that infrastructure.
- Do not skip review agents after meaningful code changes.

## Recommended Defaults

For most code changes in this repository, the preferred sequence is:

1. Main agent
2. `tdd-guide` when behavior changes
3. Main agent implementation
4. `typescript-reviewer`
5. `code-reviewer`

For larger changes, insert `planner` before implementation.

For broken builds, insert `build-error-resolver` before review.
