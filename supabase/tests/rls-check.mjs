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
await signUp(U.student, "s@gmail.com", { first_name: "Ana", last_name: "Cruz", username: "ana", lrn: "100" });
await signUp(U.other, "o@gmail.com", { first_name: "Ben", last_name: "Reyes", username: "ben", lrn: "200" });
await signUp(U.counselor, "c@gmail.com", { first_name: "Gia", last_name: "Lim", username: "gia" }, { role: "guidance_counselor" });
await signUp(U.adviser, "a@gmail.com", { first_name: "Al", last_name: "Tan", username: "al" }, { role: "adviser" });
await signUp(U.pending, "p@gmail.com", { first_name: "Pia", last_name: "Go", username: "pia", lrn: "300", role: "guidance_counselor" });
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

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
