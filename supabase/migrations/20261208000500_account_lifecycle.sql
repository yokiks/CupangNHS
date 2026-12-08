-- Slice 2: sign-up, login and the student account lifecycle.
--
-- Ports these Express handlers to Postgres functions, keeping their checks,
-- order of checks and user-facing messages:
--   server/controllers/authController.js
--     registerUser            -> handle_new_user (validation), registration_conflict,
--                                record_school_id_proof, upsert_my_student_record
--     loginUser (lookup)      -> lookup_login_identity, note_login_attempt (sign-in Edge Function)
--     approveRegistration     -> approve_registration
--     rejectRegistration      -> reject_registration
--     updateStudentStatus     -> set_student_account_status
--   server/controllers/revalidationController.js
--     getRevalidationSummary      -> get_revalidation_summary
--     submitRevalidationRequest   -> submit_revalidation
--     allowRevalidationSubmission -> allow_revalidation_submission
--     markStudentAsGraduated      -> mark_student_graduated
--     approveRevalidationRequest  -> approve_revalidation
--     rejectRevalidationRequest   -> reject_revalidation
--
-- None of these Express handlers write audit_events, so these functions don't
-- either.
--
-- Errors are raised with the Express message, so the app can show
-- error.message as is. SQLSTATE 42501 means "not allowed", P0002 "not found",
-- P0001 a validation error, 23505 a conflict.

-- ---------------------------------------------------------------------------
-- Sign-up validation
-- ---------------------------------------------------------------------------
-- The browser validates the form first (src/pages/Register.jsx). This repeats
-- the server-side rules of registerUser for anyone calling Auth directly.
-- Supabase Auth hides trigger errors behind "Database error saving new user",
-- so the messages below are mainly for the logs.
--
-- Rules apply to student sign-ups that carry an LRN. A sign-up without an LRN
-- (for example a user added in the dashboard) still becomes a pending
-- student, but approve_registration refuses it, so it can never be used.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  staff_role public.app_role := nullif(new.raw_app_meta_data ->> 'role', '')::public.app_role;
  gmail constant text := '^[a-z0-9]([a-z0-9.]{0,62}[a-z0-9])?(\+[a-z0-9._-]+)?@gmail\.com$';
  -- Postgres has no \p{L}; reject digits and symbols instead of listing letters.
  name_rx constant text := '^[^0-9_@#$%^&*()+=<>?/\\|{}~"!;:,\[\]]+$';
  v_first text := btrim(coalesce(meta ->> 'first_name', ''));
  v_last text := btrim(coalesce(meta ->> 'last_name', ''));
  v_username text := btrim(coalesce(meta ->> 'username', ''));
  v_lrn text := btrim(coalesce(meta ->> 'lrn', ''));
  v_parent_name text := btrim(coalesce(meta ->> 'parent_name', ''));
  v_parent_email text := lower(btrim(coalesce(meta ->> 'parent_email', '')));
  v_parent_contact text := btrim(coalesce(meta ->> 'parent_contact', ''));
  v_email text := lower(coalesce(new.email, ''));
begin
  if staff_role is null and v_lrn <> '' then
    if v_first = '' or v_last = '' or v_username = '' or v_email = '' then
      raise exception 'Missing required fields.';
    end if;
    if v_parent_name = '' or v_parent_email = '' or v_parent_contact = '' then
      raise exception 'Parent/guardian name, email, and contact number are required.';
    end if;
    if length(v_first) > 100 or length(v_last) > 100
       or v_first !~ name_rx or v_last !~ name_rx then
      raise exception 'Names may contain letters, spaces, hyphens, periods, and apostrophes only.';
    end if;
    if length(v_parent_name) > 100 or v_parent_name !~ name_rx then
      raise exception 'Parent/guardian name contains invalid characters.';
    end if;
    if v_email !~ gmail or v_email like '%..%' or length(split_part(v_email, '@', 1)) > 64 then
      raise exception 'Student email must be a valid @gmail.com address.';
    end if;
    if v_parent_email !~ gmail or v_parent_email like '%..%' or length(split_part(v_parent_email, '@', 1)) > 64 then
      raise exception 'Parent/guardian email must be a valid @gmail.com address.';
    end if;
    if v_parent_contact !~ '^09[0-9]{9}$' then
      raise exception 'Parent contact must be 11 digits and start with 09.';
    end if;
    if v_lrn !~ '^109323[0-9]{6}$' then
      raise exception 'LRN must be 12 digits and start with 109323.';
    end if;
  end if;

  insert into public.profiles (
    id, first_name, last_name, username, lrn, email, role, account_status,
    parent_name, parent_email, parent_contact
  ) values (
    new.id,
    v_first,
    v_last,
    coalesce(nullif(v_username, ''), new.id::text),
    nullif(v_lrn, ''),
    v_email,
    coalesce(staff_role, 'student'),
    (case when staff_role is null then 'pending_approval' else 'active' end)::public.account_status,
    nullif(v_parent_name, ''),
    nullif(v_parent_email, ''),
    nullif(v_parent_contact, '')
  );
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Before signing up, the registration form asks whether the username, LRN or
-- email is taken, so it can show the same messages registerUser did. Express
-- answered this question to anyone too ("Username, LRN, or email already
-- exists."), so this reveals nothing new.
--
-- One exception: if the only match is the caller's own unfinished sign-up
-- (same username, LRN and email, still pending, no school ID yet), it returns
-- null so the form can sign in with the password and finish the upload.
create function public.registration_conflict(p_username text, p_lrn text, p_email text)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_username text := btrim(coalesce(p_username, ''));
  v_lrn text := btrim(coalesce(p_lrn, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  existing record;
begin
  select p.username, p.lrn, p.email, p.account_status, p.school_id_proof_stored_name
    into existing
    from public.profiles p
   where lower(p.username) = lower(v_username)
      or (v_lrn <> '' and p.lrn = v_lrn)
      or (v_email <> '' and lower(p.email) = v_email)
   order by coalesce(lower(p.username) = lower(v_username) and p.lrn = v_lrn and lower(p.email) = v_email, false) desc
   limit 1;

  if not found then
    return null;
  end if;

  if lower(existing.username) = lower(v_username) and existing.lrn = v_lrn
     and lower(existing.email) = v_email
     and existing.account_status = 'pending_approval'
     and existing.school_id_proof_stored_name is null
     and (select count(*) from public.profiles p
           where lower(p.username) = lower(v_username) or p.lrn = v_lrn
              or lower(p.email) = v_email) = 1 then
    return null;
  end if;

  if existing.account_status = 'pending_revalidation' then
    return 'This student account is already marked for enrollment revalidation. Please log in and submit the revalidation form instead of creating a new registration.';
  end if;
  if existing.account_status = 'rejected' then
    return 'This student registration was rejected. Please contact the guidance office before submitting another registration.';
  end if;
  return 'Username, LRN, or email already exists.';
end;
$$;
revoke execute on function public.registration_conflict(text, text, text) from public;
grant execute on function public.registration_conflict(text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Login lookups for the sign-in Edge Function (service role only)
-- ---------------------------------------------------------------------------
-- Usernames match without regard to case, like the MySQL collation did.
create function public.lookup_login_identity(p_identifier text)
returns table (user_id uuid, email text, role public.app_role, account_status public.account_status)
language sql stable security definer set search_path = '' as $$
  select p.id, p.email, p.role, p.account_status
    from public.profiles p
   where lower(p.username) = lower(btrim(p_identifier)) or p.lrn = btrim(p_identifier)
   order by (lower(p.username) = lower(btrim(p_identifier))) desc
   limit 1;
$$;

-- Same limit as the Express login rate limiter: 10 attempts per identifier
-- per 15 minutes. Returns the number of attempts in the window, this one included.
create table public.login_attempts (
  id bigint generated always as identity primary key,
  identifier text not null,
  attempted_at timestamptz not null default now()
);
create index login_attempts_identifier_time on public.login_attempts (identifier, attempted_at);
alter table public.login_attempts enable row level security;
revoke all on public.login_attempts from anon, authenticated;

create function public.note_login_attempt(p_identifier text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := lower(btrim(coalesce(p_identifier, '')));
  v_count integer;
begin
  delete from public.login_attempts where attempted_at < now() - interval '1 day';
  insert into public.login_attempts (identifier) values (v_key);
  select count(*) into v_count from public.login_attempts
   where identifier = v_key and attempted_at > now() - interval '15 minutes';
  return v_count;
end;
$$;

revoke execute on function public.lookup_login_identity(text), public.note_login_attempt(text)
  from public, anon, authenticated;
grant execute on function public.lookup_login_identity(text), public.note_login_attempt(text)
  to service_role;

-- ---------------------------------------------------------------------------
-- Internal helpers (not callable from the app)
-- ---------------------------------------------------------------------------
create function public._notify(p_user_id uuid, p_message text) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, message, type) values (p_user_id, p_message, 'info');
$$;

create function public._require_reviewer() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_review_accounts() then
    raise exception 'You do not have permission to review student accounts.' using errcode = '42501';
  end if;
end;
$$;

-- First number in a grade label: '8', 'Grade 8' and 'Grade 8 - Rizal' all give 8.
create function public._grade_number(p_grade text) returns integer
language sql immutable set search_path = '' as $$
  select (substring(coalesce(p_grade, '') from '[0-9]{1,2}'))::integer;
$$;

-- Grade 7-9 move up one; anything else can't be worked out automatically.
create function public._expected_next_grade(p_grade text) returns text
language sql immutable set search_path = '' as $$
  select case when public._grade_number(p_grade) between 7 and 9
              then (public._grade_number(p_grade) + 1)::text end;
$$;

create function public._format_grade_section(p_grade text, p_section text) returns text
language sql immutable set search_path = '' as $$
  select case
    when coalesce(substring(p_grade from '[0-9]{1,2}'), p_grade) is not null and nullif(p_section, '') is not null
      then 'Grade ' || coalesce(substring(p_grade from '[0-9]{1,2}'), p_grade) || ' - ' || p_section
    when coalesce(substring(p_grade from '[0-9]{1,2}'), p_grade) is not null
      then 'Grade ' || coalesce(substring(p_grade from '[0-9]{1,2}'), p_grade)
    else coalesce(nullif(p_section, ''), 'N/A')
  end;
$$;

create function public._school_year_start(p_label text) returns integer
language sql immutable set search_path = '' as $$
  select case when p_label ~ '^[0-9]{4}-[0-9]{4}$' then left(p_label, 4)::integer end;
$$;

-- The school year before the active one, for history rows that lost their
-- school year link. Mirrors getPreviousSchoolYearFallback.
create function public._previous_school_year(p_active_label text, out sy_id bigint, out sy_label text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_active_label ~ '^[0-9]{4}-[0-9]{4}$' then
    sy_label := (left(p_active_label, 4)::integer - 1)::text || '-' || (right(p_active_label, 4)::integer - 1)::text;
    select s.id into sy_id from public.school_years s where s.label = sy_label limit 1;
    return;
  end if;
  select s.id, s.label into sy_id, sy_label
    from public.school_years s where s.status <> 'active'
   order by s.label desc, s.created_at desc, s.id desc limit 1;
end;
$$;

-- Latest approved enrollment of a student. Mirrors getLatestEnrollment in
-- revalidationController.js: the newest history row, else the roster row.
create function public._latest_enrollment(
  p_student_id uuid, p_active_label text,
  out has_record boolean, out grade_level text, out section text,
  out school_year_id bigint, out school_year_label text)
language plpgsql stable security definer set search_path = '' as $$
declare
  fallback record;
begin
  has_record := false;
  select h.grade_level, h.section, h.school_year_id, h.school_year_label
    into grade_level, section, school_year_id, school_year_label
    from public.enrollment_validation_history h
   where h.student_id = p_student_id
   order by h.validated_at desc, h.id desc limit 1;

  if not FOUND then
    select r.grade_level, r.section, s.id, s.label
      into grade_level, section, school_year_id, school_year_label
      from public.profiles p
      left join public.student_records r on r.lrn = p.lrn
      left join public.school_years s on s.id = p.last_validated_school_year_id
     where p.id = p_student_id and p.role = 'student';
    if not FOUND then
      return;
    end if;
  end if;

  has_record := true;
  if school_year_id is null or school_year_label is null then
    select * into fallback from public._previous_school_year(p_active_label);
    school_year_id := coalesce(school_year_id, fallback.sy_id);
    school_year_label := coalesce(school_year_label, fallback.sy_label);
  end if;
end;
$$;

-- Insert or update the LRN roster row (upsertStudentRecord).
create function public._upsert_student_record(
  p_lrn text, p_first text, p_last text, p_grade text, p_section text) returns void
language sql security definer set search_path = '' as $$
  insert into public.student_records (lrn, first_name, last_name, grade_level, section)
  values (p_lrn, p_first, p_last, p_grade, p_section)
  on conflict (lrn) do update
    set first_name = excluded.first_name, last_name = excluded.last_name,
        grade_level = excluded.grade_level, section = excluded.section;
$$;

-- A school ID proof must already be uploaded into the caller's own folder.
create function public._check_proof_upload(p_path text, p_mime text, p_size integer) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_path is null or (storage.foldername(p_path))[1] is distinct from auth.uid()::text then
    raise exception 'The school ID must be uploaded to your own folder.' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'school-id-proofs' and o.name = p_path) then
    raise exception 'Uploaded school ID was not found. Please upload it again.';
  end if;
  if p_mime is null or p_mime not in ('image/jpeg', 'image/png', 'application/pdf') then
    raise exception 'School ID must be a JPG, JPEG, PNG, or PDF file.';
  end if;
  if p_size is null or p_size <= 0 or p_size > 10485760 then
    raise exception 'Uploaded file must not exceed 10 MB.';
  end if;
end;
$$;

revoke execute on function
  public._notify(uuid, text), public._require_reviewer(),
  public._grade_number(text), public._expected_next_grade(text),
  public._format_grade_section(text, text), public._school_year_start(text),
  public._previous_school_year(text), public._latest_enrollment(uuid, text),
  public._upsert_student_record(text, text, text, text, text),
  public._check_proof_upload(text, text, integer)
from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Registration (called by the new student right after sign-up)
-- ---------------------------------------------------------------------------
-- Records the uploaded school ID on the caller's own profile. Only while the
-- registration is still pending; after that, changes go through revalidation.
create function public.record_school_id_proof(
  p_path text, p_original_name text, p_mime text, p_size integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid() for update;
  if not found then
    raise exception 'Student account not found.' using errcode = 'P0002';
  end if;
  if me.role <> 'student' or me.account_status <> 'pending_approval' then
    raise exception 'A school ID can only be added while your registration is pending approval.' using errcode = '42501';
  end if;
  perform public._check_proof_upload(p_path, p_mime, p_size);

  update public.profiles
     set school_id_proof_original_name = left(coalesce(nullif(btrim(p_original_name), ''), 'school-id'), 255),
         school_id_proof_stored_name = p_path,
         school_id_proof_mime = p_mime,
         school_id_proof_size = p_size
   where id = me.id;
end;
$$;

-- Saves the grade and section the student registered with into the LRN
-- roster, as registerUser did. Grade is 7-10; the section uses the same
-- letters-only rule as the form.
create function public.upsert_my_student_record(p_grade_level text, p_section text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  v_grade text := btrim(coalesce(p_grade_level, ''));
  v_section text := regexp_replace(btrim(coalesce(p_section, '')), '\s+', ' ', 'g');
begin
  select * into me from public.profiles where id = auth.uid();
  if not found then
    raise exception 'Student account not found.' using errcode = 'P0002';
  end if;
  if me.role <> 'student' or me.account_status <> 'pending_approval' then
    raise exception 'Grade and section can only be set while your registration is pending approval.' using errcode = '42501';
  end if;
  if me.lrn is null then
    raise exception 'LRN is required for students.';
  end if;
  if v_grade !~ '^(7|8|9|10)$' or length(v_section) > 50
     or v_section !~ '^[^0-9_@#$%^&*()+=<>?/\\|{}~"!;:,\[\]]+$' then
    raise exception 'Grade and section are required. Use a format like Grade 10 - Rizal.';
  end if;

  perform public._upsert_student_record(me.lrn, me.first_name, me.last_name, v_grade, v_section);
end;
$$;

-- ---------------------------------------------------------------------------
-- Registration review (guidance counselor, or staff.manage)
-- ---------------------------------------------------------------------------
create function public.approve_registration(p_student_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  student public.profiles;
  roster public.student_records;
  sy public.school_years;
begin
  perform public._require_reviewer();

  select * into student from public.profiles
   where id = p_student_id and role = 'student' for update;
  if not found then
    raise exception 'Student registration not found.' using errcode = 'P0002';
  end if;
  if student.account_status <> 'pending_approval' then
    raise exception 'Only pending registrations can be approved.';
  end if;
  if student.lrn is null then
    raise exception 'Student LRN is required to approve registration.';
  end if;
  if student.school_id_proof_original_name is null or student.school_id_proof_stored_name is null
     or student.school_id_proof_mime is null or coalesce(student.school_id_proof_size, 0) = 0 then
    raise exception 'Stored school ID proof is required before approval.';
  end if;

  select * into roster from public.student_records where lrn = student.lrn;
  if not found or roster.grade_level is null or roster.section is null then
    raise exception 'Student record with grade level and section is required before approval.';
  end if;

  select * into sy from public.school_years where status = 'active' limit 1;
  if not found then
    raise exception 'An active school year is required before approving registrations.';
  end if;

  update public.profiles
     set account_status = 'active', last_validated_school_year_id = sy.id,
         rejection_reason = null, approved_at = now(), rejected_at = null
   where id = student.id;

  insert into public.enrollment_validation_history (
    student_id, school_year_id, school_year_label, grade_level, section,
    school_id_proof_original_name, school_id_proof_stored_name,
    school_id_proof_mime, school_id_proof_size, validated_at, approved_by_id
  ) values (
    student.id, sy.id, sy.label, roster.grade_level, roster.section,
    student.school_id_proof_original_name, student.school_id_proof_stored_name,
    student.school_id_proof_mime, student.school_id_proof_size, now(), auth.uid()
  );

  perform public._notify(student.id,
    format('Your student account has been approved for %s. You may now log in.', sy.label));

  return jsonb_build_object(
    'message', 'Registration approved.',
    'schoolYear', jsonb_build_object('id', sy.id, 'label', sy.label));
end;
$$;

-- Unlike Express, a reason is required: the student sees it and needs to
-- know what to fix.
create function public.reject_registration(p_student_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  student public.profiles;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public._require_reviewer();

  select * into student from public.profiles
   where id = p_student_id and role = 'student' for update;
  if not found then
    raise exception 'Student registration not found.' using errcode = 'P0002';
  end if;
  if student.account_status <> 'pending_approval' then
    raise exception 'Only pending registrations can be rejected.';
  end if;
  if v_reason is null then
    raise exception 'Reason for rejection is required.';
  end if;

  update public.profiles
     set account_status = 'rejected', rejection_reason = v_reason,
         rejected_at = now(), approved_at = null
   where id = student.id;

  perform public._notify(student.id,
    format('Your student registration was rejected. Reason: %s', v_reason));

  return jsonb_build_object('message', 'Registration rejected.');
end;
$$;

-- Status changes from the student account manager (updateStudentStatus).
create function public.set_student_account_status(
  p_student_id uuid, p_status public.account_status, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  student public.profiles;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_restoring boolean;
begin
  perform public._require_reviewer();

  if p_status is null or p_status not in
     ('active', 'inactive', 'graduated', 'transferred', 'pending_revalidation', 'rejected', 'deleted') then
    raise exception 'Invalid account status.';
  end if;
  if p_status = 'deleted' and v_reason is null then
    raise exception 'Archive reason is required.';
  end if;

  select * into student from public.profiles
   where id = p_student_id and role = 'student' for update;
  if not found then
    raise exception 'Student account not found.' using errcode = 'P0002';
  end if;
  if student.account_status = 'deleted' and p_status <> 'inactive' then
    raise exception 'Archived accounts can only be restored to inactive.';
  end if;
  v_restoring := student.account_status = 'deleted' and p_status = 'inactive';

  update public.profiles
     set account_status = p_status,
         rejection_reason = case
           when p_status = 'active' then null
           when v_restoring then null
           when p_status = 'deleted' then v_reason
           else rejection_reason end
   where id = student.id;

  perform public._notify(student.id, case
    when p_status = 'deleted' then format('Your account has been archived by the guidance office. Reason: %s', v_reason)
    when v_restoring then 'Your archived student account has been restored to inactive. Please contact the guidance office for the next steps.'
    else format('Your account status was updated to %s.', replace(p_status::text, '_', ' ')) end);

  return jsonb_build_object('message', case
    when p_status = 'deleted' then 'Account archived.'
    when v_restoring then 'Archived account restored to inactive.'
    else 'Account status updated.' end);
end;
$$;

-- ---------------------------------------------------------------------------
-- Revalidation: student side
-- ---------------------------------------------------------------------------
-- Everything the revalidation page shows before submitting. Same fields and
-- notes as getRevalidationSummary.
create function public.get_revalidation_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.profiles;
  sy public.school_years;
  prev record;
  v_expected text;
  v_manual boolean;
  v_missed integer;
  v_catch_up boolean;
  v_prev_grade integer;
  v_max integer;
begin
  select * into me from public.profiles where id = auth.uid() and role = 'student';
  if not found then
    raise exception 'Student account not found.' using errcode = 'P0002';
  end if;
  if me.account_status <> 'pending_revalidation' then
    raise exception 'Your account is not in a revalidation state.';
  end if;

  select * into sy from public.school_years where status = 'active' limit 1;
  select * into prev from public._latest_enrollment(me.id, sy.label);
  v_expected := public._expected_next_grade(prev.grade_level);
  v_manual := me.revalidation_submission_unlocked and v_expected is null;
  v_missed := case
    when public._school_year_start(prev.school_year_label) is null
      or public._school_year_start(sy.label) is null then 1
    else greatest(1, public._school_year_start(sy.label) - public._school_year_start(prev.school_year_label)) end;
  v_catch_up := v_manual or (v_expected is not null and v_missed >= 2);
  v_prev_grade := public._grade_number(prev.grade_level);
  v_max := case when v_prev_grade is not null then least(10, v_prev_grade + v_missed) end;

  return jsonb_build_object(
    'activeSchoolYear', case when sy.id is not null
      then jsonb_build_object('id', sy.id, 'label', sy.label) end,
    'previousEnrollment', case when prev.has_record and (prev.grade_level is not null or prev.section is not null)
      then jsonb_build_object(
        'schoolYear', case when prev.school_year_id is not null or prev.school_year_label is not null
          then jsonb_build_object('id', prev.school_year_id, 'label', prev.school_year_label) end,
        'gradeLevel', prev.grade_level,
        'section', prev.section,
        'label', public._format_grade_section(prev.grade_level, prev.section)) end,
    'expectedNextGrade', v_expected,
    'missedCycleCount', v_missed,
    'catchUpAllowed', v_catch_up,
    'manualGuidanceReview', v_manual,
    'minSelectableGrade', case when v_manual then '7' else v_expected end,
    'maxSelectableGrade', case when v_manual then '10'
                               when v_catch_up then v_max::text
                               else v_expected end,
    'canSubmit', v_expected is not null or v_manual,
    'note', case
      when v_manual then 'Guidance has enabled manual revalidation for your account. Select your current grade level and section based on your enrollment proof. Guidance will verify the submitted details.'
      when v_catch_up then format('You missed %s revalidation cycles. Select your current grade level based on your enrollment proof. Guidance will manually verify it.', v_missed)
      when v_expected is not null then format('Based on your last approved enrollment, your updated grade level should be Grade %s.', v_expected)
      else 'Your next grade level cannot be determined automatically. Please contact the guidance office before submitting.' end);
end;
$$;

-- The student uploads the new proof to school-id-proofs/<uid>/ first, then
-- calls this. Same checks as submitRevalidationRequest.
create function public.submit_revalidation(
  p_grade_level text, p_section text,
  p_path text, p_original_name text, p_mime text, p_size integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  sy public.school_years;
  prev record;
  v_grade text := btrim(coalesce(p_grade_level, ''));
  v_section text := btrim(coalesce(p_section, ''));
  v_expected text;
  v_manual boolean;
  v_missed integer;
  v_catch_up boolean;
  v_submitted integer;
  v_min integer;
  v_max integer;
  v_prev_grade integer;
  v_request_id bigint;
begin
  if v_grade = '' or v_section = '' then
    raise exception 'Grade level and section are required.';
  end if;
  if p_path is null then
    raise exception 'Please upload your updated school ID or enrollment proof.';
  end if;

  select * into me from public.profiles where id = auth.uid() and role = 'student' for update;
  if not found then
    raise exception 'Student account not found.' using errcode = 'P0002';
  end if;
  if me.account_status <> 'pending_revalidation' then
    raise exception 'Your account is not in a revalidation state.';
  end if;

  select * into sy from public.school_years where status = 'active' limit 1;
  if not found then
    raise exception 'No active school year is available for revalidation.';
  end if;

  select * into prev from public._latest_enrollment(me.id, sy.label);
  v_expected := public._expected_next_grade(prev.grade_level);
  v_manual := me.revalidation_submission_unlocked and v_expected is null;
  v_missed := case
    when public._school_year_start(prev.school_year_label) is null
      or public._school_year_start(sy.label) is null then 1
    else greatest(1, public._school_year_start(sy.label) - public._school_year_start(prev.school_year_label)) end;
  v_catch_up := v_manual or (v_expected is not null and v_missed >= 2);
  v_submitted := public._grade_number(v_grade);
  v_min := case when v_manual then 7 else public._grade_number(v_expected) end;
  v_prev_grade := public._grade_number(prev.grade_level);
  v_max := case when v_manual then 10
                when v_catch_up and v_prev_grade is not null then least(10, v_prev_grade + v_missed)
                else v_min end;

  if v_expected is null and not v_manual then
    raise exception 'Your next grade level cannot be determined automatically. Please contact the guidance office before submitting.';
  end if;
  if not v_manual and not v_catch_up and v_submitted::text is distinct from v_expected then
    raise exception 'Based on your last approved enrollment (%), your updated grade level should be Grade %. Please correct your grade level or contact the guidance office.',
      public._format_grade_section(prev.grade_level, prev.section), v_expected;
  end if;
  if v_catch_up and (v_submitted is null or v_submitted < v_min or v_submitted > v_max) then
    raise exception 'For catch-up revalidation, choose a grade from Grade % to Grade % based on your enrollment proof.', v_min, v_max;
  end if;
  if exists (select 1 from public.revalidation_requests r
              where r.user_id = me.id and r.status = 'pending_review') then
    raise exception 'You already have a pending revalidation request.' using errcode = '23505';
  end if;

  perform public._check_proof_upload(p_path, p_mime, p_size);

  update public.profiles set rejection_reason = null, rejected_at = null where id = me.id;

  insert into public.revalidation_requests (
    user_id, school_year_id, grade_level, section,
    school_id_proof_original_name, school_id_proof_stored_name,
    school_id_proof_mime, school_id_proof_size, status, submitted_at
  ) values (
    me.id, sy.id, v_grade, v_section,
    left(coalesce(nullif(btrim(p_original_name), ''), 'school-id'), 255), p_path,
    p_mime, p_size, 'pending_review', now()
  ) returning id into v_request_id;

  return jsonb_build_object(
    'message', 'Your revalidation request was submitted for guidance counselor review.',
    'request', jsonb_build_object(
      'id', v_request_id,
      'schoolYear', jsonb_build_object('id', sy.id, 'label', sy.label),
      'gradeLevel', v_grade,
      'section', v_section,
      'reviewType', case when v_manual then 'guidance_manual'
                         when v_catch_up and v_submitted > v_min then 'catch_up'
                         else 'standard' end));
end;
$$;

-- ---------------------------------------------------------------------------
-- Revalidation: reviewer side
-- ---------------------------------------------------------------------------
-- Lets a student whose next grade can't be worked out submit anyway
-- (allowRevalidationSubmission).
create function public.allow_revalidation_submission(p_student_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  student public.profiles;
  roster public.student_records;
begin
  perform public._require_reviewer();

  select * into student from public.profiles
   where id = p_student_id and role = 'student' for update;
  if not found then
    raise exception 'Student account not found.' using errcode = 'P0002';
  end if;
  if student.account_status <> 'pending_revalidation' then
    raise exception 'Only students awaiting revalidation can be enabled for submission.';
  end if;
  if student.lrn is null then
    raise exception 'Student LRN is required before enabling revalidation submission.';
  end if;
  if not exists (select 1 from public.school_years where status = 'active') then
    raise exception 'An active school year is required before enabling revalidation submission.';
  end if;
  select * into roster from public.student_records where lrn = student.lrn;
  if public._grade_number(roster.grade_level) >= 10 then
    raise exception 'This student is already Grade 10 based on the latest record. Mark as graduated instead of enabling revalidation.';
  end if;

  update public.profiles
     set revalidation_submission_unlocked = true, rejection_reason = null, rejected_at = null
   where id = student.id;

  perform public._notify(student.id,
    'Guidance has enabled your enrollment revalidation form. Please update your grade level, section, and enrollment proof, then submit for review.');

  return jsonb_build_object('message', 'Student can now proceed with enrollment revalidation submission.');
end;
$$;

create function public.mark_student_graduated(p_student_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  student public.profiles;
  roster public.student_records;
begin
  perform public._require_reviewer();

  select * into student from public.profiles
   where id = p_student_id and role = 'student' for update;
  if not found then
    raise exception 'Student account not found.' using errcode = 'P0002';
  end if;
  if student.account_status = 'deleted' then
    raise exception 'Archived accounts cannot be marked as graduated.';
  end if;
  if student.account_status = 'graduated' then
    raise exception 'This student is already marked as graduated.';
  end if;
  select * into roster from public.student_records where lrn = student.lrn;
  if public._grade_number(roster.grade_level) < 10 then
    raise exception 'Only Grade 10 students can be marked as graduated from this revalidation action.';
  end if;

  update public.profiles
     set account_status = 'graduated', revalidation_submission_unlocked = false,
         rejection_reason = null, rejected_at = null
   where id = student.id;

  update public.revalidation_requests
     set status = 'rejected', rejection_reason = 'Student marked as graduated by guidance.'
   where user_id = student.id and status = 'pending_review';

  perform public._notify(student.id,
    'Your student account has been marked as graduated by the guidance office.');

  return jsonb_build_object('message', 'Student marked as graduated.', 'studentStatus', 'graduated');
end;
$$;

create function public.approve_revalidation(p_request_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  req public.revalidation_requests;
  student public.profiles;
  v_sy_id bigint;
  v_sy_label text;
begin
  perform public._require_reviewer();

  select * into req from public.revalidation_requests
   where id = p_request_id and status = 'pending_review' for update;
  if not found then
    raise exception 'Pending revalidation request not found.' using errcode = 'P0002';
  end if;
  select * into student from public.profiles where id = req.user_id for update;
  if student.account_status <> 'pending_revalidation' then
    raise exception 'Student is not awaiting revalidation approval.';
  end if;

  v_sy_id := coalesce(req.school_year_id,
                      (select id from public.school_years where status = 'active' limit 1));
  if v_sy_id is null then
    raise exception 'Revalidation request is not linked to a school year.';
  end if;
  select label into v_sy_label from public.school_years where id = v_sy_id;
  if not found then
    raise exception 'Linked school year no longer exists.';
  end if;
  if student.lrn is null then
    raise exception 'Student LRN is required to update enrollment records.';
  end if;

  -- Express kept the roster names when the row existed; on conflict only the
  -- grade and section change here too.
  insert into public.student_records (lrn, first_name, last_name, grade_level, section)
  values (student.lrn, student.first_name, student.last_name, req.grade_level, req.section)
  on conflict (lrn) do update set grade_level = excluded.grade_level, section = excluded.section;

  update public.profiles
     set account_status = 'active', last_validated_school_year_id = v_sy_id,
         revalidation_submission_unlocked = false, rejection_reason = null, rejected_at = null,
         school_id_proof_original_name = req.school_id_proof_original_name,
         school_id_proof_stored_name = req.school_id_proof_stored_name,
         school_id_proof_mime = req.school_id_proof_mime,
         school_id_proof_size = req.school_id_proof_size
   where id = student.id;

  update public.revalidation_requests
     set status = 'approved', rejection_reason = null where id = req.id;

  insert into public.enrollment_validation_history (
    student_id, school_year_id, school_year_label, grade_level, section,
    school_id_proof_original_name, school_id_proof_stored_name,
    school_id_proof_mime, school_id_proof_size, validated_at, approved_by_id
  ) values (
    student.id, v_sy_id, v_sy_label, req.grade_level, req.section,
    req.school_id_proof_original_name, req.school_id_proof_stored_name,
    req.school_id_proof_mime, req.school_id_proof_size, now(), auth.uid()
  );

  perform public._notify(student.id,
    format('Your enrollment revalidation for %s has been approved. You may now submit concerns.', v_sy_label));

  return jsonb_build_object(
    'message', 'Revalidation request approved.',
    'schoolYear', jsonb_build_object('id', v_sy_id, 'label', v_sy_label));
end;
$$;

-- The student stays pending_revalidation and may resubmit. The reason is
-- optional, as in Express.
create function public.reject_revalidation(p_request_id bigint, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  req public.revalidation_requests;
  v_status public.account_status;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public._require_reviewer();

  select * into req from public.revalidation_requests
   where id = p_request_id and status = 'pending_review' for update;
  if not found then
    raise exception 'Pending revalidation request not found.' using errcode = 'P0002';
  end if;
  select account_status into v_status from public.profiles where id = req.user_id for update;
  if v_status <> 'pending_revalidation' then
    raise exception 'Student is not awaiting revalidation approval.';
  end if;

  update public.revalidation_requests
     set status = 'rejected', rejection_reason = v_reason where id = req.id;
  update public.profiles
     set account_status = 'pending_revalidation', rejection_reason = v_reason, rejected_at = now()
   where id = req.user_id;

  perform public._notify(req.user_id, case when v_reason is not null
    then format('Your enrollment revalidation was rejected. Reason: %s You may update your information and resubmit.', v_reason)
    else 'Your enrollment revalidation was rejected. Please update your information and resubmit.' end);

  return jsonb_build_object(
    'message', 'Revalidation request rejected.',
    'studentStatus', 'pending_revalidation',
    'rejectionReason', v_reason);
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function
  public.record_school_id_proof(text, text, text, integer),
  public.upsert_my_student_record(text, text),
  public.approve_registration(uuid),
  public.reject_registration(uuid, text),
  public.set_student_account_status(uuid, public.account_status, text),
  public.get_revalidation_summary(),
  public.submit_revalidation(text, text, text, text, text, integer),
  public.allow_revalidation_submission(uuid),
  public.mark_student_graduated(uuid),
  public.approve_revalidation(bigint),
  public.reject_revalidation(bigint, text)
from public, anon;
grant execute on function
  public.record_school_id_proof(text, text, text, integer),
  public.upsert_my_student_record(text, text),
  public.approve_registration(uuid),
  public.reject_registration(uuid, text),
  public.set_student_account_status(uuid, public.account_status, text),
  public.get_revalidation_summary(),
  public.submit_revalidation(text, text, text, text, text, integer),
  public.allow_revalidation_submission(uuid),
  public.mark_student_graduated(uuid),
  public.approve_revalidation(bigint),
  public.reject_revalidation(bigint, text)
to authenticated;
