# Demo accounts (test database only)

These accounts exist only in the **test database** (`cupangnhs_test`) used by the
local demo (frontend http://localhost:3200, backend port 5200). They are not in
your real database. Running the backend tests wipes the test database, so the
accounts disappear after `npm --prefix server run test`; the demo server
re-creates the counselor on its next start.

Email sending is switched off in the demo.

| Role | Username | Password |
|---|---|---|
| Guidance counselor | `demo_counselor` | `Demo-5f3a6bcbf7!A1` |
| Student | `demo_student` | `Demo-18499e899f!A1` |
