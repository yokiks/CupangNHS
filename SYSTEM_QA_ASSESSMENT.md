# Cupang NHS Student Concern System QA Assessment

**Assessment date:** October 5, 2026  
**Assessment type:** Functional, security, reliability, usability, and release-readiness review  
**Overall rating:** **7.5/10**

## Executive assessment

The system is substantially more complete than a basic concern-tracking portal. It now contains most of the planned student-concern lifecycle foundations, but it is not yet fully production-ready because stakeholder user-acceptance testing, operational governance, security hardening, and rollout controls remain incomplete.

## Quality ratings

| Area | Rating | QA assessment |
| --- | ---: | --- |
| Core functionality | 8/10 | Submission, dashboards, notifications, reports, school years, and student tracking are implemented. |
| Concern workflow | 8/10 | Categories, safety screening, severity, assignment, interventions, referrals, follow-ups, closure, reopening, and archive are implemented. |
| Security and privacy | 7/10 | Authorization and case-level access improved significantly; file security, session storage, secret management, and monitoring need further hardening. |
| Reliability | 7/10 | Migration rehearsal and health checks pass; migration-lock and duplicate-server conflicts remain operational risks. |
| User experience | 7/10 | Progressive category selection and student-safe views are useful; counselor workflows require usability testing. |
| Testing and QA maturity | 7/10 | Strong automated coverage is documented, but stakeholder UAT and controlled production validation remain pending. |
| Production readiness | 6.5/10 | Technical implementation is close, but ownership, backup/restore, retention, school approval, and rollout procedures are incomplete. |

## Implemented strengths

The current system supports:

- All 14 canonical concern categories
- Immediate safety screening and urgent alerts
- General, Moderate, and High-Risk assessment
- Special classifications such as bullying, mental health, child protection, and safety
- Counselor assignment and case-level access
- Structured interventions, referrals, coordination, and follow-ups
- Controlled closure, reopening, withdrawal, and records archive
- Student-safe versus internal case information
- Specialized staff roles and audit events
- Migration rehearsal and release-verification tooling
- Active school-year reporting

## Highest-priority improvements

### 1. Complete real user-acceptance testing

Guidance counselors and school stakeholders should test:

- Student submission
- Urgent safety reporting
- Counselor triage
- High-risk escalation
- Bullying and child-protection procedures
- Parent/adviser coordination
- Referral handoff
- Follow-up reminders
- Closure and reopening
- Student-visible updates

All findings should be recorded with an owner, severity, decision, and target date.

### 2. Harden production security

Prioritize:

- Authenticated attachment downloads with MIME validation and malware scanning
- Secure HttpOnly cookie-based authentication where practical
- Secret rotation and startup failure when secrets are missing
- Rate limiting and brute-force protection
- CSRF protections where cookie authentication is used
- Security-event monitoring and incident-response procedures
- Regular database backups and restore testing

### 3. Improve operational reliability

Add or document:

- Single-instance startup checks
- Clear handling for `EADDRINUSE`
- Migration-lock diagnostics that distinguish active migrations from stale locks
- Graceful shutdown
- Readiness and liveness endpoints
- Structured logs with request IDs
- Error tracking and alerting

The migration lock has been verified clear and the health endpoint has returned `200 OK`, but starting a second server instance still causes a port conflict.

### 4. Strengthen automated QA

CI should verify:

- Migration rehearsal
- Backend integration tests with an isolated database
- Frontend production build
- Playwright smoke tests
- Authorization regression tests
- Attachment access tests
- Lifecycle transition tests
- Accessibility checks
- Backup and restore procedures

If a build fails with an environment-specific OneDrive access error, it should also be verified in a normal terminal or CI workspace before classifying it as an application defect.

### 5. Finalize school governance

Before production use, the school should approve:

- Role boundaries
- Severity definitions
- Urgent-response procedures
- Bullying and child-protection routing
- Mental-health referral rules
- Parent/adviser disclosure rules
- Retention and archive periods
- Production administration ownership
- Access to restricted cases

## Release recommendation

| Release stage | Recommendation |
| --- | --- |
| Pilot/UAT | Ready after stakeholder orientation and seeded test accounts |
| Limited production | Ready after security and backup review |
| Full production | Requires UAT sign-off, governance approval, restore testing, and operational monitoring |

## QA conclusion

The system is **feature-complete enough for controlled pilot testing**, but it should not yet be treated as fully production-ready. The most important next step is a documented stakeholder UAT cycle followed by security, backup/restore, and operational-readiness sign-off.
