# Cupang NHS Student Concern Tracking Management System

## Sprint 2 Implementation Report — Canonical Categories and Policy/Procedure Mapping

**Implementation status:** Completed and verified  
**Scope:** Canonical reference data, compatibility layer, metadata APIs, and basic category selection  
**Policy status:** Proposed school-process mappings pending authorized school review; not legal determinations

---

## Outcome

The system now has a centralized database-backed source of truth for all 14 requested concern categories, seven student-facing groups, the policy/procedure catalog, category mappings, and seven special-classification definitions.

Existing concern records, IDs, statuses, reports, attachments, and history are preserved. Historical `general` records are linked to an inactive `general_legacy` reference instead of being silently relabeled as `other`.

---

## Database changes

### Migration 026 — Concern metadata

`server/migrations/026_create_concern_metadata.js` creates and seeds:

- `concern_categories`
- `policies_and_procedures`
- `category_policy_mappings`
- `special_classifications`
- `classification_policy_mappings`

The migration contains:

- 14 active canonical categories
- Seven active student-facing groups
- One inactive `general_legacy` category
- Operational school and referral procedures
- Relevant law and DepEd-policy reference records
- Suggested and conditional many-to-many mappings
- Seven special-classification definitions and their suggested mappings

### Migration 027 — Concern linkage and legacy preservation

`server/migrations/027_link_concerns_to_categories.js`:

- Expands the legacy category enum so existing modules remain compatible during transition.
- Adds `concerns.category_id` as the canonical reference.
- Adds `concerns.other_category_detail`.
- Backfills:
  - `academic → academic`
  - `behavioral → behavioral`
  - `safety → safety`
  - `other → other`
  - `general → general_legacy`
- Preserves the original legacy category string.
- Refuses rollback if newer category values are already used, preventing silent data loss or recategorization.

---

## Canonical categories

The active categories are:

1. Academic concern
2. Career/college concern
3. Attendance concern
4. Financial/social concern
5. Family concern
6. Peer relationship
7. Bullying
8. Harassment
9. Discrimination
10. Behavioral concern
11. Mental/emotional well-being
12. Child protection
13. Safety concern
14. Other

New submissions must select one active canonical category. `Other` requires an explanatory detail. The selected category is stored both as the transition-compatible string and as the canonical `category_id` reference.

---

## Centralized metadata APIs

Added authenticated endpoints:

- `GET /api/concern-metadata/categories`
  - Active categories
  - Seven grouped category collections
  - Read-only legacy categories
  - Global privacy reference
  - Counselor-only legacy record counts
- `GET /api/concern-metadata/categories/:categoryKey/procedures`
  - Suggested and conditional policy/procedure links
  - Explicit notice that suggestions are not legal findings or final classifications
  - Student responses exclude internal procedure descriptions
- `GET /api/concern-metadata/special-classifications`
  - Counselor-only special-classification definitions and mappings

Implementation modules:

- `server/controllers/concernMetadataController.js`
- `server/routes/concernMetadataRoutes.js`
- `server/services/policyMappingService.js`

---

## Compatibility updates

Canonical categories and labels now flow through:

- Concern submission and validation
- Student and counselor concern lists
- Category filtering
- Individual concern reports
- Overall concern reports
- School-year reports
- Student concern-history profiles
- Parent-notification category text

Reads prefer `category_id` metadata and fall back to the old category string for unmigrated records. A legacy `general` fallback is presented as `general_legacy`.

---

## UI changes included in this sprint

The existing category dropdown now loads all active categories from the metadata API and groups them with HTML option groups. It no longer offers the inactive `general` value.

The metadata-backed grouped dropdown delivered here was the compatibility bridge for Sprint 2. Sprint 3 has since replaced it on the student submission form with the planned progressive two-step selector and support card.

Also updated:

- Category filters load active and legacy categories from centralized metadata.
- Concern cards, detail panels, counselor review, profiles, and printable reports prefer canonical display labels.
- `Other` displays and stores its required explanatory detail.
- Overall report category breakdowns are generated dynamically instead of assuming five categories.

---

## Verification results

- Frontend production build: **Passed**
- Backend test files: **10 passed**
- Backend tests: **90 passed**
- Git whitespace/error check: **Passed**

Coverage includes:

- Exactly 14 active categories
- Exactly seven active groups
- Legacy category excluded from new submissions
- Legacy concern ID and category preservation
- Counselor-visible legacy migration counts
- Many-to-many category/procedure mappings
- Shared procedures across categories
- Counselor-only special-classification metadata
- Student-safe procedure responses
- Exact canonical category and `category_id` persistence
- Required detail for `Other`
- Existing filters, reports, concern security, and lifecycle tests

---

## Deployment notes

1. Apply migrations 026 and 027 before deploying the updated frontend/API.
2. Back up the production database before migration.
3. Record the before/after concern count by legacy category.
4. Review the counselor-only `legacyCategoryReport` returned by the categories endpoint.
5. Do not roll back migration 027 after new-category submissions without first planning a lossless forward migration.
6. Have authorized school personnel review category wording and suggested mappings. The seeded records support the process but do not establish legal compliance or final professional classifications.

---

## Delivered in Sprint 3

- Separate group-first and category-second selection screens
- Student-facing support/protection cards
- Expandable “Why might these protections or procedures apply?” policy references

## Still deferred to Sprint 4 and later

- Safety-gate questions and urgent routing
- Structured assessment, severity, and confirmed case classifications
- Procedure confirmation/removal with recorded reasons
- Structured intervention, referral, follow-up, and closure

The next planned implementation is Sprint 4: incident details and the immediate-safety gate.
