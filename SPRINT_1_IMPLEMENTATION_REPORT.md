# Cupang NHS Student Concern Tracking Management System

## Sprint 1 Implementation Report — Critical Privacy, Authorization, and Case Integrity

**Implementation status:** Completed and verified  
**Scope:** Security and integrity foundation only  
**New lifecycle/category implementation:** Not started  
**Sprint 0 policy approval:** Still required before finalizing policy-dependent workflow behavior

---

## Outcome

Sprint 1 closes the critical technical exposure identified in the lifecycle audit without replacing the existing concern module or migrating existing case statuses.

The current `pending → read → in_review → resolved` lifecycle remains in use, but it is now enforced by the server. The `deleted` value remains the counselor-controlled archive state until the later closure sprint replaces it with a controlled closure model.

---

## Implemented changes

### Case authorization and student-safe responses

- Added centralized concern access checks in `server/services/concernAccess.js`.
- `GET /api/concerns/:id/report` now permits:
  - Guidance counselors to receive the internal case response.
  - The reporting student to receive a filtered, student-safe response for their own concern.
- Other students, including students merely listed as involved, do not receive full case access.
- Student responses exclude:
  - Administrative/counselor notes
  - Internal findings
  - Counselor identity
  - Involved-student records
  - Status-history actor identities

### Protected attachments and enrollment documents

- Removed public access to concern evidence and school-ID/enrollment documents under `/uploads`.
- Public `/uploads` access is now restricted to `profile_*` display assets.
- Added authenticated, case-authorized concern attachment downloads:
  - `GET /api/concerns/:id/attachments/:attachmentId`
- Added counselor-authorized enrollment-document downloads:
  - `GET /api/students/enrollment-files/:storedName`
- Downloads use attachment disposition, private/no-store caching, and `X-Content-Type-Options: nosniff`.
- Updated concern and enrollment UI links to retrieve files with an authenticated request.

### Attachment validation and scan readiness

- Concern attachment extensions and MIME types are checked together on the server.
- Accepted types are JPG, JPEG, PNG, PDF, DOC, and DOCX.
- Existing 10 MB per-file and 10-file limits remain.
- Added migration `server/migrations/025_add_attachment_scan_status.js` with:
  - `not_scanned`
  - `pending`
  - `clean`
  - `blocked`
  - `failed`
- No malware scanner is integrated yet; new and migrated records default to `not_scanned`.

### Authentication and production configuration

- Removed the fallback JWT signing/verification secret.
- Added production security validation in `server/config/security.js`.
- Production startup refuses:
  - A missing JWT secret
  - A known placeholder JWT secret
  - A JWT secret shorter than 32 characters
  - A missing guidance bootstrap password
- Removed the built-in counselor password.
- Removed password output from server logs.
- Development skips counselor bootstrap when no password is explicitly configured.

### Safer real-time events

- Removed query-string JWT authentication from the SSE endpoint.
- The frontend now opens the event stream through authenticated `fetch` using the Authorization header.
- Concern events are scoped to the reporting student, involved users where already intended, and/or the guidance-counselor role instead of broadcasting case payloads to every connected user.
- Notification polling remains as a fallback if the stream disconnects.

### Case integrity

- Students can no longer archive a submitted concern through the API.
- The existing student UI already omitted the archive action; server authorization now enforces the same rule.
- Guidance counselors retain reversible archive/restore capability during the legacy workflow.
- Server-enforced legacy transitions are now:
  - `pending → read`
  - `read → in_review`
  - `in_review → resolved`
- Skipped stages, backward movement, and reopening a resolved case through the generic status endpoint are rejected.
- The counselor UI now offers only the next valid transition.

### Printable-report safety

- Dynamic values interpolated into concern print HTML are escaped before rendering.
- Protected attachment images are no longer embedded through unauthenticated URLs in printable reports; the report lists attachment names instead.

### Test safety

- Integration tests explicitly disable live Gmail OAuth/email delivery.
- Test fixtures used by parent-notification tests now create active students explicitly.

---

## Verification results

- Frontend production build: **Passed**
- Backend test files: **9 passed**
- Backend tests: **83 passed**
- Git whitespace/error check: **Passed**

Regression coverage now includes:

- Cross-student case access denial
- Involved-student full-case access denial
- Student-safe report field filtering
- Unauthenticated attachment denial
- Unauthorized attachment denial
- Authorized counselor attachment download
- Public upload-path denial for concern evidence
- Invalid attachment-type rejection
- Query-string JWT rejection for SSE
- Authorization-header SSE connection
- Student active-case archive denial
- Invalid lifecycle-transition denial
- Unsafe production-secret rejection

---

## Deployment notes

1. Set a unique `JWT_SECRET` of at least 32 characters in the production environment.
2. Set `GUIDANCE_ADMIN_PASSWORD` only if counselor bootstrap is required. It is no longer defaulted or logged.
3. Run backend migrations before serving requests so migration `025_add_attachment_scan_status.js` is applied.
4. Existing concern attachment rows receive `scan_status = not_scanned`.
5. Confirm that any reverse proxy forwards the `Authorization` header and does not buffer `text/event-stream` responses.
6. Concern evidence and enrollment documents should no longer be linked using `/uploads/<filename>`.

---

## Deferred to later sprints

Sprint 1 intentionally does not add:

- The 14-category taxonomy
- Severity/risk levels
- Structured initial assessments
- Special-case classifications and routing
- Structured interventions/referrals
- Follow-up records
- Withdrawal requests
- Controlled closure/reopening
- Case assignment and specialized roles
- Malware-scanner integration

Sprint 2 has now implemented the canonical category and centralized policy/procedure data foundation. Its wording and suggested mappings remain subject to the Sprint 0 school approval checklist.
