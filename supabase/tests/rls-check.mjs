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
  create table storage.objects (id serial primary key, bucket_id text, name text);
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

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
