-- Demo data for a dev or demo project (slice 7d). Never run it on the
-- school's live project.
--
-- Safe to run more than once: rows that already exist are left alone.
--
-- Part 1 always runs: five roster rows (student_records), the Supabase
-- version of server/seeds/001_student_records.js. Their LRNs are changed to
-- the 109323 prefix, because sign-up refuses any other.
--
-- Part 2 runs only once a student account with the username demo_student
-- exists (see "Demo data" in supabase/README.md for how to make one). It adds
-- two concerns for that student, as if submitted through the app.
--
-- Rows added here never email anyone: the counselor alert trigger only fires
-- for concerns submitted by a signed-in user, and this script runs without one.
--
-- The Supabase CLI loads this file after the migrations on `supabase db reset`
-- (a local stack). On a hosted project, paste it into the SQL Editor.

-- ---------------------------------------------------------------------------
-- Part 1: the roster
-- ---------------------------------------------------------------------------
insert into public.student_records (lrn, first_name, last_name, grade_level, section)
values
  ('109323900001', 'Juan', 'Dela Cruz', '10', 'Rizal'),
  ('109323900002', 'Maria', 'Santos', '9', 'Bonifacio'),
  ('109323900003', 'Pedro', 'Reyes', '8', 'Jacinto'),
  ('109323900004', 'Luisa', 'Garcia', '7', 'Mabini'),
  ('109323900005', 'Angela', 'Rivera', '10', 'Quezon')
on conflict (lrn) do nothing;

-- ---------------------------------------------------------------------------
-- Part 2: concerns for demo_student
-- ---------------------------------------------------------------------------
do $$
declare
  v_student uuid;
  v_counselors uuid[];
  v_year bigint;
  v_cat public.concern_categories;
  v_concern bigint;
  demo record;
begin
  select id into v_student from public.profiles
   where lower(username) = 'demo_student' and role = 'student';
  if v_student is null then
    raise notice 'No demo_student account yet: only the roster was seeded.';
    return;
  end if;

  select id into v_year from public.school_years where status = 'active' limit 1;
  select coalesce(array_agg(id order by created_at, id), array[]::uuid[]) into v_counselors
    from public.profiles where role = 'guidance_counselor' and account_status = 'active';

  for demo in
    select * from (values
      ('academic', 'Struggling with Math assignments',
       'I have been falling behind in Math since the second quarter and I do not understand the new lessons.',
       'pending'::public.concern_status, 'submitted'::public.lifecycle_stage, 'Classroom', interval '3 days'),
      ('peer_relationship', 'Classmates leave me out of group work',
       'During group activities my groupmates do not include me and assign the work without asking me.',
       'in_review'::public.concern_status, 'triage'::public.lifecycle_stage, 'Room 204', interval '9 days')
    ) as v(category_key, title, description, status, stage, location, age)
  loop
    continue when exists (select 1 from public.concerns where user_id = v_student and title = demo.title);
    select * into v_cat from public.concern_categories where key = demo.category_key;

    insert into public.concerns (user_id, school_year_id, title, description, category, category_id,
                                 status, lifecycle_stage, created_at, updated_at)
    values (v_student, v_year, demo.title, demo.description, v_cat.key::public.concern_category_key, v_cat.id,
            demo.status, demo.stage, now() - demo.age, now() - demo.age)
    returning id into v_concern;

    insert into public.concern_intake_details (
      concern_id, incident_occurred_at, incident_location,
      immediate_danger_response, self_harm_response, violence_threat_response,
      suspected_abuse_response, urgent_help_response, other_urgent_safety_response)
    values (v_concern, now() - demo.age - interval '1 day', demo.location,
            'no', 'no', 'no', 'no', 'no', 'no');

    insert into public.concern_status_history (concern_id, changed_by, old_status, new_status, created_at)
    values (v_concern, v_student, null, 'pending', now() - demo.age);

    -- As submit_concern() does: one active counselor gets the case.
    if cardinality(v_counselors) = 1 then
      insert into public.concern_assignments (concern_id, assigned_user_id, assigned_role, assigned_by, reason)
      values (v_concern, v_counselors[1], 'guidance_counselor', v_counselors[1],
              'Automatically assigned to the only active guidance counselor.');
    end if;
    if demo.status <> 'pending' and cardinality(v_counselors) > 0 then
      insert into public.concern_status_history (concern_id, changed_by, old_status, new_status, created_at)
      values (v_concern, v_counselors[1], 'pending', demo.status, now() - demo.age + interval '1 day');
    end if;
  end loop;
end;
$$;
