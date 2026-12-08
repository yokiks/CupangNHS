# ADR: Case workspace module

- **Date:** 2026-12-08
- **Status:** Accepted, not yet built. Build after account-module PR 2 (see [the account & enrollment ADR](2026-12-08-account-enrollment-module.md)), which adds Vitest and the fake-client setup.
- **Source:** candidate 1 of [the architecture review](2026-12-08-architecture-review.html)

## Context

The counselor's case panel (`components/concerns/CounselorReviewPanel.jsx`, 599 lines) hosts 8 sections, about 1,650 lines in all. Each section loads its own data and keeps its own busy flag, try/toast code and refresh handling:

- Assignees are loaded 3 times (Assignment, CaseActionWorkspace, FollowUp) and procedures twice (ApplicableProcedures, CaseGovernance).
- Three places send window events: `notifications:refresh` (the panel, FollowUp and CaseDisposition) and `followups:refresh` (FollowUp).
- The panel passes `onChanged` to every section, and a `workflowRefreshKey` to 2 of them.

Two bugs come from this:

1. **The "next step" banner goes stale.** `nextStep` is computed from the `get_case_report` data the panel loads when it opens. When a section saves, the panel bumps `workflowRefreshKey` but doesn't reload the case data. So after the assessment is saved, the banner still says "Complete the initial assessment" until the panel is reopened.
2. **Unsaved notes can be wiped (likely, not yet seen happen).** Dashboard passes `onClose` as a new inline function on every render, and the panel's load effect depends on `onClose`. So any Dashboard re-render reloads the case, shows the full-screen spinner, and resets the report drafts (admin notes, findings, recommendations, closing remarks) to their saved values.

## Decision

1. **Scope: the core of the case.** The module owns the `get_case_report` data, the next step and the closure-review result. Governance (audit, grants, checkpoints) and the action workspace keep loading their own detail data, but they save through the module. Sections can move fully into the module later if it proves itself.
2. **Shape.** `createCaseWorkspace({ db })` is plain JS, constructed like the account module (a real client and an in-memory fake). A thin `CaseProvider concernId={…}` and a `useCase()` hook expose it to sections.
3. **Interface of `useCase()`:**

   | Field | What it is |
   |---|---|
   | `caseData` | the `get_case_report` result (concern, student, files, urgent alert, assessment, actions, follow-ups, report) |
   | `nextStep` | `{ key, title, detail }`, worked out from `caseData` |
   | `closureReview` | the last closure-review result. Cleared on every `run` |
   | `run(action, { success, error })` | saves, reloads, sends the refresh events, shows the toast, sets `busy`, returns the action's result and rethrows on failure |
   | `busy` | which action is running (its key), or `null` |
   | `reload()` | for the rare case outside `run` |

   Sections stop taking `concernId`, `onChanged` and `refreshKey` as props.
4. **Rules file.** A pure `nextStep(caseData)` and the student-language (Tagalog) detection move into a rules file and get unit tests. Closure readiness stays in the database (`review_closure`), where it's enforced.
5. **Saving.** Every save goes through `run`, which reloads the case report after the save (one RPC). Nothing is patched by hand. The `notifications:refresh` and `followups:refresh` window events are sent only from inside `run`, until the live-updates module (review candidate 3) replaces them.
6. **Toasts.** `run` shows the success or error toast and sets `busy`. It still rethrows, so a section can keep a dialog open when a save fails.
7. **Overlapping reloads.** Only the newest reload is applied; older answers are dropped. `busy` disables only the button that triggered the save.
8. **Lookup lists.** `useAssignees()` and `useProcedures()` load lazily and are cached for the panel's lifetime. `run` refreshes procedures after actions that touch them.
9. **Drafts stay in the components.** Form fields and the report notes are local state in the section that edits them. A reload never overwrites them. The inline `onClose` in Dashboard gets fixed as part of this work.
10. **The student view is out of scope.** `StudentConcernDetail` reads different data and has no next-step logic. Revisit it later if it ends up duplicating the module.
11. **Testing.** Vitest for the rules file, plus the workspace tested through the fake `db`: `run` reloads, the newest reload wins, events are sent, `closureReview` is cleared. The real database behaviour stays covered by `npm run test:db`.

## Delivery

After account-module PR 2:

1. Module, rules file, provider and tests. The panel switches to `useCase()`, which fixes the stale banner and the `onClose` reload.
2. Assessment, follow-up, disposition and the urgent-alert acknowledgement move to `run`, and `refreshKey` is removed.
3. The action workspace, procedures, governance, assignment and classifications move to `run` and the shared lookup lists.

If the stale banner starts bothering counselors before the account work lands, step 1 can ship first and get its tests added afterwards.

## Rejected alternatives

- **The whole case in one module.** Loading governance's audit and checkpoints with every panel open slows the first render for data only one tab needs.
- **A hook-only module** (`useCaseWorkspace` with the logic inside). The rules would need React to test, and it breaks the factory and fake-client pattern shared with the account module.
- **Computing the next step in the database.** It only guides the counselor's screen and enforces nothing.
- **Patching local data after each save.** The copies drift out of step with the server; that is how the banner went stale.
- **Loading lookup lists with the case** or **leaving them in the sections.** The first slows the first render; the second keeps the duplicate loads.
- **Sections keeping their own toasts.** That keeps about 9 copies of the same try/toast/finally code.
