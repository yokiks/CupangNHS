# ADR: Account & enrollment module

- **Date:** 2026-12-08
- **Status:** Accepted, not yet built
- **Source:** candidate 2 (top pick) of [the architecture review](2026-12-08-architecture-review.html)

## Context

When the app moved to Supabase, the account side never got a `lib/` module. Supabase is called directly from AuthContext, Dashboard, Revalidation, StudentProfile and every file in `components/registrations/`. The rules are copied across screens:

- the profile + roster join (AuthContext, `rosterLookup.js`, PendingRegistrations, RevalidationReview)
- `formatGradeSection`, copied 3 times
- grade parsing (RevalidationReview, StudentProfile)
- account-status label maps (Dashboard, StudentAccountManager, PendingRegistrations, StudentProfile)
- registration field checks, written twice in Register.jsx (live and on submit)

Review screens pass database function names and `p_*` parameters in from the screen code (`executeAction(key, fn, params)`).

There are two copies of the grade-progression rule, and they disagree. The database (`_expected_next_grade` and the catch-up logic in `20261208000500_account_lifecycle.sql`) treats a submission as catch-up when the student missed 2 or more revalidation cycles. The counselor screen (`reviewTypeFor` in RevalidationReview) treats it as catch-up when the submitted grade is higher than the expected next grade.

## Decision

1. **Boundary.** AuthContext keeps only session state: login, logout, the auth listener and the session-ended notice. Building the account, checking whether it may use the system, and registering all move to `lib/accounts`. AuthContext calls `loadAccount(userId)` and `register(form)`.
2. **Shape.** One module behind one entry point (`lib/accounts`), with the pure rules in their own file inside it so they can be unit-tested without Supabase.
3. **Review decisions.** Screens pass a decision object, not a database function name: `reviewRegistration(id, decision)` and `reviewRevalidation(id, decision)`, where `decision` is `{ type: 'approve' } | { type: 'reject', reason }`. A reason is required when rejecting a registration and optional when rejecting a revalidation. The module enforces this.
4. **Errors.** Functions throw an error whose `message` is ready to show the user, matching `lib/caseWork.js`. The module turns Supabase and Postgres errors into those messages in one place. Login keeps its `{ success, message }` result in AuthContext.
5. **Testing.** Add Vitest. Unit-test the rules file, and test the module through an in-memory fake `db`/`storage`. The real database behaviour stays covered by `npm run test:db` (PGlite). Testing against a local Supabase (`supabase start`, which needs Docker) can come later.
6. **Construction.** `createAccounts({ db, storage })`. `lib/accounts` also exports a ready-made `accounts` instance on the real Supabase client, which is what screens import. The real client and the fake make two implementations, so the seam is real. The account-related parts of `lib/storage.js` move behind the `storage` dependency.
7. **One `Account` shape** everywhere: id, names, username, LRN, email, parent details, grade, section, last validated school year, status, rejection reason, `hasPhoto`. A photo URL is signed only where it is shown (the session account and the profile page). Lists ask for `photoUrl(account)` when they need it.
8. **Grade progression lives in the database.** A new migration adds `list_revalidation_requests()`, which returns each pending request with its review type and the student's previous grade and section. The JS copy of the rule and the roster join for that list are deleted.
9. **Registration validation.** `validateRegistration(form)` returns `{ field: message }`. Register.jsx uses it for the live checks and the submit check. `register(form)` calls it first and throws a validation error that carries the field errors.
10. **Paging** stays in the screens. Lists load everything, as they do today.

## Interface

| Who | Function | Replaces calls in |
|---|---|---|
| Session | `loadAccount(userId)` → Account, `canUseSystem(account)` | AuthContext |
| Student | `register(form)` (4 steps, resumable), `getRevalidationStatus()`, `submitRevalidation(form)` | AuthContext, Revalidation |
| Student | `setProfilePhoto(file)`, `removeProfilePhoto()` → Account | Dashboard |
| Counselor | `listPendingRegistrations()`, `reviewRegistration(id, decision)` | PendingRegistrations |
| Counselor | `listRevalidationRequests()`, `reviewRevalidation(id, decision)` | RevalidationReview |
| Counselor | `listStudentAccounts()`, `setAccountStatus(id, status)`, `markGraduated(id)`, `allowRevalidation(id)` | StudentAccountManager, StudentProfile |
| Counselor | `getStudentProfile(id)`, `getValidationHistory(studentId)` | StudentProfile, EnrollmentValidationHistory |
| Rules | `validateRegistration(form)`, `validateRevalidation(form, status)`, `accountStatusLabel(status)`, `formatGradeSection(grade, section)` | Register, Revalidation, 3 copies of `formatGradeSection` |

## Delivery

A series of PRs. Each one deletes the old code it replaces.

1. Fix the empty account-status badge in StudentProfile, with a local map for now.
2. Module skeleton, rules file, Vitest and fakes; move `loadAccount` and `register` out of AuthContext.
3. Student screens: Register, Revalidation, Dashboard photo.
4. Counselor screens plus the `list_revalidation_requests()` migration. **Release order:** apply the migration to the hosted Supabase project first, then merge and deploy the frontend. The function only adds to the database, so it's harmless while the old frontend is still live.

## Rejected alternatives

- **Register stays in AuthContext.** The 4-step register-and-resume flow is the deepest piece of account logic in the app. Keeping it in AuthContext leaves the module shallow.
- **Two modules** (a student-side one and a counselor-side one). Callers would have to learn two interfaces for one set of data.
- **One function per review action** (`approveRegistration`, `rejectRegistration`…). This makes the interface wider, and each new decision would need a new function on it.
- **Returning `{ ok, data, message }`.** This disagrees with the existing `lib/` files and makes every caller check the result.
- **A swappable global client** (`setClient(fake)`). It adds hidden state to the module. A factory keeps the dependency explicit.
- **Keeping or patching the JS grade rule.** It would leave two copies of one rule, and the client doesn't have the missed-cycles count it needs.
- **One big PR.** It's too much to review and roll back while the school pilot runs on `main`.
