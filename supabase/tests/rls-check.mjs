// Database access-rule tests. Applies supabase/migrations to an in-memory
// Postgres (PGlite) with small stand-ins for Supabase auth/storage, then checks
// what each kind of user can see and change. Run: npm run test:db
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = process.argv[2] ?? fileURLToPath(new URL("../migrations", import.meta.url));
const db = new PGlite();

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  create schema auth; grant usage on schema auth to authenticated;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, raw_app_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant execute on function auth.uid() to authenticated, anon;
  create schema storage; grant usage on schema storage to authenticated;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id serial primary key, bucket_id text, name text, metadata jsonb);
  alter table storage.objects enable row level security;
  grant all on storage.objects to authenticated; grant usage on sequence storage.objects_id_seq to authenticated;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant execute on function storage.foldername(text) to authenticated;
  create publication supabase_realtime;
`);

for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  try { await db.exec(readFileSync(join(dir, f), "utf8")); console.log("applied", f); }
  catch (e) { console.error("FAILED", f, e.message); process.exit(1); }
}

const U = {
  student: "11111111-1111-1111-1111-111111111111",
  other: "22222222-2222-2222-2222-222222222222",
  counselor: "33333333-3333-3333-3333-333333333333",
  adviser: "44444444-4444-4444-4444-444444444444",
  pending: "55555555-5555-5555-5555-555555555555",
};
const signUp = (id, email, meta, app = {}) =>
  db.query("insert into auth.users values ($1, $2, $3, $4)", [id, email, meta, app]);
const parent = { parent_name: "Rosa Cruz", parent_email: "rosa@gmail.com", parent_contact: "09170000000" };
await signUp(U.student, "s@gmail.com", { first_name: "Ana", last_name: "Cruz", username: "ana", lrn: "109323000100", ...parent });
await signUp(U.other, "o@gmail.com", { first_name: "Ben", last_name: "Reyes", username: "ben", lrn: "109323000200", ...parent });
await signUp(U.counselor, "c@gmail.com", { first_name: "Gia", last_name: "Lim", username: "gia" }, { role: "guidance_counselor" });
await signUp(U.adviser, "a@gmail.com", { first_name: "Al", last_name: "Tan", username: "al" }, { role: "adviser" });
await signUp(U.pending, "p@gmail.com", { first_name: "Pia", last_name: "Go", username: "pia", lrn: "109323000300", role: "guidance_counselor", ...parent });
await db.exec(`update public.profiles set account_status = 'active' where id in ('${U.student}', '${U.other}')`);
const c1 = (await db.query(`insert into public.concerns (user_id, title, description) values ('${U.student}', 't', 'd') returning id`)).rows[0].id;
await db.exec(`
  insert into public.concern_messages (concern_id, sender_role, body, is_internal) values (${c1}, 'student', 'hi', false), (${c1}, 'guidance_counselor', 'note', true);
  insert into storage.objects (bucket_id, name) values ('concern-attachments', '${c1}/a.pdf'), ('school-id-proofs', '${U.pending}/id.png');
`);

const as = async (who, sql) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${U[who]}', false);`);
  try { return (await db.query(sql)).rows; }
  catch (e) { return `ERROR: ${e.message}`; }
  finally { await db.exec("reset role"); }
};

let failures = 0;
const expect = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${JSON.stringify(got)}${ok ? "" : ` (want ${JSON.stringify(want)})`}`);
};
const n = (rows) => (Array.isArray(rows) ? rows.length : rows);

expect("pending signup still gets student role", (await db.query(`select role, account_status from public.profiles where id='${U.pending}'`)).rows[0], { role: "student", account_status: "pending_approval" });
expect("staff signup via app_metadata is active", (await db.query(`select role, account_status from public.profiles where id='${U.counselor}'`)).rows[0], { role: "guidance_counselor", account_status: "active" });
expect("student sees own concern", n(await as("student", "select id from public.concerns")), 1);
expect("other student sees none", n(await as("other", "select id from public.concerns")), 0);
expect("counselor sees concern", n(await as("counselor", "select id from public.concerns")), 1);
expect("adviser (no assignment) sees none", n(await as("adviser", "select id from public.concerns")), 0);
expect("student sees only non-internal messages", n(await as("student", "select id from public.concern_messages")), 1);
expect("counselor sees all messages", n(await as("counselor", "select id from public.concern_messages")), 2);
expect("student cannot change own role", await as("student", "update public.profiles set role='guidance_counselor' where id = auth.uid()"), "ERROR: permission denied for table profiles");
expect("student can change own name", n(await as("student", "update public.profiles set first_name='Ann' where id = auth.uid() returning id")), 1);
expect("student cannot insert concern directly", await as("student", `insert into public.concerns (user_id, title, description) values (auth.uid(), 'x', 'y')`), "ERROR: permission denied for table concerns");
expect("pending user sees own profile", n(await as("pending", "select id from public.profiles where id = auth.uid()")), 1);
expect("pending user sees no other profiles", n(await as("pending", "select id from public.profiles")), 1);
expect("student reads own concern file", n(await as("student", "select id from storage.objects")), 1);
expect("other student reads no files", n(await as("other", "select id from storage.objects")), 0);
expect("counselor reads concern file and ID proof", n(await as("counselor", "select id from storage.objects")), 2);
expect("pending user uploads own ID proof", n(await as("pending", `insert into storage.objects (bucket_id, name) values ('school-id-proofs', '${U.pending}/id2.png') returning id`)), 1);
expect("pending user cannot upload into another folder", typeof (await as("pending", `insert into storage.objects (bucket_id, name) values ('school-id-proofs', '${U.student}/x.png')`)), "string");
expect("other student cannot attach to someone else's concern", typeof (await as("other", `insert into storage.objects (bucket_id, name) values ('concern-attachments', '${c1}/b.pdf')`)), "string");
expect("categories readable", n(await as("student", "select id from public.concern_categories")), 15);
expect("counselor has case.manage", (await as("counselor", "select public.has_permission('case.manage') as p"))[0].p, true);


// ---------------------------------------------------------------------------
// Slice 2: sign-up, registration review and revalidation functions
// ---------------------------------------------------------------------------
Object.assign(U, {
  reg: "66666666-6666-6666-6666-666666666666",
  reg2: "77777777-7777-7777-7777-777777777777",
});
const asAnon = async (sql) => {
  await db.exec("set role anon; select set_config('request.jwt.claim.sub', '', false);");
  try { return (await db.query(sql)).rows; } catch (e) { return `ERROR: ${e.message}`; } finally { await db.exec("reset role"); }
};
const asService = async (sql) => {
  await db.exec("set role service_role");
  try { return (await db.query(sql)).rows; } catch (e) { return `ERROR: ${e.message}`; } finally { await db.exec("reset role"); }
};
const one = (rows) => (Array.isArray(rows) ? Object.values(rows[0] ?? {})[0] : rows);
// jsonb stores object keys shortest first, so expected metadata is written in that order.
const audits = async (type) => (await db.query("select actor_id as actor, entity_type as type, entity_id as id, safe_metadata as meta from public.audit_events where event_type = $1 order by id", [type])).rows;
const auditTotal = async () => Number((await db.query("select count(*) as c from public.audit_events")).rows[0].c);
const regMeta = (username, lrn, extra = {}) => ({
  first_name: "Rica", last_name: "Dela Cruz", username, lrn,
  parent_name: "Maria Dela Cruz", parent_email: "maria@gmail.com", parent_contact: "09171234567", ...extra,
});
const signUpErr = async (id, email, meta) => {
  try { await signUp(id, email, meta); return "ok"; } catch (e) { return `ERROR: ${e.message}`; }
};

expect("sign-up with a bad LRN is refused", await signUpErr("88888888-8888-8888-8888-888888888888", "bad@gmail.com", regMeta("bad", "123")), "ERROR: LRN must be 12 digits and start with 109323.");
expect("sign-up with a non-Gmail address is refused", await signUpErr("88888888-8888-8888-8888-888888888888", "bad@yahoo.com", regMeta("bad", "109323000009")), "ERROR: Student email must be a valid @gmail.com address.");
await signUp(U.reg, "rica@gmail.com", regMeta("rica", "109323000001"));
await signUp(U.reg2, "joy@gmail.com", regMeta("joy", "109323000002", { first_name: "Joy" }));
expect("valid sign-up is a pending student", (await db.query(`select role, account_status, parent_contact from public.profiles where id='${U.reg}'`)).rows[0], { role: "student", account_status: "pending_approval", parent_contact: "09171234567" });

expect("anon: taken username reported", one(await asAnon("select public.registration_conflict('ANA', '109323999999', 'x@gmail.com')")), "Username, LRN, or email already exists.");
expect("anon: free details report nothing", one(await asAnon("select public.registration_conflict('newkid', '109323999999', 'new@gmail.com')")), null);
expect("anon: own unfinished sign-up may resume", one(await asAnon("select public.registration_conflict('rica', '109323000001', 'rica@gmail.com')")), null);
expect("anon cannot approve registrations", await asAnon(`select public.approve_registration('${U.reg}')`), "ERROR: permission denied for function approve_registration");
expect("authenticated cannot look up login emails", await as("student", "select * from public.lookup_login_identity('ana')"), "ERROR: permission denied for function lookup_login_identity");
expect("service role looks up by username (any case)", (await asService("select email, account_status from public.lookup_login_identity('ANA')"))[0], { email: "s@gmail.com", account_status: "active" });
expect("service role looks up by LRN", (await asService("select email from public.lookup_login_identity('109323000001')"))[0], { email: "rica@gmail.com" });
await asService("select public.note_login_attempt('ana')");
expect("login attempts are counted per identifier", one(await asService("select public.note_login_attempt(' ANA ')")), 2);

await db.exec(`insert into storage.objects (bucket_id, name) values ('school-id-proofs', '${U.reg}/id.jpg'), ('school-id-proofs', '${U.student}/x.png'), ('school-id-proofs', '${U.reg2}/id.pdf')`);
expect("pending user cannot record a proof in someone else's folder", await as("reg", `select public.record_school_id_proof('${U.student}/x.png', 'x.png', 'image/png', 1000)`), "ERROR: The school ID must be uploaded to your own folder.");
expect("pending user cannot record a proof that wasn't uploaded", await as("reg", `select public.record_school_id_proof('${U.reg}/missing.jpg', 'id.jpg', 'image/jpeg', 1000)`), "ERROR: Uploaded school ID was not found. Please upload it again.");
expect("proof must be JPG, PNG or PDF", await as("reg", `select public.record_school_id_proof('${U.reg}/id.jpg', 'id.gif', 'image/gif', 1000)`), "ERROR: School ID must be a JPG, JPEG, PNG, or PDF file.");
expect("pending user records own proof", n(await as("reg", `select public.record_school_id_proof('${U.reg}/id.jpg', 'school id.jpg', 'image/jpeg', 290000)`)), 1);
expect("finished sign-up can no longer resume", one(await asAnon("select public.registration_conflict('rica', '109323000001', 'rica@gmail.com')")), "Username, LRN, or email already exists.");
expect("active student cannot replace their proof", await as("student", `select public.record_school_id_proof('${U.student}/x.png', 'x.png', 'image/png', 1000)`), "ERROR: A school ID can only be added while your registration is pending approval.");
expect("grade must be 7-10", await as("reg", "select public.upsert_my_student_record('11', 'Rizal')"), "ERROR: Grade and section are required. Use a format like Grade 10 - Rizal.");
expect("pending user saves grade and section", n(await as("reg", "select public.upsert_my_student_record('8', 'Rizal')")), 1);
expect("roster row created", (await db.query("select first_name, grade_level, section from public.student_records where lrn='109323000001'")).rows[0], { first_name: "Rica", grade_level: "8", section: "Rizal" });
expect("pending user reads own roster row", n(await as("reg", "select id from public.student_records")), 1);
expect("pending user cannot use other RPCs to change status", await as("reg", `select public.approve_registration('${U.reg}')`), "ERROR: You do not have permission to review student accounts.");

expect("student cannot approve themselves", await as("student", `select public.approve_registration('${U.student}')`), "ERROR: You do not have permission to review student accounts.");
expect("student cannot approve someone else", await as("student", `select public.approve_registration('${U.reg}')`), "ERROR: You do not have permission to review student accounts.");
expect("adviser (no staff.manage) cannot approve", await as("adviser", `select public.approve_registration('${U.reg}')`), "ERROR: You do not have permission to review student accounts.");
expect("approval needs an active school year", await as("counselor", `select public.approve_registration('${U.reg}')`), "ERROR: An active school year is required before approving registrations.");
await db.exec("insert into public.school_years (label, status) values ('2025-2026', 'archived'), ('2026-2027', 'active')");
expect("approval needs the school ID", await as("counselor", `select public.approve_registration('${U.reg2}')`), "ERROR: Stored school ID proof is required before approval.");
expect("failed review calls write no audit rows", await auditTotal(), 0);
expect("counselor approves", one(await as("counselor", `select public.approve_registration('${U.reg}')`)), { message: "Registration approved.", schoolYear: { id: 2, label: "2026-2027" } });
expect("approval writes one audit row", await audits("registration_approved"), [{ actor: U.counselor, type: "student_account", id: U.reg, meta: { studentId: U.reg, schoolYearId: 2, schoolYearLabel: "2026-2027" } }]);
expect("approve sets active + school year + approved_at", (await db.query(`select account_status, last_validated_school_year_id as sy, approved_at is not null as approved from public.profiles where id='${U.reg}'`)).rows[0], { account_status: "active", sy: 2, approved: true });
expect("approve writes enrollment history", (await db.query(`select grade_level, section, school_year_label, approved_by_id from public.enrollment_validation_history where student_id='${U.reg}'`)).rows, [{ grade_level: "8", section: "Rizal", school_year_label: "2026-2027", approved_by_id: U.counselor }]);
expect("approve notifies the student", (await db.query(`select message from public.notifications where user_id='${U.reg}'`)).rows.map((r) => r.message), ["Your student account has been approved for 2026-2027. You may now log in."]);
expect("approved student sees own history", n(await as("reg", "select id from public.enrollment_validation_history")), 1);
expect("cannot approve twice", await as("counselor", `select public.approve_registration('${U.reg}')`), "ERROR: Only pending registrations can be approved.");
expect("refused second approval adds no audit row", (await audits("registration_approved")).length, 1);

expect("rejection reason is required", await as("counselor", `select public.reject_registration('${U.reg2}', '   ')`), "ERROR: Reason for rejection is required.");
expect("counselor rejects with a reason", one(await as("counselor", `select public.reject_registration('${U.reg2}', 'ID photo is blurry.')`)), { message: "Registration rejected." });
expect("rejection writes one audit row without the reason text", await audits("registration_rejected"), [{ actor: U.counselor, type: "student_account", id: U.reg2, meta: { hasReason: true, studentId: U.reg2 } }]);
expect("reject sets status, reason and rejected_at", (await db.query(`select account_status, rejection_reason, rejected_at is not null as rejected from public.profiles where id='${U.reg2}'`)).rows[0], { account_status: "rejected", rejection_reason: "ID photo is blurry.", rejected: true });
expect("rejected user is told at sign-up", one(await asAnon("select public.registration_conflict('joy', '109323000002', 'joy@gmail.com')")), "This student registration was rejected. Please contact the guidance office before submitting another registration.");

// Revalidation: reg was approved in Grade 8, so next year is Grade 9.
expect("status change needs a reviewer", await as("reg", `select public.set_student_account_status('${U.reg}', 'active')`), "ERROR: You do not have permission to review student accounts.");
expect("archiving needs a reason", await as("counselor", `select public.set_student_account_status('${U.reg}', 'deleted', '')`), "ERROR: Archive reason is required.");
expect("counselor marks student for revalidation", one(await as("counselor", `select public.set_student_account_status('${U.reg}', 'pending_revalidation')`)), { message: "Account status updated." });
expect("status change audited with old and new status", await audits("student_status_changed"), [{ actor: U.counselor, type: "student_account", id: U.reg, meta: { toStatus: "pending_revalidation", hasReason: false, studentId: U.reg, fromStatus: "active" } }]);
expect("summary expects Grade 9", (await as("reg", "select public.get_revalidation_summary() as s"))[0].s.expectedNextGrade, "9");
expect("summary for an active student is refused", await as("student", "select public.get_revalidation_summary()"), "ERROR: Your account is not in a revalidation state.");
await db.exec(`insert into storage.objects (bucket_id, name) values ('school-id-proofs', '${U.reg}/reval.pdf')`);
const submit = (grade) => `select public.submit_revalidation('${grade}', 'Mabini', '${U.reg}/reval.pdf', 'enrolment.pdf', 'application/pdf', 50000)`;
expect("wrong grade is refused", await as("reg", submit("8")), "ERROR: Based on your last approved enrollment (Grade 8 - Rizal), your updated grade level should be Grade 9. Please correct your grade level or contact the guidance office.");
expect("revalidation proof must be own upload", await as("reg", `select public.submit_revalidation('9', 'Mabini', '${U.student}/x.png', 'x.png', 'image/png', 10)`), "ERROR: The school ID must be uploaded to your own folder.");
expect("student submits revalidation", (await as("reg", submit("9")))[0].submit_revalidation.request.reviewType, "standard");
expect("only one pending request", await as("reg", submit("9")), "ERROR: You already have a pending revalidation request.");
expect("student cannot review own request", await as("reg", "select public.approve_revalidation(1)"), "ERROR: You do not have permission to review student accounts.");
expect("student cannot insert requests directly", await as("reg", `insert into public.revalidation_requests (user_id, grade_level, section, school_id_proof_original_name, school_id_proof_stored_name, school_id_proof_mime, school_id_proof_size) values (auth.uid(), '9', 'x', 'a', 'b', 'c', 1)`), "ERROR: permission denied for table revalidation_requests");
expect("student's refused review writes no audit row", (await audits("revalidation_approved")).length + (await audits("revalidation_rejected")).length, 0);
expect("student cannot read audit events", n(await as("reg", "select id from public.audit_events")), 0);
expect("student cannot write audit events", await as("reg", "insert into public.audit_events (event_type) values ('x')"), "ERROR: permission denied for table audit_events");
expect("counselor rejects (reason optional)", one(await as("counselor", "select public.reject_revalidation(1)")), { message: "Revalidation request rejected.", studentStatus: "pending_revalidation", rejectionReason: null });
expect("revalidation rejection writes one audit row", await audits("revalidation_rejected"), [{ actor: U.counselor, type: "revalidation_request", id: "1", meta: { hasReason: false, requestId: 1, studentId: U.reg } }]);
expect("rejected student may resubmit", (await as("reg", submit("9")))[0].submit_revalidation.request.id, 2);
expect("graduating a Grade 8 student is refused", await as("counselor", `select public.mark_student_graduated('${U.reg}')`), "ERROR: Only Grade 10 students can be marked as graduated from this revalidation action.");
expect("counselor approves revalidation", one(await as("counselor", "select public.approve_revalidation(2)")), { message: "Revalidation request approved.", schoolYear: { id: 2, label: "2026-2027" } });
expect("revalidation approval writes one audit row", await audits("revalidation_approved"), [{ actor: U.counselor, type: "revalidation_request", id: "2", meta: { requestId: 2, studentId: U.reg, schoolYearId: 2, schoolYearLabel: "2026-2027" } }]);
expect("approving an already approved request is refused", await as("counselor", "select public.approve_revalidation(2)"), "ERROR: Pending revalidation request not found.");
expect("refused revalidation approval adds no audit row", (await audits("revalidation_approved")).length, 1);
expect("revalidation approval reactivates", (await db.query(`select account_status, school_id_proof_stored_name as proof from public.profiles where id='${U.reg}'`)).rows[0], { account_status: "active", proof: `${U.reg}/reval.pdf` });
expect("revalidation updates roster", (await db.query("select grade_level, section from public.student_records where lrn='109323000001'")).rows[0], { grade_level: "9", section: "Mabini" });
expect("revalidation adds history", n((await db.query(`select id from public.enrollment_validation_history where student_id='${U.reg}'`)).rows), 2);
expect("request statuses", (await db.query("select status from public.revalidation_requests order by id")).rows.map((r) => r.status), ["rejected", "approved"]);

// Unlocking a manual submission: a student with no grade on record.
await db.exec(`update public.profiles set account_status = 'pending_revalidation' where id = '${U.student}'`);
expect("no record: summary says contact guidance", (await as("student", "select public.get_revalidation_summary() as s"))[0].s.canSubmit, false);
expect("allow-submission needs a reviewer", await as("student", `select public.allow_revalidation_submission('${U.student}')`), "ERROR: You do not have permission to review student accounts.");
expect("counselor unlocks submission", one(await as("counselor", `select public.allow_revalidation_submission('${U.student}')`)), { message: "Student can now proceed with enrollment revalidation submission." });
expect("unlock audited", await audits("revalidation_submission_allowed"), [{ actor: U.counselor, type: "student_account", id: U.student, meta: { studentId: U.student } }]);
expect("unlocked: manual review from Grade 7 to 10", (({ manualGuidanceReview, minSelectableGrade, maxSelectableGrade, canSubmit }) => ({ manualGuidanceReview, minSelectableGrade, maxSelectableGrade, canSubmit }))((await as("student", "select public.get_revalidation_summary() as s"))[0].s), { manualGuidanceReview: true, minSelectableGrade: "7", maxSelectableGrade: "10", canSubmit: true });
expect("unlocked student submits", (await as("student", `select public.submit_revalidation('10', 'Rizal', '${U.student}/x.png', 'x.png', 'image/png', 1000)`))[0].submit_revalidation.request.reviewType, "guidance_manual");
expect("counselor approves manual revalidation", one(await as("counselor", "select public.approve_revalidation(3)")).message, "Revalidation request approved.");
expect("second revalidation approval adds a second row", (await audits("revalidation_approved")).map((r) => r.id), ["2", "3"]);
expect("unlock flag cleared", (await db.query(`select account_status, revalidation_submission_unlocked as u from public.profiles where id='${U.student}'`)).rows[0], { account_status: "active", u: false });
expect("Grade 10 student marked graduated", one(await as("counselor", `select public.mark_student_graduated('${U.student}')`)).studentStatus, "graduated");
expect("graduation audited", await audits("student_graduated"), [{ actor: U.counselor, type: "student_account", id: U.student, meta: { studentId: U.student, fromStatus: "active", closedPendingRequests: 0 } }]);
expect("counselor archives with a reason", one(await as("counselor", `select public.set_student_account_status('${U.reg2}', 'deleted', 'Duplicate account')`)), { message: "Account archived." });
expect("archived account only restores to inactive", await as("counselor", `select public.set_student_account_status('${U.reg2}', 'active')`), "ERROR: Archived accounts can only be restored to inactive.");
expect("archived account restores to inactive", one(await as("counselor", `select public.set_student_account_status('${U.reg2}', 'inactive')`)), { message: "Archived account restored to inactive." });
expect("archive and restore audited, refused restore not", (await audits("student_status_changed")).map((r) => [r.meta.fromStatus, r.meta.toStatus, r.meta.hasReason]), [["active", "pending_revalidation", false], ["rejected", "deleted", true], ["deleted", "inactive", false]]);
expect("audit metadata never holds reason text", n((await db.query("select id from public.audit_events where safe_metadata::text ~* 'blurry|duplicate|reason\"\s*:\s*\"'")).rows), 0);
expect("audit rows in all", await auditTotal(), 10);


// ---------------------------------------------------------------------------
// Slice 3: students submit concerns and view their own
// ---------------------------------------------------------------------------
// State here: "other" (Ben) and "reg" (Rica) are active students, "student"
// (Ana) is graduated, "reg2" (Joy) is inactive, "pending" is pending approval.
// "counselor" is the only active guidance counselor.
const SAFE_NO = { immediateDanger: "no", selfHarm: "no", violenceThreat: "no", suspectedAbuse: "no", urgentHelp: "no", otherUrgentSafety: "no" };
const lit = (v) => (v == null ? "null" : `'${String(v).replaceAll("'", "''")}'`);
const submitSql = ({ title = "Locker trouble", description = "Someone keeps opening my locker.", category = "bullying", other = null, when = null, where = null, more = null, safety = SAFE_NO, persons = [] } = {}) =>
  `select public.submit_concern(${lit(title)}, ${lit(description)}, ${lit(category)}, ${lit(other)}, ${lit(when)}, ${lit(where)}, ${lit(more)}, ${lit(safety == null ? null : JSON.stringify(safety))}::jsonb, ${lit(JSON.stringify(persons))}::jsonb) as r`;
const submitAs = async (who, opts) => { const rows = await as(who, submitSql(opts)); return Array.isArray(rows) ? rows[0].r : rows; };
const concernCount = async () => Number((await db.query("select count(*) as c from public.concerns")).rows[0].c);
const before = await concernCount();

expect("anon cannot submit a concern", await asAnon(submitSql()), "ERROR: permission denied for function submit_concern");
expect("pending student cannot submit", await submitAs("pending"), "ERROR: You cannot submit concerns while your account is not active.");
expect("inactive student cannot submit", await submitAs("reg2"), "ERROR: Inactive students cannot submit concerns.");
expect("graduated student cannot submit", await submitAs("student"), "ERROR: Graduated students cannot submit new concerns.");
expect("counselor cannot submit through the student function", await submitAs("counselor"), "ERROR: You are not allowed to perform this action.");
expect("title, description and category are required", await submitAs("other", { title: "  " }), "ERROR: Title, description, and category are required.");
expect("safety answers are required", await submitAs("other", { safety: null }), "ERROR: Complete all immediate-safety questions before submitting.");
expect("safety answers must be known values", await submitAs("other", { safety: { ...SAFE_NO, selfHarm: "maybe" } }), "ERROR: Complete all immediate-safety questions using one of the available answers.");
expect("incident date must be valid", await submitAs("other", { when: "not a date" }), "ERROR: Incident date and time must be valid and cannot be in the future.");
expect("incident date cannot be in the future", await submitAs("other", { when: "2999-01-01T00:00:00Z" }), "ERROR: Incident date and time must be valid and cannot be in the future.");
expect("incident location is limited to 255 characters", await submitAs("other", { where: "x".repeat(256) }), "ERROR: Incident details exceed the allowed length.");
expect("category must exist", await submitAs("other", { category: "nope" }), "ERROR: Select a valid active concern category.");
expect("legacy category is not selectable", await submitAs("other", { category: "general_legacy" }), "ERROR: Select a valid active concern category.");
expect("Other needs a description", await submitAs("other", { category: "other" }), "ERROR: Please describe the type of concern when selecting Other.");
expect("involved persons must be a list", (await as("other", `select public.submit_concern('t', 'd', 'bullying', null, null, null, null, '${JSON.stringify(SAFE_NO)}'::jsonb, '{"a":1}'::jsonb)`)), "ERROR: The involved-person selection or role is invalid.");
expect("involved person role must be known", await submitAs("other", { persons: [{ userId: U.reg, role: "bystander" }] }), "ERROR: The involved-person selection or role is invalid.");
expect("involved person id must be a user id", await submitAs("other", { persons: [42] }), "ERROR: The involved-person selection or role is invalid.");
expect("cannot list yourself", await submitAs("other", { persons: [{ userId: U.other, role: "witness" }] }), "ERROR: You cannot add yourself as an involved student.");
expect("involved students must be active", await submitAs("other", { persons: [{ userId: U.reg2, role: "witness" }] }), "ERROR: One or more involved students are unavailable or no longer active. Remove them and try again.");
expect("refused submissions create nothing", await concernCount(), before);
expect("student cannot insert intake details directly", await as("other", `insert into public.concern_intake_details (concern_id, immediate_danger_response, self_harm_response, violence_threat_response, suspected_abuse_response, urgent_help_response, other_urgent_safety_response) values (${c1}, 'no', 'no', 'no', 'no', 'no', 'no')`), "ERROR: new row violates row-level security policy for table \"concern_intake_details\"");
expect("student cannot insert notifications directly", await as("other", `insert into public.notifications (user_id, message) values ('${U.counselor}', 'x')`), "ERROR: permission denied for table notifications");

// An urgent submission with an involved student.
const urgent = await submitAs("other", {
  title: " Threat in the hallway ", category: "other", other: "Threat online and at school",
  when: "2026-12-01T08:30:00+08:00", where: "Hallway", more: "It happened twice.",
  safety: { ...SAFE_NO, immediateDanger: "yes", violenceThreat: "yes", urgentHelp: "unsure" },
  persons: [{ userId: U.reg, role: "witness" }, { userId: U.reg, role: "alleged_respondent" }],
});
const cid = urgent.id;
expect("urgent submission returns the concern", (({ title, category, categoryLabel, otherCategoryDetail, status, lifecycleStage, userId, immediateActionRequired }) => ({ title, category, categoryLabel, otherCategoryDetail, status, lifecycleStage, userId, immediateActionRequired }))(urgent),
  { title: "Threat in the hallway", category: "other", categoryLabel: "Other", otherCategoryDetail: "Threat online and at school", status: "pending", lifecycleStage: "submitted", userId: U.other, immediateActionRequired: true });
expect("response carries the urgent alert", { ...urgent.urgentAlert, id: typeof urgent.urgentAlert.id }, { id: "number", acknowledged: false, acknowledgedAt: null });
expect("response carries the active school year", urgent.schoolYear, { id: 2, label: "2026-2027" });
expect("concern row saved", (await db.query(`select user_id, category, status, school_year_id from public.concerns where id = ${cid}`)).rows[0], { user_id: U.other, category: "other", status: "pending", school_year_id: 2 });
expect("intake details saved", (await db.query(`select incident_occurred_at = '2026-12-01T00:30:00Z'::timestamptz as at_ok, incident_location, additional_information, immediate_danger_response, violence_threat_response, urgent_help_response, immediate_action_required, safety_gate_triggered_at is not null as triggered from public.concern_intake_details where concern_id = ${cid}`)).rows[0],
  { at_ok: true, incident_location: "Hallway", additional_information: "It happened twice.", immediate_danger_response: "yes", violence_threat_response: "yes", urgent_help_response: "unsure", immediate_action_required: true, triggered: true });
expect("status history starts at pending", (await db.query(`select changed_by, old_status, new_status from public.concern_status_history where concern_id = ${cid}`)).rows, [{ changed_by: U.other, old_status: null, new_status: "pending" }]);
expect("duplicate involved student kept once with the last role", (await db.query(`select user_id, submitted_role from public.concern_involved_students where concern_id = ${cid}`)).rows, [{ user_id: U.reg, submitted_role: "alleged_respondent" }]);
expect("only counselor is auto-assigned", (await db.query(`select assigned_user_id, assigned_by, reason from public.concern_assignments where concern_id = ${cid}`)).rows, [{ assigned_user_id: U.counselor, assigned_by: U.counselor, reason: "Automatically assigned to the only active guidance counselor." }]);
expect("auto-assignment moves the case to triage", (await db.query(`select lifecycle_stage from public.concerns where id = ${cid}`)).rows[0].lifecycle_stage, "triage");
expect("urgent alert lists the yes answers", (await db.query(`select alert_type, recipient_role, triggering_indicators from public.urgent_alerts where concern_id = ${cid}`)).rows, [{ alert_type: "safety_gate", recipient_role: "guidance_counselor", triggering_indicators: '["immediateDanger", "violenceThreat"]' }]);
expect("counselor gets an urgent notification", (await db.query(`select user_id, type, message, urgent_alert_id = ${urgent.urgentAlert.id} as linked from public.notifications where concern_id = ${cid}`)).rows,
  [{ user_id: U.counselor, type: "info", message: "Urgent safety alert: A new concern requires immediate authorized review.", linked: true }]);
expect("involved student cannot see the concern", n(await as("reg", `select id from public.concerns where id = ${cid}`)), 0);
expect("submission is not audited (Express didn't)", await auditTotal(), 10);

expect("same open title is refused", await submitAs("other", { title: "Threat in the hallway" }), "ERROR: You already submitted this concern. Please wait for the counselor to respond or update the existing concern.");
const routine = await submitAs("other", { title: "Math help", category: "academic" });
expect("routine submission has no urgent alert", [routine.immediateActionRequired, routine.urgentAlert], [false, null]);
expect("routine notification text", (await db.query(`select message, urgent_alert_id from public.notifications where concern_id = ${routine.id}`)).rows, [{ message: "A new student concern is ready for authorized review.", urgent_alert_id: null }]);

// Attachments
const recordSql = (concern, files) => `select public.record_concern_attachments(${concern}, ${lit(JSON.stringify(files))}::jsonb) as r`;
const recordAs = async (who, concern, files) => { const rows = await as(who, recordSql(concern, files)); return Array.isArray(rows) ? rows[0].r : rows; };
const meta = (mimetype, size) => JSON.stringify({ mimetype, size });
expect("owner uploads into the concern folder", n(await as("other", `insert into storage.objects (bucket_id, name, metadata) values ('concern-attachments', '${cid}/photo.jpg', '${meta("image/jpeg", 280000)}'), ('concern-attachments', '${cid}/big.pdf', '${meta("application/pdf", 10485761)}'), ('concern-attachments', '${cid}/fake.pdf', '${meta("image/png", 1000)}'), ('concern-attachments', '${cid}/note.docx', null) returning id`)), 4);
expect("another student cannot upload into that folder", typeof (await as("reg", `insert into storage.objects (bucket_id, name) values ('concern-attachments', '${cid}/x.jpg')`)), "string");
expect("another student cannot record files on someone else's concern", await recordAs("reg", cid, [{ path: `${cid}/photo.jpg`, originalName: "photo.jpg", mime: "image/jpeg", size: 1 }]), "ERROR: You are not allowed to access this concern.");
expect("unknown concern", await recordAs("other", 999999, []), "ERROR: Concern not found.");
expect("file must be in this concern's folder", await recordAs("other", cid, [{ path: `${c1}/a.pdf`, originalName: "a.pdf", mime: "application/pdf", size: 10 }]), "ERROR: Attachments must be uploaded to this concern's folder.");
expect("file must have been uploaded", await recordAs("other", cid, [{ path: `${cid}/missing.jpg`, originalName: "missing.jpg", mime: "image/jpeg", size: 10 }]), "ERROR: Uploaded attachment was not found. Please upload it again.");
expect("extension must match the stored type", await recordAs("other", cid, [{ path: `${cid}/fake.pdf`, originalName: "fake.pdf", mime: "application/pdf", size: 1000 }]), "ERROR: Attachments must be JPG, JPEG, PNG, PDF, DOC, or DOCX files with a matching file type.");
expect("other file types are refused", await recordAs("other", cid, [{ path: `${cid}/photo.jpg`, originalName: "photo.gif", mime: "image/gif", size: 1000 }]), "ERROR: Attachments must be JPG, JPEG, PNG, PDF, DOC, or DOCX files with a matching file type.");
expect("files over 10 MB are refused (stored size wins)", await recordAs("other", cid, [{ path: `${cid}/big.pdf`, originalName: "big.pdf", mime: "application/pdf", size: 10 }]), "ERROR: Each attachment must not exceed 10 MB.");
expect("more than 10 files are refused", await recordAs("other", cid, Array.from({ length: 11 }, (_, i) => ({ path: `${cid}/f${i}.jpg`, originalName: `f${i}.jpg`, mime: "image/jpeg", size: 1 }))), "ERROR: A maximum of 10 attachments is allowed.");
expect("a failed batch records nothing", n((await db.query(`select id from public.concern_attachments where concern_id = ${cid}`)).rows), 0);
const recorded = await recordAs("other", cid, [
  { path: `${cid}/photo.jpg`, originalName: "photo.jpg", mime: "image/jpeg", size: 1 },
  { path: `${cid}/note.docx`, originalName: "Statement.DOCX", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 5000 },
]);
expect("owner records two files", recorded.map((f) => [f.name, f.mimeType, f.size]), [["photo.jpg", "image/jpeg", 280000], ["Statement.DOCX", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", 5000]]);
expect("the same file can't be recorded twice", await recordAs("other", cid, [{ path: `${cid}/photo.jpg`, originalName: "photo.jpg", mime: "image/jpeg", size: 1 }]), "ERROR: This attachment was already recorded.");
expect("student still cannot insert attachment rows directly", await as("other", `insert into public.concern_attachments (concern_id, original_name, stored_name, mime_type, size) values (${cid}, 'a', 'b', 'c', 1)`), "ERROR: permission denied for table concern_attachments");

// Lists and detail
expect("student lists own concerns, newest first", (await as("other", "select public.list_my_concerns() as r"))[0].r.map((c) => c.title), ["Math help", "Threat in the hallway"]);
expect("list filters by category", (await as("other", "select public.list_my_concerns(p_category => 'academic') as r"))[0].r.map((c) => c.id), [routine.id]);
expect("list sorts ascending on request", (await as("other", "select public.list_my_concerns(p_sort_order => 'ASC') as r"))[0].r.map((c) => c.id), [cid, routine.id]);
expect("list shows unread counselor messages only", await (async () => {
  await db.exec(`insert into public.concern_messages (concern_id, sender_role, body, is_internal) values (${cid}, 'guidance_counselor', 'hello', false), (${cid}, 'guidance_counselor', 'internal', true), (${cid}, 'student', 'mine', false)`);
  return (await as("other", "select public.list_my_concerns() as r"))[0].r.find((c) => c.id === cid).unreadMessages;
})(), 1);
expect("involved student's list doesn't include it", (await as("reg", "select public.list_my_concerns() as r"))[0].r, []);
expect("pending user cannot list", await as("pending", "select public.list_my_concerns()"), "ERROR: You are not allowed to perform this action.");

const detail = (await as("other", `select public.get_my_concern_detail(${cid}) as r`))[0].r;
expect("detail has history, files and an empty disposition", [detail.statusHistory.length, detail.files.map((f) => f.name), detail.disposition.lifecycleStage, detail.disposition.withdrawalRequests, detail.report], [1, ["Statement.DOCX", "photo.jpg"], "triage", [], null]);
expect("detail shows intake answers to the student", detail.concern.intakeDetails.safetyResponses.immediateDanger, "yes");
expect("detail view is audited", (await db.query(`select actor_id, event_type, entity_type from public.audit_events where concern_id = ${cid}`)).rows, [{ actor_id: U.other, event_type: "case_view", entity_type: "case_report" }]);
expect("another student cannot open the detail", await as("reg", `select public.get_my_concern_detail(${cid})`), "ERROR: You are not allowed to access this concern.");
expect("unknown concern detail", await as("other", "select public.get_my_concern_detail(999999)"), "ERROR: Concern not found.");

const fileId = detail.files.find((f) => f.name === "photo.jpg").id;
expect("owner opens an attachment", one(await as("other", `select public.open_concern_attachment(${fileId})`)), { name: "photo.jpg", path: `${cid}/photo.jpg`, bucket: "concern-attachments", mimeType: "image/jpeg" });
expect("download is audited", (await db.query(`select entity_id, safe_metadata as meta from public.audit_events where event_type = 'attachment_download'`)).rows, [{ entity_id: String(fileId), meta: { scanStatus: "not_scanned" } }]);
expect("another student cannot open it", await as("reg", `select public.open_concern_attachment(${fileId})`), "ERROR: You are not allowed to access this concern.");
expect("counselor can open it", one(await as("counselor", `select public.open_concern_attachment(${fileId})`)).path, `${cid}/photo.jpg`);
await db.exec(`update public.concern_attachments set scan_status = 'blocked' where id = ${fileId}`);
expect("blocked attachments are refused", await as("other", `select public.open_concern_attachment(${fileId})`), "ERROR: This attachment is blocked.");
expect("unknown attachment", await as("other", "select public.open_concern_attachment(999999)"), "ERROR: Attachment not found.");

// Withdrawal requests
const notifCount = async (user) => Number((await db.query(`select count(*) as c from public.notifications where user_id = '${user}'`)).rows[0].c);
const counselorNotes = await notifCount(U.counselor);
expect("withdrawal needs a reason", await as("other", `select public.request_concern_withdrawal(${cid}, '  ')`), "ERROR: A withdrawal-request reason is required.");
expect("only the reporting student may ask", await as("reg", `select public.request_concern_withdrawal(${cid}, 'please')`), "ERROR: Only the reporting student can request withdrawal.");
expect("counselor cannot use the student withdrawal function", await as("counselor", `select public.request_concern_withdrawal(${cid}, 'x')`), "ERROR: You are not allowed to perform this action.");
expect("direct insert is no longer allowed", await as("other", `insert into public.concern_withdrawal_requests (concern_id, requested_by, reason) values (${cid}, auth.uid(), 'x')`), "ERROR: permission denied for table concern_withdrawal_requests");
const wr = one(await as("other", `select public.request_concern_withdrawal(${cid}, 'We settled it.')`));
expect("student requests withdrawal", wr.decision, "pending");
expect("second pending request refused", await as("other", `select public.request_concern_withdrawal(${cid}, 'again')`), "ERROR: A withdrawal request is already pending.");
expect("counselors notified of the request", [await notifCount(U.counselor) - counselorNotes, (await db.query(`select message from public.notifications where user_id = '${U.counselor}' order by id desc limit 1`)).rows[0].message], [1, "A student withdrawal request requires authorized review."]);
expect("withdrawal request audited", (await db.query(`select actor_id, entity_type, entity_id from public.audit_events where event_type = 'withdrawal_requested'`)).rows, [{ actor_id: U.other, entity_type: "withdrawal", entity_id: String(wr.id) }]);
await db.exec(`update public.concern_withdrawal_requests set decision_note = 'internal only', student_decision_note = 'Shared note' where id = ${wr.id}`);
expect("student cannot read the request table directly", n(await as("other", "select id from public.concern_withdrawal_requests")), 0);
expect("student sees the request in the detail, without internal notes", (await as("other", `select public.get_my_concern_detail(${cid}) as r`))[0].r.disposition.withdrawalRequests.map((w) => Object.keys(w).sort().join(",") + "|" + w.studentDecisionNote), ["decidedAt,decision,id,reason,requestedAt,studentDecisionNote|Shared note"]);
expect("counselor still reads withdrawal requests", n(await as("counselor", "select decision_note from public.concern_withdrawal_requests")), 1);
await db.exec(`update public.concerns set lifecycle_stage = 'closed' where id = ${routine.id}`);
expect("closed case cannot be withdrawn", await as("other", `select public.request_concern_withdrawal(${routine.id}, 'x')`), "ERROR: A closed or withdrawn case cannot receive a new withdrawal request.");
expect("closed case takes no new attachments", await recordAs("other", routine.id, []), "ERROR: Attachments can only be added to an open concern.");

// Follow-up responses
const fu = (await db.query(`insert into public.concern_follow_ups (concern_id, assigned_owner_id, due_at, contact_type, status, student_visible, student_note) values (${cid}, '${U.counselor}', now() + interval '3 days', 'Meeting', 'scheduled', true, 'See you in the office'), (${cid}, '${U.counselor}', now() + interval '3 days', 'Internal', 'scheduled', false, null), (${cid}, '${U.counselor}', now() - interval '3 days', 'Old', 'completed', true, 'Done') returning id`)).rows.map((r) => r.id);
const respond = (who, id, response, note = null) => as(who, `select public.respond_to_follow_up(${cid}, ${id}, ${lit(response)}, ${lit(note)}) as r`);
expect("response must be confirm or reschedule", await respond("other", fu[0], "maybe"), "ERROR: Choose to confirm the appointment or request a new schedule.");
expect("reschedule needs availability", await respond("other", fu[0], "reschedule_requested", " "), "ERROR: Tell the Guidance Office when you are available.");
expect("note is limited to 1000 characters", await respond("other", fu[0], "confirmed", "x".repeat(1001)), "ERROR: The note must not exceed 1000 characters.");
expect("another student cannot respond", await respond("reg", fu[0], "confirmed"), "ERROR: You are not allowed to access this concern.");
expect("hidden follow-up is not found", await respond("other", fu[1], "confirmed"), "ERROR: Appointment not found.");
expect("finished follow-up is not active", await respond("other", fu[2], "confirmed"), "ERROR: This appointment is no longer active.");
const confirmed = (await respond("other", fu[0], "confirmed"))[0].r.followUp;
expect("student confirms", [confirmed.studentResponse, confirmed.dueState, confirmed.contactType, "progressOutcome" in confirmed], ["confirmed", "due_soon", "Meeting", false]);
expect("owner notified of the confirmation", (await db.query(`select message, type from public.notifications where user_id = '${U.counselor}' order by id desc limit 1`)).rows[0], { message: "A student confirmed a follow-up appointment.", type: "info" });
expect("follow-up event recorded", (await db.query(`select event_type, details, actor_id, notification_sent_at is not null as sent from public.concern_follow_up_events where follow_up_id = ${fu[0]}`)).rows, [{ event_type: "student_confirmed", details: "Student confirmed the appointment.", actor_id: U.other, sent: true }]);
expect("reschedule request saved", (await respond("other", fu[0], "reschedule_requested", "Tuesday after 3"))[0].r.followUp.studentResponseNote, "Tuesday after 3");
expect("follow-up responses audited", (await db.query("select entity_id from public.audit_events where event_type = 'follow_up_student_response'")).rows.map((r) => r.entity_id), [String(fu[0]), String(fu[0])]);
expect("detail shows only shared follow-ups", (await as("other", `select public.get_my_concern_detail(${cid}) as r`))[0].r.followUps.map((f) => f.contactType), ["Meeting", "Old"]);

// Involved-student search
expect("search finds active students by name", (await as("other", "select public.search_students('ric') as r"))[0].r.map((s) => s.firstName), ["Rica"]);
expect("search finds by LRN and skips inactive and self", (await as("other", "select public.search_students('10932300') as r"))[0].r.map((s) => s.firstName), ["Rica"]);
expect("search needs two characters", (await as("other", "select public.search_students('r') as r"))[0].r, []);
expect("anon cannot search students", await asAnon("select public.search_students('ric')"), "ERROR: permission denied for function search_students");
expect("pending user cannot search", await as("pending", "select public.search_students('ric')"), "ERROR: You are not allowed to perform this action.");

for (const fn of ["record_concern_attachments", "list_my_concerns", "get_my_concern_detail", "open_concern_attachment", "request_concern_withdrawal", "respond_to_follow_up"]) {
  const granted = (await db.query(`select bool_or(has_function_privilege('anon', p.oid, 'execute')) as a from pg_proc p where p.proname = $1`, [fn])).rows[0].a;
  expect(`anon cannot execute ${fn}`, granted, false);
}
expect("internal helpers are not callable", await as("other", `select public._notify_concern('${U.other}', ${cid}, 'x')`), "ERROR: permission denied for function _notify_concern");

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
