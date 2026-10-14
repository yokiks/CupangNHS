# Sprint 3 Implementation Report — Progressive Category Selection

**Project:** Cupang NHS Student Concern Tracking Management System  
**Sprint:** 3 — Progressive seven-group category selection  
**Implementation date:** October 4, 2026  
**Status:** Implemented and verified

## Outcome

The student concern form now uses the canonical Sprint 2 metadata in a progressive flow: the student first selects one of seven concern groups, then sees only the specific categories in that group. Selecting a category automatically shows short, student-friendly support information and optional policy references.

This is an additive revision to the existing submission form. Existing title, description, people involved, attachments, privacy option, submission API, concern records, lists, reports, and counselor workflow remain in place.

## Implemented scope

### Progressive category selector

Added `src/components/concerns/ConcernCategorySelector.jsx` and integrated it into `src/components/concerns/ConcernForm.jsx`.

The selector provides:

- Seven metadata-backed concern groups.
- A second step containing only the canonical categories in the chosen group.
- Student descriptions for each specific category.
- Responsive one- and two-column layouts.
- Keyboard-focus styles, semantic fieldsets, radio behavior, and accessible labels.
- Loading, error, required-selection, and reset states.
- Clearing of an incompatible prior category when the student changes groups.
- Preservation of the exact canonical category key on submission.

The form does not ask the student to choose severity, a diagnosis, a legal classification, or a school procedure. Those remain professional assessment decisions planned for later sprints.

### Student support and protection card

Added `src/components/concerns/PolicySupportCard.jsx`.

After the student selects a category, the component requests:

`GET /api/concern-metadata/categories/:categoryKey/procedures`

It displays only student-safe metadata:

- The selected category's student description.
- Suggested school or referral support text.
- An optional expandable explanation containing applicable law or DepEd policy names and short student-facing descriptions.
- A notice that the choice does not determine severity, diagnosis, or final legal classification.

The card has loading and non-blocking error states. If support information cannot load, the student can still complete and submit the concern.

### Other-category handling

The existing Sprint 2 backend validation remains authoritative. When `Other` is selected, `ConcernForm.jsx` shows the required additional-detail field and sends `otherCategoryDetail`. Changing away from `Other` clears that detail.

The API continues to reject an `Other` submission with no explanation and stores the exact canonical category ID/key when valid.

### Existing behavior preserved

No replacement was made to the concern lifecycle or counselor modules. The following remain unchanged except for their Sprint 2 canonical labels:

- Concern title and description.
- Anonymous/privacy selection.
- Involved-person entry.
- Attachment upload.
- Existing concern status workflow.
- Student and counselor concern views.
- Filters, printable reports, notifications, and parent-email behavior.

## Files changed for Sprint 3

- `src/components/concerns/ConcernCategorySelector.jsx` — new progressive group/category control.
- `src/components/concerns/PolicySupportCard.jsx` — new metadata-backed support card.
- `src/components/concerns/ConcernForm.jsx` — form integration, metadata state, validation, and reset behavior.
- `tests/e2e/concern-flow.spec.js` — submission flow updated to select a group and then a category and to verify the support card.
- `STUDENT_CONCERN_IMPLEMENTATION_SPRINT_PLAN.md` — implementation status advanced through Sprint 3.
- `SPRINT_2_IMPLEMENTATION_REPORT.md` — Sprint 3 items marked delivered and next work advanced to Sprint 4.

## Requirement and acceptance check

| Sprint 3 requirement | Result | Implementation evidence |
| --- | --- | --- |
| Seven groups available | Complete | `ConcernCategorySelector.jsx` renders active groups returned by the metadata API. Sprint 2 integration tests verify exactly seven active groups. |
| Fourteen categories available | Complete | The chosen group renders its active categories. Sprint 2 integration tests verify exactly fourteen active categories. |
| Two progressive selection steps | Complete | Group selection precedes the category radio list. |
| Do not show one long 14-item list | Complete | Only categories belonging to the selected group are rendered. |
| Automatic support information | Complete | `PolicySupportCard.jsx` loads whenever the canonical category changes. |
| Expandable policy references | Complete | The card uses a native `details` disclosure for relevant references. |
| No student severity/professional-classification control | Complete | No such input is present; the support card states that assessment remains with guidance personnel. |
| Other detail required | Complete | Frontend required field plus server-side validation from Sprint 2. |
| Exact selected category stored | Complete | Existing metadata validation resolves the key to `category_id`; integration coverage verifies both values. |
| Loading, error, keyboard, and mobile states | Complete | Skeleton/error UI, semantic controls, visible focus rings, and responsive layouts are present. |
| Existing behavior remains functional | Complete | Production build and all backend tests pass. |

## Verification

Executed from the repository root after the Sprint 3 changes:

- `npm run build` — **Passed**; Vite production build completed successfully.
- `npm --prefix server run test` — **Passed**; 10 test files and 90 tests passed.
- `git diff --check` — **Passed**; no whitespace errors (line-ending notices only).

The Playwright concern-flow specification was updated for the progressive interaction. A live browser run was not included in this verification because it requires the frontend/backend test environment and configured counselor credentials.

## Boundaries and deferred work

Sprint 3 provides category-based informational guidance only. It does not perform risk scoring, determine whether a legal definition is met, create confirmed special classifications, or trigger emergency actions.

Deferred to Sprint 4 and later:

- Structured incident timing/location and involved-person roles.
- Immediate-danger questions and safety-gate routing.
- Counselor initial assessment and severity classification.
- Confirmed bullying, child-protection, mental-health, and safety classifications.
- Structured interventions, referrals, coordination, follow-ups, and closure.

## Subsequent delivery

Sprint 4 has since added incident details, involved-person roles, the immediate-safety gate, restricted urgent alerts, and auditable acknowledgment while preserving the category experience delivered here.
