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
  -- What a new hosted project grants by default: no select, insert, update or
  -- delete, so every table read or write the app needs must be granted by a migration.
  alter default privileges in schema public grant references, trigger, truncate on tables to anon, authenticated;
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
  -- pg_net: queued HTTP calls are recorded instead of sent.
  create schema net;
  create table net.calls (id bigserial primary key, url text, body jsonb, headers jsonb, timeout_milliseconds int);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
    headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as
    $$ insert into net.calls (url, body, headers, timeout_milliseconds) values (url, body, headers, timeout_milliseconds) returning id $$;
  -- Supabase Vault, without the encryption.
  create schema vault;
  create table vault.decrypted_secrets (id bigserial primary key, name text unique, description text, decrypted_secret text);
  create function vault.create_secret(new_secret text, new_name text default null, new_description text default '') returns bigint
    language sql as $$ insert into vault.decrypted_secrets (name, description, decrypted_secret) values (new_name, new_description, new_secret) returning id $$;
  select vault.create_secret('https://example.supabase.co/functions/v1/', 'edge_functions_url');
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
const pick = (list, keys) => (Array.isArray(list) ? list.map((r) => Object.fromEntries(keys.map((k) => [k, r[k]]))) : list);
const listRequests = async (who) => { const rows = await as(who, "select public.list_revalidation_requests() as r"); return Array.isArray(rows) ? rows[0].r : rows; };
const REQ_KEYS = ["id", "previousGradeLevel", "previousSection", "newGradeLevel", "newSection", "expectedNextGrade", "missedCycleCount", "reviewType"];
expect("counselor lists the pending request with the database review type", pick(await listRequests("counselor"), REQ_KEYS),
  [{ id: 1, previousGradeLevel: "8", previousSection: "Rizal", newGradeLevel: "9", newSection: "Mabini", expectedNextGrade: "9", missedCycleCount: 1, reviewType: "standard" }]);
expect("listed request carries the student and proof", (({ student, schoolYear, schoolIdProofPath }) => ({ student: student.username, schoolYear: schoolYear.label, schoolIdProofPath }))((await listRequests("counselor"))[0]), { student: "rica", schoolYear: "2026-2027", schoolIdProofPath: `${U.reg}/reval.pdf` });
expect("student cannot list revalidation requests", await listRequests("reg"), "ERROR: You do not have permission to review student accounts.");
expect("adviser cannot list revalidation requests", await listRequests("adviser"), "ERROR: You do not have permission to review student accounts.");
expect("anon cannot list revalidation requests", await asAnon("select public.list_revalidation_requests()"), "ERROR: permission denied for function list_revalidation_requests");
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
expect("manual request listed as guidance_manual", pick(await listRequests("counselor"), ["newGradeLevel", "expectedNextGrade", "reviewType"]), [{ newGradeLevel: "10", expectedNextGrade: null, reviewType: "guidance_manual" }]);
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

// Catch-up: last approved in Grade 8 two school years ago, so 2 missed cycles
// and Grade 9 or 10 may be chosen. Cleaned up afterwards so later slices see
// the same students as before.
U.catchUp = "99999999-9999-9999-9999-999999999999";
await signUp(U.catchUp, "kim@gmail.com", regMeta("kim", "109323000009", { first_name: "Kim" }));
await db.exec(`
  update public.profiles set account_status = 'pending_revalidation' where id = '${U.catchUp}';
  insert into public.school_years (label, status) values ('2024-2025', 'archived');
  insert into public.enrollment_validation_history (student_id, school_year_label, grade_level, section,
      school_id_proof_original_name, school_id_proof_stored_name, school_id_proof_mime, school_id_proof_size, validated_at, approved_by_id)
    values ('${U.catchUp}', '2024-2025', '8', 'Luna', 'old.png', '${U.catchUp}/old.png', 'image/png', 1000, now() - interval '2 years', '${U.counselor}');
  insert into storage.objects (bucket_id, name) values ('school-id-proofs', '${U.catchUp}/proof.png');
`);
const catchUpSubmit = (grade) => `select public.submit_revalidation('${grade}', 'Luna', '${U.catchUp}/proof.png', 'proof.png', 'image/png', 1000) as r`;
expect("catch-up submission to Grade 10", (await as("catchUp", catchUpSubmit("10")))[0]?.r?.request?.reviewType, "catch_up");
expect("listed catch-up request matches submit_revalidation", pick(await listRequests("counselor"), REQ_KEYS.slice(1)),
  [{ previousGradeLevel: "8", previousSection: "Luna", newGradeLevel: "10", newSection: "Luna", expectedNextGrade: "9", missedCycleCount: 2, reviewType: "catch_up" }]);
await db.exec(`delete from public.revalidation_requests where user_id = '${U.catchUp}'`);
expect("catch-up student choosing the expected grade is standard", [(await as("catchUp", catchUpSubmit("9")))[0]?.r?.request?.reviewType, (await listRequests("counselor"))[0]?.reviewType], ["standard", "standard"]);
expect("requests of students no longer awaiting revalidation are left out", await (async () => {
  await db.exec(`update public.profiles set account_status = 'active' where id = '${U.catchUp}'`);
  return listRequests("counselor");
})(), []);
await db.exec(`
  delete from public.revalidation_requests where user_id = '${U.catchUp}';
  delete from public.enrollment_validation_history where student_id = '${U.catchUp}';
  delete from storage.objects where name like '${U.catchUp}/%';
  delete from public.student_records where lrn = '109323000009';
  delete from public.notifications where user_id = '${U.catchUp}';
  delete from public.profiles where id = '${U.catchUp}';
  delete from auth.users where id = '${U.catchUp}';
  delete from public.school_years where label = '2024-2025';
`);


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


// ---------------------------------------------------------------------------
// Slice 4: the counselor's case work
// ---------------------------------------------------------------------------
// State here: cid ("Threat in the hallway", by Ben, Rica involved) is in triage,
// pending, assigned to the counselor, with an unacknowledged urgent alert, a
// pending withdrawal request and follow-ups fu[0..2]. routine.id is closed.
const sqlVal = (v) => v === null || v === undefined ? "null" : typeof v === "boolean" || typeof v === "number" ? String(v)
  : typeof v === "object" ? `${lit(JSON.stringify(v))}::jsonb` : lit(v);
const rpc = async (who, fn, args = {}) => {
  const rows = await as(who, `select public.${fn}(${Object.entries(args).map(([k, v]) => `p_${k} => ${sqlVal(v)}`).join(", ")}) as r`);
  return Array.isArray(rows) ? rows[0].r : rows;
};
const NOT_ALLOWED = "ERROR: You are not allowed to perform this action.";
const lastNote = async (user) => (await db.query(`select message, type from public.notifications where user_id = '${user}' order by id desc limit 1`)).rows[0];
const stageOf = async (id) => (await db.query(`select lifecycle_stage as s from public.concerns where id = ${id}`)).rows[0].s;
const auditCount = async (type) => (await audits(type)).length;
const assess = (id, extra = {}) => ({ concern_id: id, severity: "general", severity_rationale: "Low risk", immediate_safety_review_completed: true, immediate_danger_indicators: [], assessment_summary: "Talked with the student", confidentiality_level: "standard", ...extra });

const COUNSELOR_CALLS = [
  ["list_case_queue", {}], ["update_concern_status", { concern_id: cid, status: "read" }], ["get_case_report", { concern_id: cid }],
  ["save_case_report", { concern_id: cid }], ["list_urgent_alerts", {}], ["acknowledge_urgent_alert", { alert_id: urgent.urgentAlert.id, initial_action: "x" }],
  ["generate_concern_report", {}], ["get_flagged_students", {}], ["list_assignable_users", {}], ["list_special_classifications", {}],
  ["get_assessment", { concern_id: cid }], ["save_assessment", assess(cid)], ["get_classifications", { concern_id: cid }],
  ["save_classifications", { concern_id: cid, classifications: [] }], ["get_assignments", { concern_id: cid }],
  ["create_assignment", { concern_id: cid, assigned_user_id: U.counselor, reason: "x" }], ["end_assignment", { concern_id: cid, assignment_id: 1, reason: "x" }],
  ["get_procedures", { concern_id: cid }], ["save_procedure_decision", { concern_id: cid, procedure_key: "aftercare", decision: "confirmed", reason: "x" }],
  ["get_interventions", { concern_id: cid }], ["get_referrals", { concern_id: cid }], ["get_coordination", { concern_id: cid }],
  ["get_case_follow_ups", { concern_id: cid }], ["get_my_follow_up_queue", {}], ["get_case_disposition", { concern_id: cid }],
  ["review_closure", { concern_id: cid }], ["archive_concern", { concern_id: cid, reason: "x" }], ["unarchive_concern", { concern_id: cid }],
  ["reopen_concern", { concern_id: cid, reason: "x", target_stage: "assessed" }],
  ["decide_withdrawal", { concern_id: cid, request_id: wr.id, decision: "approved", decision_note: "x", student_decision_note: "x", continuing_school_action: "x" }],
];
const auditsBefore4 = await auditTotal();
for (const who of ["other", "adviser"]) {
  const refused = [];
  for (const [fn, args] of COUNSELOR_CALLS) if ((await rpc(who, fn, args)) !== NOT_ALLOWED) refused.push(fn);
  expect(`${who} is refused by every counselor function`, refused, []);
}
expect("refused calls change nothing", [await auditTotal() - auditsBefore4, await stageOf(cid)], [0, "triage"]);
expect("adviser cannot read messages", await rpc("adviser", "get_concern_messages", { concern_id: cid }), NOT_ALLOWED);
expect("permission is checked before the concern exists", await rpc("other", "get_assessment", { concern_id: 999999 }), NOT_ALLOWED);
expect("unknown concern", await rpc("counselor", "get_assessment", { concern_id: 999999 }), "ERROR: Concern not found.");

// Queue
const queue = await rpc("counselor", "list_case_queue");
expect("queue lists active concerns newest first", queue.map((c) => c.title), ["Math help", "Threat in the hallway", "t"]);
const qc = queue.find((c) => c.id === cid);
expect("queue row has the counselor fields", [qc.firstName, qc.studentId, qc.concernCount, qc.immediateActionRequired, qc.urgentAlert.acknowledged, qc.activeAssignment.assignedUserName, qc.involvedStudents.map((s) => s.firstName), qc.unreadMessages, qc.nextFollowUp.contactType, qc.assessment],
  ["Ben", "109323000200", 2, true, false, "Gia Lim", ["Rica"], 1, "Meeting", null]);
expect("queue filters by stage", (await rpc("counselor", "list_case_queue", { lifecycle_stage: "triage" })).map((c) => c.id), [cid]);
expect("queue filters by assignee", (await rpc("counselor", "list_case_queue", { assignee_id: U.counselor })).map((c) => c.id), [routine.id, cid]);
expect("queue filters unassessed", (await rpc("counselor", "list_case_queue", { severity: "unassessed" })).length, 3);
expect("queue sorts ascending", (await rpc("counselor", "list_case_queue", { sort_order: "ASC" })).map((c) => c.title), ["t", "Threat in the hallway", "Math help"]);
expect("archive view starts empty", await rpc("counselor", "list_case_queue", { archive_state: "archived" }), []);

// Status
expect("status must be known", await rpc("counselor", "update_concern_status", { concern_id: cid, status: "done" }), "ERROR: Invalid status value.");
expect("resolved goes through closure", await rpc("counselor", "update_concern_status", { concern_id: cid, status: "resolved" }), "ERROR: Use the controlled closure workflow to close a concern.");
expect("status cannot skip a step", await rpc("counselor", "update_concern_status", { concern_id: cid, status: "in_review" }), "ERROR: Concern status cannot move from pending to in_review.");
expect("closed case is read-only", await rpc("counselor", "update_concern_status", { concern_id: routine.id, status: "read" }), "ERROR: Closed or withdrawn cases are read-only until formally reopened.");
expect("counselor marks the concern read", (await rpc("counselor", "update_concern_status", { concern_id: cid, status: "read" })).status, "read");
expect("status change recorded", (await db.query(`select changed_by, old_status, new_status from public.concern_status_history where concern_id = ${cid} order by id desc limit 1`)).rows[0], { changed_by: U.counselor, old_status: "pending", new_status: "read" });
const notesOn = async (user, concern) => (await db.query(`select message from public.notifications where user_id = '${user}' and concern_id = ${concern} order by id`)).rows.map((r) => r.message);
expect("student notified of the status change", (await lastNote(U.other)).message, "Threat in the hallway — Your concern has been read by the guidance counselor.");
expect("person reported is not notified of status changes", await notesOn(U.reg, cid), []);
expect("read cannot go back to pending", await rpc("counselor", "update_concern_status", { concern_id: cid, status: "pending" }), "ERROR: Concern status cannot move from read to pending.");
// The counselor-confirmed role wins over the reporter's choice.
await db.exec(`update public.concern_involved_students set confirmed_role = 'witness' where concern_id = ${cid} and user_id = '${U.reg}'`);
await rpc("counselor", "update_concern_status", { concern_id: cid, status: "in_review" });
expect("involved student confirmed as a witness is notified", await notesOn(U.reg, cid),
  ["A concern in which you are listed has a status update: Your concern is currently in progress."]);
// Undo that step: later checks expect the concern at "read".
await db.exec(`
  update public.concern_involved_students set confirmed_role = null where concern_id = ${cid} and user_id = '${U.reg}';
  update public.concerns set status = 'read' where id = ${cid};
  delete from public.concern_status_history where concern_id = ${cid} and new_status = 'in_review';
  delete from public.notifications where concern_id = ${cid} and message like '%currently in progress.';`);
expect("status changes are not audited (Express didn't)", await auditTotal(), auditsBefore4);

// Urgent alerts
expect("open urgent alerts", (await rpc("counselor", "list_urgent_alerts", { acknowledged: "false" })).map((a) => [a.concernId, a.concern.studentName, a.triggeringIndicators]), [[cid, "Ben Reyes", ["immediateDanger", "violenceThreat"]]]);
expect("acknowledging needs the initial action", await rpc("counselor", "acknowledge_urgent_alert", { alert_id: urgent.urgentAlert.id, initial_action: " " }), "ERROR: Record the initial action taken before acknowledging the alert.");
expect("unknown alert", await rpc("counselor", "acknowledge_urgent_alert", { alert_id: 999999, initial_action: "x" }), "ERROR: Urgent alert not found.");
expect("counselor acknowledges", (({ acknowledged, initialAction, acknowledgedBy }) => ({ acknowledged, initialAction, acknowledgedBy }))(await rpc("counselor", "acknowledge_urgent_alert", { alert_id: urgent.urgentAlert.id, initial_action: "Called the student in" })), { acknowledged: true, initialAction: "Called the student in", acknowledgedBy: U.counselor });
expect("second acknowledgement keeps the first", (await rpc("counselor", "acknowledge_urgent_alert", { alert_id: urgent.urgentAlert.id, initial_action: "Other" })).initialAction, "Called the student in");
expect("no open alerts left", await rpc("counselor", "list_urgent_alerts", { acknowledged: "false" }), []);

// Assignments
expect("assignees are active counselors", (await rpc("counselor", "list_assignable_users")).assignees.map((a) => a.id), [U.counselor]);
expect("assignment needs a reason", await rpc("counselor", "create_assignment", { concern_id: cid, assigned_user_id: U.counselor, reason: "" }), "ERROR: Select an authorized assignee and record the assignment reason.");
expect("adviser cannot be assigned", await rpc("counselor", "create_assignment", { concern_id: cid, assigned_user_id: U.adviser, reason: "x" }), "ERROR: The selected user is not an authorized case assignee.");
const asg = (await rpc("counselor", "create_assignment", { concern_id: cid, assigned_user_id: U.counselor, reason: "Taking over" })).assignment;
expect("reassignment ends the earlier one", (await db.query(`select reason, end_reason, ended_at is null as open from public.concern_assignments where concern_id = ${cid} order by id`)).rows,
  [{ reason: "Automatically assigned to the only active guidance counselor.", end_reason: "Reassigned by authorized guidance personnel", open: false }, { reason: "Taking over", end_reason: null, open: true }]);
expect("assignments listed newest first", (await rpc("counselor", "get_assignments", { concern_id: cid })).assignments.map((a) => a.id)[0], asg.id);
expect("ending needs a reason", await rpc("counselor", "end_assignment", { concern_id: cid, assignment_id: asg.id, reason: "" }), "ERROR: An end reason is required.");
expect("ending an unknown assignment", await rpc("counselor", "end_assignment", { concern_id: cid, assignment_id: 999999, reason: "x" }), "ERROR: Active assignment not found.");
expect("assignment audited", (await audits("assignment_created")).map((a) => [a.actor, a.type, a.id]), [[U.counselor, "assignment", String(asg.id)]]);

// Assessment
const ga = await rpc("counselor", "get_assessment", { concern_id: cid });
expect("assessment view", [ga.assessment, ga.lifecycleStage, ga.concernContext.safetyResponses.immediateDanger, ga.concernContext.immediateActionRequired], [null, "triage", "yes", true]);
expect("assessment view audited", (await audits("case_view")).filter((a) => a.type === "assessment").length, 1);
expect("severity must be valid", await rpc("counselor", "save_assessment", assess(cid, { severity: "huge" })), "ERROR: Select a valid severity and confidentiality level.");
expect("safety review must be done", await rpc("counselor", "save_assessment", assess(cid, { immediate_safety_review_completed: false })), "ERROR: Complete the immediate-safety review before saving the assessment.");
expect("summary is required", await rpc("counselor", "save_assessment", assess(cid, { assessment_summary: " " })), "ERROR: Assessment summary and severity rationale are required.");
expect("indicators must be text", await rpc("counselor", "save_assessment", assess(cid, { immediate_danger_indicators: [1] })), "ERROR: Immediate-danger indicators are invalid.");
expect("deadline must be a date", await rpc("counselor", "save_assessment", assess(cid, { response_due_at: "soon" })), "ERROR: Response deadline is invalid.");
expect("high risk needs a deadline", await rpc("counselor", "save_assessment", assess(cid, { severity: "high_risk" })), "ERROR: High-Risk assessment requires an active authorized assignment and response deadline.");
const saved = await rpc("counselor", "save_assessment", assess(cid, { severity: "high_risk", confidentiality_level: "restricted", immediate_danger_indicators: ["weapon mentioned"], response_due_at: "2026-12-20T00:00:00Z" }));
expect("high-risk assessment saved", [saved.assessment.severity, saved.assessment.immediateDangerIndicators, saved.assessment.assessorName, saved.lifecycleStage, await stageOf(cid)], ["high_risk", ["weapon mentioned"], "Gia Lim", "assessed", "assessed"]);
expect("assessment audited with severity only", (await audits("assessment_changed")).map((a) => [a.type, a.meta.severity, a.meta.confidentialityLevel, Object.keys(a.meta).length]), [["assessment", "high_risk", "restricted", 2]]);

// Classifications
expect("classifications must be a list", await rpc("counselor", "save_classifications", { concern_id: cid, classifications: { key: "bullying" } }), "ERROR: Classifications must be an array.");
expect("each needs a reason", await rpc("counselor", "save_classifications", { concern_id: cid, classifications: [{ key: "bullying", reason: " " }] }), "ERROR: Each classification requires a reason.");
expect("no duplicates", await rpc("counselor", "save_classifications", { concern_id: cid, classifications: [{ key: "bullying", reason: "a" }, { key: "bullying", reason: "b" }] }), "ERROR: Duplicate classifications are not allowed.");
expect("unknown classification", await rpc("counselor", "save_classifications", { concern_id: cid, classifications: [{ key: "nope", reason: "a" }] }), "ERROR: One or more classifications are invalid.");
expect("classification saved", (await rpc("counselor", "save_classifications", { concern_id: cid, classifications: [{ key: "safety_risk", reason: "Threat reported" }] })).classifications.map((c) => [c.key, c.reason, c.classifiedBy]), [["safety_risk", "Threat reported", "Gia Lim"]]);
expect("replacing classifications deactivates the old", (await rpc("counselor", "save_classifications", { concern_id: cid, classifications: [{ key: "harassment", reason: "Online messages" }] })).classifications.map((c) => c.key), ["harassment"]);
await rpc("counselor", "save_classifications", { concern_id: cid, classifications: [{ key: "safety_risk", reason: "Threat reported" }, { key: "harassment", reason: "Online messages" }] });
expect("classification catalog lists mapped procedures", (await rpc("counselor", "list_special_classifications")).classifications.find((c) => c.key === "safety_risk").policiesAndProcedures.length > 0, true);
expect("queue filters by classification", (await rpc("counselor", "list_case_queue", { classification: "harassment" })).map((c) => c.id), [cid]);

// Procedures
const procs = await rpc("counselor", "get_procedures", { concern_id: cid });
expect("category suggestion listed", procs.procedures.filter((p) => p.key === "guidance_intervention").map((p) => [p.source, p.decision]), [["category_suggestion", "suggested"]]);
expect("classification suggestions listed", procs.procedures.some((p) => p.source === "classification_suggestion"), true);
expect("all active procedures available", procs.availableProcedures.length, Number((await db.query("select count(*) as c from public.policies_and_procedures where active")).rows[0].c));
expect("decision must be valid", await rpc("counselor", "save_procedure_decision", { concern_id: cid, procedure_key: "guidance_intervention", decision: "maybe" }), "ERROR: Select a valid procedure decision.");
expect("unknown procedure", await rpc("counselor", "save_procedure_decision", { concern_id: cid, procedure_key: "nope", decision: "confirmed" }), "ERROR: Procedure not found.");
expect("removing a suggestion needs a reason", await rpc("counselor", "save_procedure_decision", { concern_id: cid, procedure_key: "guidance_intervention", decision: "removed" }), "ERROR: A reason is required when removing a suggestion or adding a manual procedure.");
expect("manual procedure needs a reason", await rpc("counselor", "save_procedure_decision", { concern_id: cid, procedure_key: "career_guidance", decision: "confirmed" }), "ERROR: A reason is required when removing a suggestion or adding a manual procedure.");
expect("checkpoints block completion", await rpc("counselor", "save_procedure_decision", { concern_id: cid, procedure_key: "anti_bullying", decision: "completed", reason: "x" }), "ERROR: Complete all required procedure checkpoints before marking this procedure completed.");
expect("suggestion confirmed without a reason", (await rpc("counselor", "save_procedure_decision", { concern_id: cid, procedure_key: "guidance_intervention", decision: "confirmed" })).procedures.find((p) => p.key === "guidance_intervention").decision, "confirmed");
expect("manual procedure added with a reason", (await rpc("counselor", "save_procedure_decision", { concern_id: cid, procedure_key: "career_guidance", decision: "confirmed", reason: "Student asked" })).procedures.find((p) => p.key === "career_guidance").source, "manual");
expect("procedure decisions audited", (await audits("procedure_changed")).map((a) => a.meta.decision), ["confirmed", "confirmed"]);

// Interventions
const iv = (extra = {}) => ({ concern_id: cid, intervention_type: "Counseling", plan: "Weekly sessions", responsible_user_id: U.counselor, target_outcome: "Feels safe", ...extra });
expect("intervention fields required", await rpc("counselor", "create_intervention", iv({ plan: "" })), "ERROR: Intervention type, plan, responsible counselor, target outcome, and valid status are required.");
expect("completed intervention needs an outcome", await rpc("counselor", "create_intervention", iv({ status: "completed" })), "ERROR: Record the intervention outcome before completion.");
expect("responsible must be a counselor", await rpc("counselor", "create_intervention", iv({ responsible_user_id: U.adviser })), "ERROR: Select an authorized responsible counselor.");
const intervention = (await rpc("counselor", "create_intervention", iv({ status: "in_progress" }))).intervention;
expect("intervention started", [intervention.status, intervention.startedAt !== null, intervention.responsibleUserName, await stageOf(cid)], ["in_progress", true, "Gia Lim", "active_intervention"]);
expect("intervention status must be valid", await rpc("counselor", "update_intervention", { concern_id: cid, intervention_id: intervention.id, status: "paused" }), "ERROR: A valid intervention status is required.");
expect("unknown intervention", await rpc("counselor", "update_intervention", { concern_id: cid, intervention_id: 999999, status: "planned" }), "ERROR: Intervention not found.");
expect("completion needs an outcome", await rpc("counselor", "update_intervention", { concern_id: cid, intervention_id: intervention.id, status: "completed" }), "ERROR: Record the intervention outcome before completion.");
expect("intervention completed", (await rpc("counselor", "update_intervention", { concern_id: cid, intervention_id: intervention.id, status: "completed", outcome: "Improved" })).intervention.completedAt !== null, true);
expect("interventions listed and audited", [(await rpc("counselor", "get_interventions", { concern_id: cid })).interventions.length, await auditCount("intervention_created"), await auditCount("intervention_changed")], [1, 1, 1]);

// Referrals
const rf = (extra = {}) => ({ concern_id: cid, destination_type: "health_service", destination_name: "RHU", urgency: "priority", reason: "Assessment", information_disclosed: "Summary only", authority_or_consent_note: "Parent consent", ...extra });
expect("referral fields required", await rpc("counselor", "create_referral", rf({ authority_or_consent_note: "" })), "ERROR: Destination, urgency, reason, disclosed information, and authority/consent note are required.");
const referral = (await rpc("counselor", "create_referral", rf())).referral;
expect("referral planned", [referral.status, referral.referredByName], ["planned", "Gia Lim"]);
const moveReferral = (status, reason = "Update", extra = {}) => rpc("counselor", "update_referral", { concern_id: cid, referral_id: referral.id, status, change_reason: reason, ...extra });
expect("change needs a reason", await moveReferral("sent", ""), "ERROR: A valid status and change reason are required.");
expect("unknown referral", await rpc("counselor", "update_referral", { concern_id: cid, referral_id: 999999, status: "sent", change_reason: "x" }), "ERROR: Referral not found.");
expect("same status refused", await moveReferral("planned"), "ERROR: Referral already has that status.");
expect("transition rules", await moveReferral("completed"), "ERROR: Referral cannot move from planned to completed.");
expect("referral sent", [(await moveReferral("sent", "Handed over")).referral.referredAt !== null, await stageOf(cid)], [true, "referred"]);
await moveReferral("accepted", "Confirmed by RHU");
expect("completion needs an outcome", await moveReferral("completed"), "ERROR: Record the referral outcome before completion.");
expect("referral history kept", (await rpc("counselor", "get_referrals", { concern_id: cid })).referrals[0].statusHistory.map((h) => [h.oldStatus, h.newStatus, h.changeReason]),
  [[null, "planned", "Referral plan created."], ["planned", "sent", "Handed over"], ["sent", "accepted", "Confirmed by RHU"]]);

// Coordination
const co = (extra = {}) => ({ concern_id: cid, coordination_type: "parent", person_contacted: "Rosa Cruz", contact_method: "Phone", reason: "Update", information_disclosed: "Meeting time", authority_or_consent_note: "Policy", ...extra });
expect("coordination fields required", await rpc("counselor", "create_coordination", co({ contact_method: " " })), "ERROR: Coordination type, person, method, reason, disclosed information, authority, and delivery status are required.");
expect("delivery status must be valid", await rpc("counselor", "create_coordination", co({ delivery_status: "lost" })), "ERROR: Coordination type, person, method, reason, disclosed information, authority, and delivery status are required.");
const coord = (await rpc("counselor", "create_coordination", co({ delivery_status: "sent" }))).coordination;
expect("coordination recorded", [coord.deliveryStatus, coord.coordinatedAt !== null, coord.authorizedByName], ["sent", true, "Gia Lim"]);
expect("update needs a valid status", await rpc("counselor", "update_coordination", { concern_id: cid, coordination_id: coord.id, delivery_status: "x" }), "ERROR: A valid delivery status is required.");
expect("unknown coordination", await rpc("counselor", "update_coordination", { concern_id: cid, coordination_id: 999999, delivery_status: "sent" }), "ERROR: Coordination record not found.");
expect("coordination delivered", (await rpc("counselor", "update_coordination", { concern_id: cid, coordination_id: coord.id, delivery_status: "delivered", outcome: "Parent informed" })).coordination.outcome, "Parent informed");
expect("coordination audited", [await auditCount("coordination_created"), await auditCount("coordination_changed")], [1, 1]);

// Follow-ups
const fuArgs = (extra = {}) => ({ concern_id: cid, assigned_owner_id: U.counselor, due_at: "2026-12-30T01:00:00Z", contact_type: "Check-in", next_action: "Talk", ...extra });
expect("follow-up fields required", await rpc("counselor", "create_follow_up", fuArgs({ due_at: "later" })), "ERROR: Owner, valid due date, contact type, and next action are required.");
expect("shared follow-up needs a note", await rpc("counselor", "create_follow_up", fuArgs({ student_visible: true })), "ERROR: Add a student-safe appointment note when sharing the follow-up.");
expect("owner must be a counselor", await rpc("counselor", "create_follow_up", fuArgs({ assigned_owner_id: U.adviser })), "ERROR: Select an authorized follow-up owner.");
const newFu = (await rpc("counselor", "create_follow_up", fuArgs({ student_visible: true, student_note: "Room 2" }))).followUp;
expect("follow-up scheduled", [newFu.status, newFu.assignedOwnerName, newFu.studentNote, await stageOf(cid)], ["scheduled", "Gia Lim", "Room 2", "follow_up"]);
expect("owner and student notified", [await lastNote(U.counselor), (await lastNote(U.other)).message],
  [{ message: "A follow-up has been assigned to you.", type: "info" }, "A Guidance Office follow-up has been scheduled. Open your concern for the approved appointment details."]);
const upd = (id, extra = {}) => rpc("counselor", "update_follow_up", { concern_id: cid, follow_up_id: id, assigned_owner_id: U.counselor, due_at: "2026-12-29T02:00:00Z", status: "scheduled", reason: "Moved", ...extra });
expect("update needs a reason", await upd(fu[0], { reason: "" }), "ERROR: Owner, valid due date, status, and change reason are required.");
expect("update status must be allowed", await upd(fu[0], { status: "completed" }), "ERROR: Owner, valid due date, status, and change reason are required.");
expect("unknown follow-up", await upd(999999), "ERROR: Follow-up not found.");
expect("finished follow-up cannot move", await upd(fu[2]), "ERROR: Completed, missed, or cancelled follow-ups cannot be rescheduled.");
const moved = (await upd(fu[0], { student_visible: true, student_note: "New room" })).followUp;
expect("new time clears the student's answer", [moved.studentResponse, moved.studentResponseNote, moved.studentNote], [null, null, "New room"]);
expect("reschedule notifies owner and student", [(await lastNote(U.counselor)).message, (await lastNote(U.other)).message],
  ["An assigned follow-up has been rescheduled.", "A Guidance Office follow-up appointment has been updated. Open your concern for approved details."]);
expect("same time keeps the answer", await (async () => {
  await db.exec(`update public.concern_follow_ups set student_response = 'confirmed' where id = ${fu[0]}`);
  return (await upd(fu[0], { student_visible: true, student_note: "New room" })).followUp.studentResponse;
})(), "confirmed");
expect("completion fields required", await rpc("counselor", "complete_follow_up", { concern_id: cid, follow_up_id: fu[1], progress_outcome: "ok", remaining_risk: "", next_action: "x" }), "ERROR: Outcome, remaining risk, and next action are required.");
expect("only an active follow-up completes", await rpc("counselor", "complete_follow_up", { concern_id: cid, follow_up_id: fu[2], progress_outcome: "ok", remaining_risk: "low", next_action: "x" }), "ERROR: Only an active follow-up can be completed.");
const done = await rpc("counselor", "complete_follow_up", { concern_id: cid, follow_up_id: fu[1], progress_outcome: "Better", remaining_risk: "Low", next_action: "Check again", next_follow_up_at: "2027-01-05T01:00:00Z" });
expect("completion schedules the next one", [done.followUp.status, typeof done.nextFollowUpId, (await lastNote(U.counselor)).message], ["completed", "number", "A next follow-up has been assigned after completion of the previous follow-up."]);
expect("follow-ups audited", [await auditCount("follow_up_created"), await auditCount("follow_up_changed"), await auditCount("follow_up_completed")], [1, 2, 1]);
const overdueId = (await db.query(`insert into public.concern_follow_ups (concern_id, assigned_owner_id, due_at, contact_type, status) values (${cid}, '${U.counselor}', now() - interval '2 days', 'Missed call', 'scheduled') returning id`)).rows[0].id;
const notesBeforeQueue = await notifCount(U.counselor);
const fq = await rpc("counselor", "get_my_follow_up_queue");
expect("queue counts", [fq.counts.overdue, fq.counts.high_risk, fq.followUps.length], [1, fq.followUps.length, fq.followUps.length]);
expect("overdue follow-up marked due", (await db.query(`select status from public.concern_follow_ups where id = ${overdueId}`)).rows[0].status, "due");
expect("overdue reminder and high-risk escalation sent once", [await notifCount(U.counselor) - notesBeforeQueue, (await rpc("counselor", "get_my_follow_up_queue"), await notifCount(U.counselor) - notesBeforeQueue)], [2, 2]);
expect("escalation text", (await db.query(`select message from public.notifications where user_id = '${U.counselor}' order by id desc limit 2`)).rows.map((r) => r.message),
  ["A High-Risk follow-up is overdue and requires authorized review.", "A follow-up assigned to you is overdue. Review the case queue."]);
expect("queue filter", (await rpc("counselor", "get_my_follow_up_queue", { queue: "overdue" })).followUps.map((f) => f.id), [overdueId]);
await db.exec(`update public.concern_follow_ups set status = 'cancelled' where id = ${overdueId}`);

// Messages
expect("student reads the thread", await (async () => { const t = await rpc("other", "get_concern_messages", { concern_id: cid }); return [t.messages.map((m) => m.body), t.canReply]; })(), [["hello", "mine"], true]);
expect("reading marks messages read", (await rpc("other", "list_my_concerns")).find((c) => c.id === cid).unreadMessages, 0);
expect("involved student cannot read the thread", await rpc("reg", "get_concern_messages", { concern_id: cid }), "ERROR: You are not allowed to access this concern.");
const post = (who, body, extra = {}) => rpc(who, "post_concern_message", { concern_id: cid, body, ...extra });
expect("message needs text", await post("other", "  "), "ERROR: Write a message before sending.");
expect("message length limit", await post("other", "x".repeat(5001)), "ERROR: Messages must not exceed 5000 characters.");
expect("five attachments at most", await post("other", "files", { files: Array.from({ length: 6 }, () => ({})) }), "ERROR: A maximum of 5 attachments is allowed per message.");
expect("internal notes take no files", await post("counselor", "note", { internal: true, files: [{}] }), "ERROR: Internal notes cannot include attachments.");
expect("another student cannot post", await post("reg", "hi"), "ERROR: You are not allowed to access this concern.");
await as("other", `insert into storage.objects (bucket_id, name, metadata) values ('concern-attachments', '${cid}/msg.png', '${meta("image/png", 2000)}')`);
expect("message file must be uploaded", await post("other", "see file", { files: [{ path: `${cid}/gone.png`, originalName: "gone.png", mime: "image/png", size: 1 }] }), "ERROR: Uploaded attachment was not found. Please upload it again.");
expect("failed post saves no message", n((await db.query(`select id from public.concern_messages where body = 'see file'`)).rows), 0);
const sent = (await post("other", "see file", { internal: true, files: [{ path: `${cid}/msg.png`, originalName: "msg.png", mime: "image/png", size: 1 }] })).message;
expect("student message with a file", [sent.internal, sent.senderName, sent.mine, sent.attachments.map((a) => [a.name, a.size])], [false, "Ben Reyes", true, [["msg.png", 2000]]]);
expect("counselors notified of a student message", (await lastNote(U.counselor)).message, 'New student message on "Threat in the hallway".');
const studentNotes = await notifCount(U.other);
expect("internal note", (await post("counselor", "Keep an eye on this", { internal: true })).message.internal, true);
expect("internal note does not notify the student", await notifCount(U.other), studentNotes);
expect("counselor reply", (await post("counselor", "Please drop by")).message.senderName, "Guidance Office");
expect("student notified of the reply", (await lastNote(U.other)).message, "The Guidance Office sent you a message about your concern.");
expect("student never sees internal notes", (await rpc("other", "get_concern_messages", { concern_id: cid })).messages.map((m) => m.body), ["hello", "mine", "see file", "Please drop by"]);
expect("counselor unread count clears on read", [(await rpc("counselor", "list_case_queue")).find((c) => c.id === cid).unreadMessages, (await rpc("counselor", "get_concern_messages", { concern_id: cid }), (await rpc("counselor", "list_case_queue")).find((c) => c.id === cid).unreadMessages)], [2, 0]);
expect("messages audited", await auditCount("message_posted"), 3);
expect("message file opens through slice 3", one(await as("counselor", `select public.open_concern_attachment(${sent.attachments[0].id})`)).path, `${cid}/msg.png`);

// Counselor report
const rep = await rpc("counselor", "save_case_report", { concern_id: cid, findings: "Confirmed", follow_up_required: true });
expect("report saved", [rep.findings, rep.counselorId, rep.followUpRequired], ["Confirmed", U.counselor, true]);
expect("no legacy follow-up while one is active", n((await db.query(`select id from public.concern_follow_ups where concern_id = ${cid} and legacy_requirement`)).rows), 0);
const full = await rpc("counselor", "get_case_report", { concern_id: cid });
expect("full report", [full.student.lrn, full.report.findings, full.urgentAlert.acknowledgedBy.name, full.assessment.severity, full.assignment.name, full.referrals.length, full.statusHistory.map((h) => h.changedBy), full.files.some((f) => f.path === `${cid}/msg.png`)],
  ["109323000200", "Confirmed", "Gia Lim", "high_risk", "Gia Lim", 1, ["Ben Reyes", "Gia Lim"], true]);
expect("report save and view audited", [await auditCount("case_report_changed"), (await audits("case_view")).filter((a) => a.type === "case_report" && a.actor === U.counselor).length], [1, 1]);

// Overall report and flagged students
expect("report dates must be valid", await rpc("counselor", "generate_concern_report", { start_date: "not a date" }), "ERROR: Report dates are invalid.");
const overall = await rpc("counselor", "generate_concern_report");
expect("overall report summary", [overall.summary.total, overall.summary.byStatus, overall.summary.byCategory.other, overall.concerns.length], [3, { read: 1, pending: 2, resolved: 0, in_review: 0 }, 1, 3]);
expect("overall report filters by category (legacy rows match by name)", (await rpc("counselor", "generate_concern_report", { category: "academic" })).summary.total, 2);
expect("export audited", (await audits("case_export")).map((a) => a.type), ["overall_report", "overall_report"]);
expect("school year must be valid", await rpc("counselor", "get_flagged_students", { school_year_id: 0 }), "ERROR: A valid school year is required.");
expect("unknown school year", await rpc("counselor", "get_flagged_students", { school_year_id: 999 }), "ERROR: School year not found.");
const flagged = await rpc("counselor", "get_flagged_students");
expect("frequent reporters", [flagged.schoolYear.label, flagged.frequentReporters.map((s) => [s.firstName, s.reportCount]), flagged.frequentlyInvolved], ["2026-2027", [["Ben", 2]], []]);

// Withdrawal decision
expect("decision fields required", await rpc("counselor", "decide_withdrawal", { concern_id: cid, request_id: wr.id, decision: "rejected", decision_note: "x", student_decision_note: "", continuing_school_action: "x" }), "ERROR: Decision, internal note, student-safe note, and continuing-school-action disposition are required.");
expect("unknown request", await rpc("counselor", "decide_withdrawal", { concern_id: cid, request_id: 999999, decision: "rejected", decision_note: "x", student_decision_note: "x", continuing_school_action: "x" }), "ERROR: Withdrawal request not found.");
const decide = (decision) => rpc("counselor", "decide_withdrawal", { concern_id: cid, request_id: wr.id, decision, decision_note: "Safety first", student_decision_note: "We will keep helping", continuing_school_action: "Monitoring" });
expect("counselor rejects the withdrawal", (await decide("rejected")).decision, "rejected");
expect("decision is final", await decide("approved"), "ERROR: Withdrawal request was already decided.");
expect("student told of the decision", (await lastNote(U.other)).message, "Your withdrawal request was rejected. Open the concern to view the decision note.");
expect("disposition lists the decided request", (await rpc("counselor", "get_case_disposition", { concern_id: cid })).withdrawalRequests.map((w) => [w.decision, w.decision_note]), [["rejected", "Safety first"]]);

// Closure review on a case with open work
const review = await rpc("counselor", "review_closure", { concern_id: cid });
expect("open work blocks closure", [review.eligible, review.items.filter((i) => !i.complete).map((i) => i.key)], [false, ["procedures", "referrals", "follow_ups"]]);
const closeArgs = (id) => ({ concern_id: id, closure_reason: "Resolved", case_outcome: "Safe", intervention_disposition: "Done", referral_disposition: "None", follow_up_disposition: "None", residual_risk: "Low", student_safe_summary: "We are done" });
expect("closure fields required", await rpc("counselor", "close_concern", { ...closeArgs(cid), residual_risk: "" }), "ERROR: All closure disposition and student-safe summary fields are required.");
expect("ineligible case cannot close", await rpc("counselor", "close_concern", closeArgs(cid)), "ERROR: Run a fresh eligible closure review before closing the case.");
expect("archive needs a closed case", await rpc("counselor", "archive_concern", { concern_id: cid, reason: "Old" }), "ERROR: Only closed or withdrawn cases may enter the records archive.");

// Full lifecycle on a simple case
const seat = await submitAs("reg", { title: "Seat change", category: "academic" });
await rpc("counselor", "save_assessment", assess(seat.id));
const r1 = await rpc("counselor", "review_closure", { concern_id: seat.id });
expect("simple case is eligible", [r1.eligible, typeof r1.reviewId, await stageOf(seat.id)], [true, "number", "closure_review"]);
await rpc("counselor", "save_case_report", { concern_id: seat.id, admin_notes: "One more note" });
expect("a change during review sends the case back", await stageOf(seat.id), "assessed");
expect("closing needs a fresh review", await rpc("counselor", "close_concern", closeArgs(seat.id)), "ERROR: Run a fresh eligible closure review before closing the case.");
await rpc("counselor", "review_closure", { concern_id: seat.id });
const closed = await rpc("counselor", "close_concern", closeArgs(seat.id));
expect("case closed", [closed.lifecycleStage, (await db.query(`select status from public.concerns where id = ${seat.id}`)).rows[0].status, (await lastNote(U.reg)).message],
  ["closed", "resolved", "Your case has been closed. Open the concern to view the Guidance Office closing summary."]);
expect("closed case is read-only", await rpc("counselor", "save_assessment", assess(seat.id)), "ERROR: Closed or withdrawn cases are read-only until formally reopened.");
expect("closed case cannot be reviewed", await rpc("counselor", "review_closure", { concern_id: seat.id }), "ERROR: This case already has a final lifecycle disposition.");
expect("closed case cannot close again", await rpc("counselor", "close_concern", closeArgs(seat.id)), "ERROR: Case is already closed.");
expect("closed thread takes no replies", [(await rpc("reg", "get_concern_messages", { concern_id: seat.id })).canReply, await rpc("reg", "post_concern_message", { concern_id: seat.id, body: "hi" })],
  [false, "ERROR: This concern is closed or archived. Contact the Guidance Office if you need further help."]);
expect("disposition lists the closure", (await rpc("counselor", "get_case_disposition", { concern_id: seat.id })).closures.map((c) => [c.caseOutcome, c.closedByName]), [["Safe", "Gia Lim"]]);
expect("archive needs a reason", await rpc("counselor", "archive_concern", { concern_id: seat.id, reason: " " }), "ERROR: An archive reason is required.");
expect("closed case archived", (await rpc("counselor", "archive_concern", { concern_id: seat.id, reason: "School year ended" })).message, "Closed case moved to the records archive.");
expect("archived case leaves the active queue", [(await rpc("counselor", "list_case_queue")).some((c) => c.id === seat.id), (await rpc("counselor", "list_case_queue", { archive_state: "archived" })).map((c) => c.id)], [false, [seat.id]]);
expect("already archived", await rpc("counselor", "archive_concern", { concern_id: seat.id, reason: "x" }), "ERROR: Concern is already archived.");
expect("archived case is read-only", await rpc("counselor", "save_case_report", { concern_id: seat.id }), "ERROR: Archived records are read-only. Return the record from archive before making changes.");
expect("archived case cannot be reviewed", await rpc("counselor", "review_closure", { concern_id: seat.id }), "ERROR: Unarchive the record before closure review.");
expect("archived case cannot be reopened", await rpc("counselor", "reopen_concern", { concern_id: seat.id, reason: "x", target_stage: "assessed" }), "ERROR: Unarchive the record before reopening.");
expect("only archived cases unarchive", await rpc("counselor", "unarchive_concern", { concern_id: cid }), "ERROR: Archived concern not found.");
expect("case returned from archive", (await rpc("counselor", "unarchive_concern", { concern_id: seat.id })).message, "Concern returned from the records archive.");
expect("archive history kept", (await rpc("counselor", "get_case_disposition", { concern_id: seat.id })).archiveEvents.map((e) => [e.action, e.reason]),
  [["unarchived", "Returned to active records by authorized guidance personnel."], ["archived", "School year ended"]]);
expect("reopen needs a reason and stage", await rpc("counselor", "reopen_concern", { concern_id: seat.id, reason: "x", target_stage: "closed" }), "ERROR: A reopening reason and approved active stage are required.");
expect("only closed cases reopen", await rpc("counselor", "reopen_concern", { concern_id: cid, reason: "x", target_stage: "assessed" }), "ERROR: Only closed or withdrawn cases can be reopened.");
expect("case reopened", [await rpc("counselor", "reopen_concern", { concern_id: seat.id, reason: "New incident", target_stage: "follow_up" }), (await lastNote(U.reg)).message],
  [{ status: "in_review", lifecycleStage: "follow_up" }, "Your case has been reopened for further Guidance Office action."]);
await rpc("counselor", "save_case_report", { concern_id: seat.id, follow_up_required: true });
expect("report checkbox creates a legacy follow-up", (await db.query(`select due_at, contact_type, legacy_requirement, student_visible from public.concern_follow_ups where concern_id = ${seat.id}`)).rows,
  [{ due_at: null, contact_type: "Report checkbox follow-up requirement", legacy_requirement: true, student_visible: false }]);
expect("legacy follow-up shows in the queue", (await rpc("counselor", "get_my_follow_up_queue", { queue: "legacy" })).followUps.map((f) => f.concernId), [seat.id]);
expect("lifecycle actions audited", [await auditCount("closure_reviewed"), await auditCount("case_closed"), await auditCount("record_archived"), await auditCount("record_unarchived"), await auditCount("case_reopened"), await auditCount("withdrawal_decided")], [3, 1, 1, 1, 1, 1]);

// Approving a withdrawal ends the case
const wr2 = one(await as("other", `select public.request_concern_withdrawal(${cid}, 'Really settled now')`));
expect("approved withdrawal", [(await rpc("counselor", "decide_withdrawal", { concern_id: cid, request_id: wr2.id, decision: "approved", decision_note: "ok", student_decision_note: "ok", continuing_school_action: "None" })).lifecycleStage,
  (await db.query(`select status from public.concerns where id = ${cid}`)).rows[0].status], ["withdrawn", "resolved"]);
expect("withdrawn case is read-only", await rpc("counselor", "create_follow_up", fuArgs()), "ERROR: Closed or withdrawn cases are read-only until formally reopened.");
expect("audit metadata holds no free text", n((await db.query("select id from public.audit_events where safe_metadata::text ~* 'taking over|safety first|threat reported|school year ended'")).rows), 0);

for (const fn of [...new Set([...COUNSELOR_CALLS.map(([f]) => f), "get_concern_messages", "post_concern_message", "create_intervention", "update_intervention", "create_referral", "update_referral", "create_coordination", "update_coordination", "create_follow_up", "update_follow_up", "complete_follow_up", "close_concern"])]) {
  const r = (await db.query(`select bool_or(has_function_privilege('anon', p.oid, 'execute')) as a, bool_and(has_function_privilege('authenticated', p.oid, 'execute')) as b from pg_proc p where p.proname = $1 and p.pronamespace = 'public'::regnamespace`, [fn])).rows[0];
  expect(`only signed-in users may call ${fn}`, r, { a: false, b: true });
}
expect("case helpers are not callable", await as("counselor", `select public._closure_checklist(${cid})`), "ERROR: permission denied for function _closure_checklist");

// ---------------------------------------------------------------------------
// Slice 5: notifications (list, unread count, mark read) and Realtime
// ---------------------------------------------------------------------------
const myNotes = (who) => rpc(who, "get_my_notifications");
const unreadOf = async (user) => Number((await db.query(`select count(*) as c from public.notifications where user_id = '${user}' and not read_flag`)).rows[0].c);
await db.exec(`
  insert into public.notifications (user_id, concern_id, message, type) values ('${U.pending}', ${c1}, 'Pending user note', 'info');
  insert into public.notifications (user_id, concern_id, urgent_alert_id, message) select '${U.counselor}', concern_id, id, 'Urgent: check now' from public.urgent_alerts order by id limit 1;
`);
const counselorList = await myNotes("counselor");
expect("notification list has the Express shape", Object.keys(counselorList.notifications[0]).sort(), ["concernId", "createdAt", "id", "message", "read", "type", "urgent", "urgentAlertId"]);
expect("unread count matches the table", counselorList.unreadCount, await unreadOf(U.counselor));
expect("list is newest first", counselorList.notifications.map((x) => x.id), [...counselorList.notifications.map((x) => x.id)].sort((a, b) => b - a));
expect("list holds at most 50", counselorList.notifications.length, Math.min(50, await notifCount(U.counselor)));
expect("list holds only own notifications", n((await db.query(`select id from public.notifications where user_id <> '${U.counselor}' and id = any($1::bigint[])`, [counselorList.notifications.map((x) => x.id)])).rows), 0);
const urgentNote = counselorList.notifications.find((x) => x.message === "Urgent: check now");
expect("urgent notification is flagged", [urgentNote.urgent, typeof urgentNote.urgentAlertId, urgentNote.read], [true, "number", false]);
expect("plain notification is not urgent", counselorList.notifications.find((x) => !x.urgentAlertId)?.urgent, false);
expect("pending user gets an empty list", await myNotes("pending"), { unreadCount: 0, notifications: [] });

const otherNote = one(await db.query(`select id from public.notifications where user_id = '${U.reg}' and not read_flag order by id limit 1`).then((r) => r.rows));
expect("marking someone else's notification changes nothing", [await rpc("counselor", "mark_notification_read", { id: otherNote }), (await db.query(`select read_flag from public.notifications where id = ${otherNote}`)).rows[0].read_flag],
  [{ message: "Notification marked as read." }, false]);
const unreadBefore = await unreadOf(U.counselor);
expect("one notification marked read", [await rpc("counselor", "mark_notification_read", { id: urgentNote.id }), await unreadOf(U.counselor)], [{ message: "Notification marked as read." }, unreadBefore - 1]);
expect("marked notification lists as read", (await myNotes("counselor")).notifications.find((x) => x.id === urgentNote.id).read, true);
const regUnread = await unreadOf(U.reg);
expect("all own notifications marked read", [await rpc("counselor", "mark_all_notifications_read"), (await myNotes("counselor")).unreadCount], [{ message: "All notifications marked as read." }, 0]);
expect("mark all leaves other users alone", await unreadOf(U.reg), regUnread);
expect("student cannot add notifications", await as("reg", `insert into public.notifications (user_id, message) values (auth.uid(), 'x')`), "ERROR: permission denied for table notifications");
expect("student cannot reword a notification", await as("reg", `update public.notifications set message = 'x' where user_id = auth.uid()`), "ERROR: permission denied for table notifications");
expect("direct update cannot reach another user's row", n(await as("reg", `update public.notifications set read_flag = true where id = ${urgentNote.id} returning id`)), 0);
for (const fn of ["get_my_notifications", "mark_notification_read", "mark_all_notifications_read"]) {
  const r = (await db.query(`select bool_or(has_function_privilege('anon', p.oid, 'execute')) as a, bool_and(has_function_privilege('authenticated', p.oid, 'execute')) as b from pg_proc p where p.proname = $1 and p.pronamespace = 'public'::regnamespace`, [fn])).rows[0];
  expect(`only signed-in users may call ${fn}`, r, { a: false, b: true });
}
expect("Realtime publishes notifications, messages and concerns", (await db.query(`select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by tablename`)).rows.map((r) => r.tablename), ["concern_messages", "concerns", "notifications"]);


// ---------------------------------------------------------------------------
// Slice 6: counselor alert emails and parent emails
// ---------------------------------------------------------------------------
const calls = async () => (await db.query("select url, body, headers, timeout_milliseconds as t from net.calls order by id")).rows;
// audits() sorts by its entity-id alias, so take the newest row this way.
const newestAudit = async (type) => (await db.query("select actor_id as actor, entity_type as type, entity_id as id, safe_metadata as meta from public.audit_events where event_type = $1 order by audit_events.id desc limit 1", [type])).rows[0];
const svc = async (fn, args = {}) => {
  const rows = await asService(`select public.${fn}(${Object.entries(args).map(([k, v]) => `p_${k} => ${sqlVal(v)}`).join(", ")}) as r`);
  return Array.isArray(rows) ? rows[0].r : rows;
};
const alertSecret = (await db.query("select decrypted_secret as s from vault.decrypted_secrets where name = 'concern_alert_secret'")).rows[0]?.s;
expect("migration stores a random alert secret in Vault", [typeof alertSecret, String(alertSecret).length >= 64], ["string", true]);

let callCount = (await calls()).length;
let auditsBefore = await auditTotal();
const alertCase = await submitAs("other", { title: "Parent notice case", category: "academic", persons: [{ userId: U.reg, role: "witness" }] });
const lastCall = (await calls()).at(-1);
expect("submission queues one alert call", [(await calls()).length - callCount, lastCall?.url, lastCall?.body, lastCall?.headers?.["x-alert-secret"] === alertSecret, lastCall?.t],
  [1, "https://example.supabase.co/functions/v1/concern-alert", { concernId: alertCase.id }, true, 20000]);
expect("queuing the alert writes no audit row", await auditTotal(), auditsBefore);
callCount = (await calls()).length;
await submitAs("other", { title: "  " });
expect("refused submission queues nothing", (await calls()).length, callCount);
// as() leaves the last caller's JWT claim set; a seed or import has none.
await db.exec("select set_config('request.jwt.claim.sub', '', false)");
await db.query(`insert into public.concerns (user_id, title, description) values ('${U.other}', 'Imported', 'd')`);
expect("rows added outside the app queue nothing", (await calls()).length, callCount);

await db.exec("update vault.decrypted_secrets set name = 'edge_functions_url_off' where name = 'edge_functions_url'");
const unset = await submitAs("other", { title: "No alert setup", category: "academic" });
expect("missing function URL queues nothing", (await calls()).length, callCount);
expect("missing function URL is audited", await newestAudit("counselor_alert_email"),
  { actor: U.other, type: "concern", id: String(unset.id), meta: { sent: false, reason: "not_configured", urgent: false } });
await db.exec("update vault.decrypted_secrets set name = 'edge_functions_url' where name = 'edge_functions_url_off'");

expect("alert context needs the secret", await svc("counselor_alert_context", { concern_id: alertCase.id, secret: "wrong" }), "ERROR: Unauthorized.");
const ctxRoutine = await svc("counselor_alert_context", { concern_id: alertCase.id, secret: alertSecret });
expect("alert context for a routine concern", [ctxRoutine?.concernId, ctxRoutine?.urgent, typeof ctxRoutine?.submittedAt, ctxRoutine?.counselorEmails?.includes("c@gmail.com")], [alertCase.id, false, "string", true]);
expect("alert context lists only active counselors", ctxRoutine?.counselorEmails?.length, Number((await db.query("select count(distinct email) as c from public.profiles where role = 'guidance_counselor' and account_status = 'active' and coalesce(email, '') <> ''")).rows[0].c));
expect("alert context sees the urgent alert", (await svc("counselor_alert_context", { concern_id: cid, secret: alertSecret })).urgent, true);
expect("alert context for an unknown concern", await svc("counselor_alert_context", { concern_id: 999999, secret: alertSecret }), null);
await svc("record_counselor_alert", { concern_id: cid, urgent: true, sent: true, reason: null });
expect("alert attempt audited for the submitter", await newestAudit("counselor_alert_email"),
  { actor: U.other, type: "concern", id: String(cid), meta: { sent: true, reason: null, urgent: true } });

const notice = (who, extra = {}) => rpc(who, "start_parent_notice", {
  concern_id: alertCase.id, reason: "Repeated absences", information_disclosed: "A concern was filed; please visit the office",
  authority_or_consent_note: "Student agreed", ...extra,
});
expect("students cannot start a parent notice", await notice("other"), NOT_ALLOWED);
expect("parent notice needs the documentation", await notice("counselor", { authority_or_consent_note: " " }),
  "ERROR: Document the coordination reason, information to disclose, and authority or consent before sending.");
expect("parent notice for an unknown concern", await notice("counselor", { concern_id: 999999 }), "ERROR: Concern not found.");
auditsBefore = await auditTotal();
const started = await notice("counselor");
const people = Array.isArray(started?.recipients) ? started.recipients : [];
expect("notice lists the submitter then involved students", people.map((r) => [r.studentId, r.studentName, r.parentName, r.parentEmail]),
  [[U.other, "Ben Reyes", "Rosa Cruz", "rosa@gmail.com"], [U.reg, "Rica Dela Cruz", "Maria Dela Cruz", "maria@gmail.com"]]);
expect("notice carries the email fields", [started?.concernTitle, started?.categoryLabel, started?.counselorName], ["Parent notice case", "Academic concern", "Gia Lim"]);
expect("one pending email record per student", (await db.query(`select coordination_type as type, person_contacted as person, contact_method as method, delivery_status as status, authorized_by = '${U.counselor}' and coordinated_by = '${U.counselor}' as by_me, coordinated_at from public.concern_coordination where id = any($1::bigint[]) order by id`, [people.map((r) => r.coordinationId)])).rows,
  [{ type: "parent", person: "Rosa Cruz <rosa@gmail.com>", method: "email", status: "pending", by_me: true, coordinated_at: null },
   { type: "parent", person: "Maria Dela Cruz <maria@gmail.com>", method: "email", status: "pending", by_me: true, coordinated_at: null }]);
expect("parent disclosure audited once", [await auditTotal() - auditsBefore, await newestAudit("parent_disclosure")],
  [1, { actor: U.counselor, type: "coordination", id: null, meta: { recipients: 2 } }]);

const [toBen, toRica] = people;
expect("counselor cannot record a delivery result", await rpc("counselor", "finish_parent_notice", { coordination_id: toBen?.coordinationId, student_id: U.other, sent: true, error: null }),
  "ERROR: permission denied for function finish_parent_notice");
await svc("finish_parent_notice", { coordination_id: toBen?.coordinationId, student_id: U.other, sent: true, error: null });
await svc("finish_parent_notice", { coordination_id: toRica?.coordinationId, student_id: U.reg, sent: false, error: "Email service is not configured." });
expect("delivery results recorded", (await db.query(`select delivery_status as status, delivery_error as error, coordinated_at is not null as at from public.concern_coordination where id = any($1::bigint[]) order by id`, [people.map((r) => r.coordinationId)])).rows,
  [{ status: "sent", error: null, at: true }, { status: "failed", error: "Email service is not configured.", at: true }]);
expect("student told when their parent was emailed", await lastNote(U.other), { message: "Your parent/guardian has been contacted by the Guidance Office about: Parent notice case", type: "info" });
expect("no notice when the email failed", n((await db.query(`select id from public.notifications where user_id = '${U.reg}' and concern_id = ${alertCase.id}`)).rows), 0);
expect("a delivery result is recorded once", await svc("finish_parent_notice", { coordination_id: toBen?.coordinationId, student_id: U.other, sent: false, error: "x" }), "ERROR: Coordination record not found.");
await db.exec(`update public.concern_involved_students set confirmed_role = 'alleged_respondent' where concern_id = ${alertCase.id} and user_id = '${U.reg}'`);
const noticeWithoutReported = await notice("counselor");
expect("person reported's parent is left out of the parent email", (noticeWithoutReported?.recipients ?? []).map((r) => r.studentId), [U.other]);
await db.exec(`update public.concern_involved_students set confirmed_role = null where concern_id = ${alertCase.id} and user_id = '${U.reg}'`);

const execBy = async (fn) => (await db.query(`select bool_or(has_function_privilege('anon', p.oid, 'execute')) as anon, bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as authed, bool_and(has_function_privilege('service_role', p.oid, 'execute')) as service from pg_proc p where p.proname = $1 and p.pronamespace = 'public'::regnamespace`, [fn])).rows[0];
for (const fn of ["counselor_alert_context", "record_counselor_alert", "finish_parent_notice"]) {
  expect(`only the service role may call ${fn}`, await execBy(fn), { anon: false, authed: false, service: true });
}
expect("only signed-in users may call start_parent_notice", [(await execBy("start_parent_notice")).anon, (await execBy("start_parent_notice")).authed], [false, true]);
expect("nobody calls the alert trigger function", await execBy("_queue_counselor_alert"), { anon: false, authed: false, service: false });

// ---------------------------------------------------------------------------
// Slice 7a: school years
// ---------------------------------------------------------------------------
const yearId = async (label) => one(await db.query(`select id from public.school_years where label = '${label}'`).then((r) => r.rows));
expect("students cannot create a school year", await rpc("other", "create_school_year", { label: "2027-2028" }), NOT_ALLOWED);
expect("school year label is required", await rpc("counselor", "create_school_year", { label: "" }), "ERROR: School year label is required.");
expect("school year label format", await rpc("counselor", "create_school_year", { label: "2027" }), "ERROR: School year must be in YYYY-YYYY format (e.g. 2026-2027).");
expect("school year spans one year", await rpc("counselor", "create_school_year", { label: "2027-2029" }), "ERROR: The ending year must be exactly one year after the starting year.");
expect("school year must be new", await rpc("counselor", "create_school_year", { label: " 2026-2027 " }), "ERROR: This school year already exists.");
const createdYear = await rpc("counselor", "create_school_year", { label: " 2027-2028 " });
expect("school year created archived", [createdYear?.message, createdYear?.schoolYear?.label, createdYear?.schoolYear?.status, Object.keys(createdYear?.schoolYear ?? {}).sort()],
  ["School year created.", "2027-2028", "archived", ["createdAt", "id", "label", "status", "updatedAt"]]);
expect("school year creation audited", await newestAudit("school_year_created"), { actor: U.counselor, type: "school_year", id: String(createdYear?.schoolYear?.id), meta: { label: "2027-2028" } });

const sy2627 = await yearId("2026-2027");
const report = await rpc("counselor", "get_school_year_report", { id: sy2627 });
expect("report has the Express shape", Object.keys(report ?? {}).sort(), ["concerns", "dateRange", "generatedAt", "gradeBreakdown", "schoolYear", "sectionBreakdown", "summary", "validations"]);
expect("report counts the year's concerns", [report?.summary?.concerns?.total, report?.concerns?.length],
  Array(2).fill(Number((await db.query(`select count(*) as c from public.concerns where school_year_id = ${sy2627} or (school_year_id is null and created_at >= '2026-06-01T00:00:00+08' and created_at < '2027-06-01T00:00:00+08')`)).rows[0].c)));
expect("report counts validations", report?.summary?.totalValidations, Number((await db.query(`select count(*) as c from public.enrollment_validation_history where school_year_id = ${sy2627} or school_year_label = '2026-2027'`)).rows[0].c));
expect("report date range", report?.dateRange, { end: "2027-06-01 00:00:00", start: "2026-06-01 00:00:00" });
expect("students cannot read the report", await rpc("other", "get_school_year_report", { id: sy2627 }), NOT_ALLOWED);
expect("report for an unknown year", await rpc("counselor", "get_school_year_report", { id: 999999 }), "ERROR: School year not found.");

expect("past years cannot be reactivated", await rpc("counselor", "activate_school_year", { id: await yearId("2025-2026") }),
  "ERROR: Past or archived school years cannot be reactivated. Create and activate the next school year instead.");
expect("active year cannot be activated again", await rpc("counselor", "activate_school_year", { id: sy2627 }), "ERROR: This school year is already active.");
expect("activating an unknown year", await rpc("counselor", "activate_school_year", { id: 999999 }), "ERROR: School year not found.");
expect("students cannot activate a year", await rpc("other", "activate_school_year", { id: createdYear?.schoolYear?.id }), NOT_ALLOWED);

// Grade 10 on the roster graduates; everyone else in scope must revalidate.
await db.exec(`
  update public.profiles set account_status = 'active' where id in ('${U.student}', '${U.other}');
  insert into public.student_records (lrn, first_name, last_name, grade_level, section) values ('109323000100', 'Ana', 'Cruz', 'Grade 10', 'Rizal')
    on conflict (lrn) do update set grade_level = 'Grade 10';
  delete from public.enrollment_validation_history where student_id = '${U.student}';
`);
const inScope = Number((await db.query(`select count(*) as c from public.profiles where role = 'student' and account_status in ('active', 'pending_revalidation')`)).rows[0].c);
const statusBefore = Object.fromEntries((await db.query(`select id, account_status from public.profiles where role = 'student'`)).rows.map((r) => [r.id, r.account_status]));
const activated = await rpc("counselor", "activate_school_year", { id: createdYear?.schoolYear?.id });
expect("school year activated", [activated?.message, activated?.schoolYear?.status, activated?.graduatedCount, activated?.revalidationCount],
  ["School year activated.", "active", 1, inScope - 1]);
expect("only one active year", (await db.query("select label from public.school_years where status = 'active'")).rows.map((r) => r.label), ["2027-2028"]);
expect("Grade 10 student graduated", [(await db.query(`select account_status from public.profiles where id = '${U.student}'`)).rows[0].account_status, await lastNote(U.student)],
  ["graduated", { message: "A new school year (2027-2028) has started. Your account has been marked as graduated.", type: "info" }]);
expect("other student must revalidate", [(await db.query(`select account_status from public.profiles where id = '${U.other}'`)).rows[0].account_status, await lastNote(U.other)],
  ["pending_revalidation", { message: "A new school year (2027-2028) has started. Please complete enrollment revalidation.", type: "info" }]);
expect("students out of scope untouched", (await db.query(`select id, account_status from public.profiles where role = 'student' and account_status not in ('graduated', 'pending_revalidation')`)).rows.every((r) => statusBefore[r.id] === r.account_status), true);
expect("activation audited with counts", await newestAudit("school_year_activated"),
  { actor: U.counselor, type: "school_year", id: String(createdYear?.schoolYear?.id), meta: { label: "2027-2028", graduatedCount: 1, revalidationCount: inScope - 1 } });
expect("the year before cannot come back", await rpc("counselor", "activate_school_year", { id: sy2627 }),
  "ERROR: Past or archived school years cannot be reactivated. Create and activate the next school year instead.");

const archived = await rpc("counselor", "archive_school_year", { id: createdYear?.schoolYear?.id });
expect("school year archived", [archived?.message, archived?.schoolYear?.status], ["School year archived.", "archived"]);
expect("archive audited", (await newestAudit("school_year_archived"))?.id, String(createdYear?.schoolYear?.id));
expect("archived year cannot be archived again", await rpc("counselor", "archive_school_year", { id: createdYear?.schoolYear?.id }), "ERROR: This school year is already archived.");
expect("students cannot archive a year", await rpc("other", "archive_school_year", { id: sy2627 }), NOT_ALLOWED);
expect("students still cannot write school_years directly", await as("other", "update public.school_years set status = 'archived'"), "ERROR: permission denied for table school_years");
for (const fn of ["create_school_year", "activate_school_year", "archive_school_year", "get_school_year_report"]) {
  expect(`only signed-in users may call ${fn}`, [(await execBy(fn)).anon, (await execBy(fn)).authed], [false, true]);
}
for (const fn of ["_school_year_json", "_start_school_year_revalidation"]) {
  expect(`${fn} is internal`, await execBy(fn), { anon: false, authed: false, service: false });
}
// Put the dev fixtures back for later checks: 2027-2028 active, both students active.
await db.exec(`
  update public.school_years set status = 'active' where label = '2027-2028';
  update public.profiles set account_status = 'active' where id in ('${U.student}', '${U.other}');
`);

// ---------------------------------------------------------------------------
// Slice 7b: case governance and procedure checkpoints
// ---------------------------------------------------------------------------
U.cpc = "99999999-9999-9999-9999-999999999999";
await signUp(U.cpc, "cpc@gmail.com", { first_name: "Cy", last_name: "Paz", username: "cy" }, { role: "cpc_member" });
await db.exec("select set_config('request.jwt.claim.sub', '', false)");
const gCase = one(await db.query(`insert into public.concerns (user_id, title, description) values ('${U.other}', 'Governance case', 'd') returning id`).then((r) => r.rows));
await db.exec(`insert into public.concern_coordination (concern_id, coordination_type, person_contacted, contact_method, reason, information_disclosed, authority_or_consent_note, authorized_by, coordinated_by) values (${gCase}, 'adviser', 'Mr. Santos', 'in_person', 'Class seating', 'Seat change only', 'Counselor', '${U.counselor}', '${U.counselor}')`);
const SCOPE_REFUSED = "ERROR: This case section is outside your assigned access scope.";

expect("advisers cannot list specialized staff", await rpc("adviser", "list_specialized_staff"), NOT_ALLOWED);
const staffList = (await rpc("counselor", "list_specialized_staff"))?.staff ?? [];
expect("staff list has advisers and CPC with their scopes", staffList.filter((s) => [U.adviser, U.cpc].includes(s.id)).map((s) => [s.role, s.allowedScopes]),
  [["adviser", ["case:summary", "coordination:read", "coordination:update"]], ["cpc_member", ["case:summary", "procedure:protection", "intervention:read", "referral:read", "follow_up:read"]]]);
expect("staff list has no students or counselors", staffList.some((s) => ["student", "guidance_counselor"].includes(s.role)), false);

const grant = (who, extra = {}) => rpc(who, "grant_case_access", { concern_id: gCase, user_id: U.adviser, scopes: ["case:summary", "coordination:read"], reason: "Adviser seating plan", confidentiality_ceiling: "standard", ...extra });
const GRANT_FIELDS = "ERROR: User, permitted scopes, confidentiality ceiling, and reason are required.";
expect("advisers cannot grant access", await grant("adviser"), NOT_ALLOWED);
expect("grant needs a reason", await grant("counselor", { reason: "  " }), GRANT_FIELDS);
expect("grant needs scopes", await grant("counselor", { scopes: [] }), GRANT_FIELDS);
expect("grant needs a known ceiling", await grant("counselor", { confidentiality_ceiling: "secret" }), GRANT_FIELDS);
expect("grant for an unknown concern", await grant("counselor", { concern_id: 999999 }), "ERROR: Concern not found.");
expect("grant for an unknown user", await grant("counselor", { user_id: "12345678-1234-1234-1234-123456789012" }), "ERROR: Staff user not found.");
expect("students get no access grants", await grant("counselor", { user_id: U.student }), "ERROR: One or more scopes are not permitted for the selected role.");
expect("scopes beyond the role are refused", await grant("counselor", { scopes: ["case:summary", "audit:read"] }), "ERROR: One or more scopes are not permitted for the selected role.");
expect("adviser has no case before the grant", (await rpc("adviser", "get_my_assigned_cases"))?.cases?.some((c) => c.id === gCase), false);
const g1 = await grant("counselor", { scopes: ["case:summary", "coordination:read", "case:summary"] });
expect("access granted", [g1?.userId, g1?.role, g1?.scopes], [U.adviser, "adviser", ["case:summary", "coordination:read"]]);
expect("grant audited", await newestAudit("case_access_granted"), { actor: U.counselor, type: "case_access", id: String(g1?.id), meta: { role: "adviser", userId: U.adviser, scopeCount: 2 } });
expect("adviser sees the granted case", ((await rpc("adviser", "get_my_assigned_cases"))?.cases ?? []).filter((c) => c.id === gCase).map((c) => [c.scopes, c.confidentialityCeiling, c.recordState]),
  [[["case:summary", "coordination:read"], "standard", "active"]]);
const ws = await rpc("adviser", "get_case_workspace", { concern_id: gCase });
expect("workspace shows only granted sections", [Object.keys(ws ?? {}).sort(), Object.keys(ws?.case ?? {}).sort(), ws?.coordination?.map((x) => x.reason)],
  [["case", "coordination"], ["categoryLabel", "id", "lifecycleStage", "recordState", "severity"], ["Class seating"]]);
expect("workspace view audited", await newestAudit("case_view"), { actor: U.adviser, type: "scoped_workspace", id: null, meta: { scopeCount: 2 } });
expect("other staff cannot open the workspace", await rpc("cpc", "get_case_workspace", { concern_id: gCase }), SCOPE_REFUSED);
expect("workspace for an unknown concern", await rpc("adviser", "get_case_workspace", { concern_id: 999999 }), "ERROR: Concern not found.");
expect("adviser cannot read the case audit", await rpc("adviser", "get_case_audit", { concern_id: gCase }), SCOPE_REFUSED);
expect("adviser cannot use the protection checklist", await rpc("adviser", "get_procedure_checkpoints", { concern_id: gCase, procedure_key: "anti_bullying" }), "ERROR: This procedure is outside your assigned scope.");

const g2 = await grant("counselor", { scopes: ["coordination:read"] });
expect("a new grant replaces the old one", ((await rpc("counselor", "get_case_grants", { concern_id: gCase }))?.grants ?? []).map((x) => [x.id, x.userName, x.scopes, x.revokedAt !== null]),
  [[g2?.id, "Al Tan", ["coordination:read"], false], [g1?.id, "Al Tan", ["case:summary", "coordination:read"], true]]);
expect("replaced grant keeps the reason", one(await db.query(`select revocation_reason from public.case_access where id = ${g1?.id}`).then((r) => r.rows)), "Replaced by a new access grant");
expect("advisers cannot list grants", await rpc("adviser", "get_case_grants", { concern_id: gCase }), NOT_ALLOWED);
expect("revoking needs a reason", await rpc("counselor", "revoke_case_access", { concern_id: gCase, grant_id: g2?.id, reason: " " }), "ERROR: A revocation reason is required.");
expect("revoking a replaced grant", await rpc("counselor", "revoke_case_access", { concern_id: gCase, grant_id: g1?.id, reason: "x" }), "ERROR: Active access grant not found.");
expect("access revoked", await rpc("counselor", "revoke_case_access", { concern_id: gCase, grant_id: g2?.id, reason: "Seating settled" }), { message: "Case access revoked." });
expect("revoke audited", await newestAudit("case_access_revoked"), { actor: U.counselor, type: "case_access", id: String(g2?.id), meta: null });
expect("revoked adviser loses the workspace", await rpc("adviser", "get_case_workspace", { concern_id: gCase }), SCOPE_REFUSED);
expect("revoked adviser loses the case", (await rpc("adviser", "get_my_assigned_cases"))?.cases?.some((c) => c.id === gCase), false);

await grant("counselor", { user_id: U.cpc, scopes: ["procedure:protection", "follow_up:read"], confidentiality_ceiling: "restricted", reason: "CPC review" });
const abList = await rpc("cpc", "get_procedure_checkpoints", { concern_id: gCase, procedure_key: "anti_bullying" });
expect("CPC reads the anti-bullying checklist", [abList?.procedureKey, abList?.checkpoints?.map((x) => [x.label, x.completed, x.requiredForClosure])],
  ["anti_bullying", [["Protective measures recorded", false, true], ["Parties and witnesses reviewed", false, true], ["Anti-retaliation monitoring recorded", false, true], ["Outcome and monitoring completed", false, true]]]);
expect("CPC cannot use the mental-health checklist", await rpc("cpc", "get_procedure_checkpoints", { concern_id: gCase, procedure_key: "mental_health_support" }), "ERROR: This procedure is outside your assigned scope.");
const firstCheck = abList?.checkpoints?.[0]?.template_id;
const tick = (who, extra = {}) => rpc(who, "update_procedure_checkpoint", { concern_id: gCase, procedure_key: "anti_bullying", template_id: firstCheck, completed: true, note: "Seats moved", ...extra });
expect("completing needs a note", await tick("cpc", { note: " " }), "ERROR: A completion note is required.");
expect("checkpoint must belong to the procedure", await tick("cpc", { procedure_key: "child_protection" }), "ERROR: Procedure checkpoint not found.");
expect("students cannot tick checkpoints", await tick("other"), "ERROR: This procedure is outside your assigned scope.");
expect("checkpoint completed", await tick("cpc"), { message: "Procedure checkpoint updated." });
expect("completion saved", (await db.query(`select completed, completion_note, completed_by, completed_at is not null as at from public.concern_procedure_checkpoints where concern_id = ${gCase} and template_id = ${firstCheck}`)).rows,
  [{ completed: true, completion_note: "Seats moved", completed_by: U.cpc, at: true }]);
expect("checkpoint change audited", await newestAudit("procedure_checkpoint_changed"), { actor: U.cpc, type: "procedure_checkpoint", id: String(firstCheck), meta: { completed: true, procedureKey: "anti_bullying" } });
expect("checkpoint reopened", [await tick("counselor", { completed: false, note: "Checkpoint reopened for further action." }),
  (await rpc("counselor", "get_procedure_checkpoints", { concern_id: gCase, procedure_key: "anti_bullying" }))?.checkpoints?.[0]?.completed], [{ message: "Procedure checkpoint updated." }, false]);
expect("CPC workspace shows follow-ups but no coordination", Object.keys(await rpc("cpc", "get_case_workspace", { concern_id: gCase }) ?? {}).sort(), ["case", "followUps"]);
await db.exec(`update public.concerns set record_state = 'archived' where id = ${gCase}`);
expect("archiving ends specialized access", await rpc("cpc", "get_case_workspace", { concern_id: gCase }), SCOPE_REFUSED);
await db.exec(`update public.concerns set record_state = 'active' where id = ${gCase}`);

const caseAudit = (await rpc("counselor", "get_case_audit", { concern_id: gCase }))?.events ?? [];
expect("counselor reads the case audit, newest first", [caseAudit[0]?.eventType, caseAudit[0]?.actor, caseAudit.some((e) => e.eventType === "case_access_granted")],
  ["case_view", { name: "Cy Paz", role: "cpc_member" }, true]);
expect("students cannot read the case audit", await rpc("other", "get_case_audit", { concern_id: gCase }), SCOPE_REFUSED);

expect("unsupported client event", await rpc("counselor", "record_case_client_event", { concern_id: gCase, event_type: "case_delete" }), "ERROR: Unsupported client audit event.");
expect("client event for an unknown concern", await rpc("counselor", "record_case_client_event", { concern_id: 999999, event_type: "case_print" }), "ERROR: Concern not found.");
expect("only the counselor records a print", await rpc("cpc", "record_case_client_event", { concern_id: gCase, event_type: "case_print" }), "ERROR: You are not allowed to record this case action.");
expect("print recorded", [await rpc("counselor", "record_case_client_event", { concern_id: gCase, event_type: "case_print" }), await newestAudit("case_print")],
  [{ message: "Audit event recorded." }, { actor: U.counselor, type: "case_report", id: null, meta: null }]);

for (const fn of ["list_specialized_staff", "get_my_assigned_cases", "get_case_grants", "grant_case_access", "revoke_case_access", "get_case_workspace", "get_procedure_checkpoints", "update_procedure_checkpoint", "get_case_audit", "record_case_client_event"]) {
  expect(`only signed-in users may call ${fn}`, [(await execBy(fn)).anon, (await execBy(fn)).authed], [false, true]);
}
for (const fn of ["_allowed_scopes", "_case_scope", "_scope_has", "_require_case_scope", "_procedure_allowed", "_require_permission", "_grant_json"]) {
  expect(`${fn} is internal`, await execBy(fn), { anon: false, authed: false, service: false });
}

// ---------------------------------------------------------------------------
// Slice 7c: governance reports and the student profile
// ---------------------------------------------------------------------------
U.head = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
U.auditor = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
await signUp(U.head, "head@gmail.com", { first_name: "Hal", last_name: "Uy", username: "hal" }, { role: "school_head" });
await signUp(U.auditor, "aud@gmail.com", { first_name: "Ida", last_name: "Ko", username: "ida" }, { role: "records_auditor" });
const countOf = async (sql) => Number((await db.query(sql)).rows[0].c);
const sumCounts = (rows) => (rows ?? []).reduce((a, r) => a + r.count, 0);

expect("advisers cannot read the operational report", await rpc("adviser", "get_operational_report"), NOT_ALLOWED);
expect("records auditors cannot read the operational report", await rpc("auditor", "get_operational_report"), NOT_ALLOWED);
const ops = await rpc("head", "get_operational_report");
expect("operational report has the Express shape", Object.keys(ops ?? {}).sort(), ["closureOutcomes", "lifecycleStages", "procedures", "referralStatus", "severity", "urgentAwaitingAcknowledgment", "workload"]);
expect("operational stages cover the active concerns", [sumCounts(ops?.lifecycleStages), sumCounts(ops?.severity)],
  Array(2).fill(await countOf("select count(*) as c from public.concerns where record_state = 'active'")));
expect("operational urgent count", ops?.urgentAwaitingAcknowledgment, await countOf("select count(*) as c from public.urgent_alerts where acknowledged_at is null"));
expect("operational workload names the assignee", (ops?.workload ?? []).find((w) => w.assigneeId === U.counselor)?.assigneeName, "Gia Lim");
expect("operational report audited", await newestAudit("operational_report_viewed"), { actor: U.head, type: "report", id: null, meta: null });

expect("advisers cannot read trends", await rpc("adviser", "get_trend_report"), NOT_ALLOWED);
const trends = await rpc("auditor", "get_trend_report");
expect("trend report has the Express shape", Object.keys(trends ?? {}).sort(), ["categories", "closureOutcomes", "deidentified", "followUpCompletion", "schoolYears", "timing"]);
expect("trend categories cover every concern", [sumCounts(trends?.categories), sumCounts(trends?.schoolYears)], Array(2).fill(await countOf("select count(*) as c from public.concerns")));
expect("trend timing keys", Object.keys(trends?.timing ?? {}).sort(), ["average_hours_to_assessment", "average_hours_to_closure"]);
expect("trend report names no student or concern", /Governance case|Parent notice case|Cruz|Reyes|109323/.test(JSON.stringify(trends)), false);
expect("trend report audited", await newestAudit("deidentified_trend_report_viewed"), { actor: U.auditor, type: "report", id: null, meta: null });

expect("students cannot open a student profile", await rpc("other", "get_student_profile", { student_id: U.reg }), NOT_ALLOWED);
expect("advisers cannot open a student profile", await rpc("adviser", "get_student_profile", { student_id: U.reg }), NOT_ALLOWED);
expect("profile of a non-student", await rpc("counselor", "get_student_profile", { student_id: U.counselor }), "ERROR: Student not found.");
const prof = await rpc("counselor", "get_student_profile", { student_id: U.reg });
expect("profile has the Express shape", [Object.keys(prof ?? {}).sort(), Object.keys(prof?.student ?? {}).sort()],
  [["involvedConcerns", "reportedConcerns", "stats", "student"],
   ["accountStatus", "email", "firstName", "gradeLevel", "id", "lastName", "lrn", "parentContact", "parentEmail", "parentName", "profilePhotoPath", "section"]]);
expect("profile counts the student's concerns", [prof?.stats?.reportedCount, prof?.stats?.involvedCount],
  [await countOf(`select count(*) as c from public.concerns where user_id = '${U.reg}'`), await countOf(`select count(*) as c from public.concern_involved_students where user_id = '${U.reg}'`)]);
const involvedRow = (prof?.involvedConcerns ?? []).find((c) => c.title === "Parent notice case");
expect("involved concern names its reporter and stage", [involvedRow?.reportedBy, typeof involvedRow?.lifecycleStage, involvedRow?.recordState], ["Ben Reyes", "string", "active"]);
for (const fn of ["get_operational_report", "get_trend_report", "get_student_profile"]) {
  expect(`only signed-in users may call ${fn}`, [(await execBy(fn)).anon, (await execBy(fn)).authed], [false, true]);
}

// ---------------------------------------------------------------------------
// Slice 7d: demo data (supabase/seed.sql)
// ---------------------------------------------------------------------------
const seedSql = readFileSync(fileURLToPath(new URL("../seed.sql", import.meta.url)), "utf8");
await db.exec("select set_config('request.jwt.claim.sub', '', false)");
const callsBeforeSeed = (await calls()).length;
await db.exec(seedSql);
expect("seed adds the roster without a demo student", (await db.query("select lrn, grade_level, section from public.student_records where lrn like '1093239%' order by lrn")).rows.map((r) => [r.lrn, r.grade_level, r.section]),
  [["109323900001", "10", "Rizal"], ["109323900002", "9", "Bonifacio"], ["109323900003", "8", "Jacinto"], ["109323900004", "7", "Mabini"], ["109323900005", "10", "Quezon"]]);
U.demo = "cccccccc-cccc-cccc-cccc-cccccccccccc";
await signUp(U.demo, "demo@gmail.com", regMeta("demo_student", "109323900002"));
await db.exec(`update public.profiles set account_status = 'active' where id = '${U.demo}'`);
await db.exec(seedSql);
await db.exec(seedSql);
const demoConcerns = (await db.query(`select title, status, lifecycle_stage as stage, school_year_id is not null as tagged from public.concerns where user_id = '${U.demo}' order by created_at`)).rows;
expect("seed adds the demo concerns once", demoConcerns.map((c) => [c.title, c.status, c.stage, c.tagged]),
  [["Classmates leave me out of group work", "in_review", "triage", true], ["Struggling with Math assignments", "pending", "submitted", true]]);
expect("seeded concerns have intake details and history", [await countOf(`select count(*) as c from public.concern_intake_details i join public.concerns c on c.id = i.concern_id where c.user_id = '${U.demo}'`),
  await countOf(`select count(*) as c from public.concern_status_history h join public.concerns c on c.id = h.concern_id where c.user_id = '${U.demo}'`)], [2, 3]);
expect("seeding queues no alert emails", (await calls()).length, callsBeforeSeed);
const demoList = await rpc("demo", "list_my_concerns");
expect("demo student sees the seeded concerns", Array.isArray(demoList) ? demoList.map((c) => c.title).sort() : demoList, ["Classmates leave me out of group work", "Struggling with Math assignments"]);
expect("a seeded concern opens", (await rpc("demo", "get_my_concern_detail", { concern_id: demoList?.[0]?.id }))?.concern?.title ?? "no title", demoList?.[0]?.title);

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
