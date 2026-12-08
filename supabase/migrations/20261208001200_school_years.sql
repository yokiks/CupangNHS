-- Slice 7a: school years.
--
-- Ports server/routes/schoolYearRoutes.js (server/controllers/schoolYearController.js).
-- Every route there was authorize(["guidance_counselor"]); these functions
-- check has_permission('case.manage'), which only that role has, through
-- _require_case_manager(). Each returns the JSON body the Express route sent,
-- with its checks, their order and its messages.
--
-- The list and the active year need no function: school_years is readable by
-- every signed-in user (20261208000300_auth_and_rls.sql), so the app reads it
-- directly. DELETE /api/school-years/:id isn't ported; no page called it.
--
-- New: creating, activating and archiving a year are audited. Express logged
-- none of them. Activation changes many student accounts at once, so its row
-- records how many.

-- ---------------------------------------------------------------------------
-- Internal helpers (not callable from the app)
-- ---------------------------------------------------------------------------
create function public._school_year_json(sy public.school_years) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', sy.id, 'label', sy.label, 'status', sy.status,
                            'createdAt', sy.created_at, 'updatedAt', sy.updated_at);
$$;

-- triggerRevalidationForSchoolYear. Active and pending-revalidation students
-- not yet validated for this year: Grade 10 students graduate, the rest must
-- revalidate. Each one gets a notification. The grade comes from
-- _grade_number() (slice 2), the same rule as extractGradeNumber.
create function public._start_school_year_revalidation(
  p_school_year_id bigint, p_label text, out revalidation_count integer, out graduated_count integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_graduating uuid[];
  v_revalidating uuid[];
begin
  select coalesce(array_agg(t.student_id) filter (where t.graduating), '{}'),
         coalesce(array_agg(t.student_id) filter (where not t.graduating), '{}')
    into v_graduating, v_revalidating
    from (select p.id as student_id,
                 coalesce(public._grade_number(coalesce(
                   (select h.grade_level from public.enrollment_validation_history h
                     where h.student_id = p.id order by h.validated_at desc, h.id desc limit 1),
                   sr.grade_level)) = 10, false) as graduating
            from public.profiles p
            left join public.student_records sr on sr.lrn = p.lrn
           where p.role = 'student'
             and p.account_status in ('active', 'pending_revalidation')
             and (p.last_validated_school_year_id is null
                  or p.last_validated_school_year_id <> p_school_year_id)) t;

  update public.profiles set account_status = 'pending_revalidation', updated_at = now()
   where id = any (v_revalidating);
  insert into public.notifications (user_id, message, type)
  select u, 'A new school year (' || p_label || ') has started. Please complete enrollment revalidation.', 'info'
    from unnest(v_revalidating) u;

  update public.profiles set account_status = 'graduated', updated_at = now()
   where id = any (v_graduating);
  insert into public.notifications (user_id, message, type)
  select u, 'A new school year (' || p_label || ') has started. Your account has been marked as graduated.', 'info'
    from unnest(v_graduating) u;

  revalidation_count := cardinality(v_revalidating);
  graduated_count := cardinality(v_graduating);
end;
$$;

-- ---------------------------------------------------------------------------
-- POST /api/school-years
-- ---------------------------------------------------------------------------
create function public.create_school_year(p_label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_label text := btrim(coalesce(p_label, ''));
  sy public.school_years;
begin
  perform public._require_case_manager();
  if p_label is null or p_label = '' then
    raise exception 'School year label is required.';
  end if;
  if v_label !~ '^[0-9]{4}-[0-9]{4}$' then
    raise exception 'School year must be in YYYY-YYYY format (e.g. 2026-2027).';
  end if;
  if right(v_label, 4)::integer <> left(v_label, 4)::integer + 1 then
    raise exception 'The ending year must be exactly one year after the starting year.';
  end if;
  if exists (select 1 from public.school_years where label = v_label) then
    raise exception 'This school year already exists.' using errcode = '23505';
  end if;

  insert into public.school_years (label, status) values (v_label, 'archived') returning * into sy;
  perform public._audit('school_year_created', 'school_year', sy.id::text, jsonb_build_object('label', sy.label));
  return jsonb_build_object('message', 'School year created.', 'schoolYear', public._school_year_json(sy));
end;
$$;

-- ---------------------------------------------------------------------------
-- PATCH /api/school-years/:id/activate
-- ---------------------------------------------------------------------------
create function public.activate_school_year(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  target public.school_years;
  v_target_start integer;
  v_max_start integer;
  v_active_start integer;
  counts record;
begin
  perform public._require_case_manager();
  -- One activation at a time, so two counselors can't both pass the checks.
  perform 1 from public.school_years for update;
  select * into target from public.school_years where id = p_id;
  if not found then
    raise exception 'School year not found.' using errcode = 'P0002';
  end if;
  if target.status = 'active' then
    raise exception 'This school year is already active.';
  end if;

  v_target_start := public._school_year_start(target.label);
  select max(public._school_year_start(label)) into v_max_start from public.school_years;
  select public._school_year_start(label) into v_active_start from public.school_years where status = 'active';
  if v_target_start < v_max_start or v_target_start <= v_active_start then
    raise exception 'Past or archived school years cannot be reactivated. Create and activate the next school year instead.';
  end if;

  update public.school_years set status = 'archived', updated_at = now() where status = 'active';
  update public.school_years set status = 'active', updated_at = now() where id = target.id returning * into target;
  select * into counts from public._start_school_year_revalidation(target.id, target.label);

  perform public._audit('school_year_activated', 'school_year', target.id::text,
    jsonb_build_object('label', target.label, 'graduatedCount', counts.graduated_count,
                       'revalidationCount', counts.revalidation_count));
  return jsonb_build_object('message', 'School year activated.', 'schoolYear', public._school_year_json(target),
                            'revalidationCount', counts.revalidation_count, 'graduatedCount', counts.graduated_count);
end;
$$;

-- ---------------------------------------------------------------------------
-- PATCH /api/school-years/:id/archive
-- ---------------------------------------------------------------------------
create function public.archive_school_year(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sy public.school_years;
begin
  perform public._require_case_manager();
  select * into sy from public.school_years where id = p_id for update;
  if not found then
    raise exception 'School year not found.' using errcode = 'P0002';
  end if;
  if sy.status = 'archived' then
    raise exception 'This school year is already archived.';
  end if;
  update public.school_years set status = 'archived', updated_at = now() where id = sy.id returning * into sy;
  perform public._audit('school_year_archived', 'school_year', sy.id::text, jsonb_build_object('label', sy.label));
  return jsonb_build_object('message', 'School year archived.', 'schoolYear', public._school_year_json(sy));
end;
$$;

-- ---------------------------------------------------------------------------
-- GET /api/school-years/:id/report
-- ---------------------------------------------------------------------------
-- Concerns count toward a year when tagged with it, or, for older untagged
-- ones, when submitted between 1 June of its first year and 1 June of the
-- next (Philippine time; Express used the server's clock).
create function public.get_school_year_report(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  sy public.school_years;
  v_start integer;
  v_from timestamptz;
  v_to timestamptz;
  result jsonb;
begin
  perform public._require_case_manager();
  select * into sy from public.school_years where id = p_id;
  if not found then
    raise exception 'School year not found.' using errcode = 'P0002';
  end if;
  v_start := public._school_year_start(sy.label);
  if v_start is not null then
    v_from := make_timestamptz(v_start, 6, 1, 0, 0, 0, 'Asia/Manila');
    v_to := make_timestamptz(v_start + 1, 6, 1, 0, 0, 0, 'Asia/Manila');
  end if;

  with vals as (
    select h.* from public.enrollment_validation_history h
     where h.school_year_id = sy.id or h.school_year_label = sy.label
  ), cons as (
    select c.id, c.title, c.status, c.created_at, c.school_year_id, c.user_id,
           coalesce(cc.key, case when c.category = 'general' then 'general_legacy' else c.category::text end) as category,
           cc.label as category_label
      from public.concerns c
      left join public.concern_categories cc on cc.id = c.category_id
     where c.school_year_id = sy.id
        or (v_from is not null and c.school_year_id is null and c.created_at >= v_from and c.created_at < v_to)
  )
  select jsonb_build_object(
    'generatedAt', now(),
    'schoolYear', public._school_year_json(sy),
    'dateRange', case when v_start is not null then jsonb_build_object(
      'start', v_start || '-06-01 00:00:00', 'end', (v_start + 1) || '-06-01 00:00:00') end,
    'summary', jsonb_build_object(
      'totalValidations', (select count(*) from vals),
      'validatedStudents', (select count(distinct student_id) from vals),
      'currentStudentsByStatus', coalesce((
        select jsonb_object_agg(t.account_status, t.n) from (
          select p.account_status, count(*) as n from public.profiles p
           where p.role = 'student' and p.last_validated_school_year_id = sy.id group by p.account_status) t), '{}'::jsonb),
      'revalidationsByStatus', coalesce((
        select jsonb_object_agg(t.status, t.n) from (
          select r.status, count(*) as n from public.revalidation_requests r
           where r.school_year_id = sy.id group by r.status) t), '{}'::jsonb),
      'concerns', jsonb_build_object(
        'total', (select count(*) from cons),
        'byStatus', coalesce((select jsonb_object_agg(t.status, t.n) from (
          select status, count(*) as n from cons group by status) t), '{}'::jsonb),
        'byCategory', coalesce((select jsonb_object_agg(t.category, t.n) from (
          select category, count(*) as n from cons group by category) t), '{}'::jsonb))),
    'gradeBreakdown', coalesce((
      select jsonb_agg(jsonb_build_object('gradeLevel', t.grade_level, 'count', t.n) order by t.grade_level)
        from (select grade_level, count(*) as n from vals group by grade_level) t), '[]'::jsonb),
    'sectionBreakdown', coalesce((
      select jsonb_agg(jsonb_build_object('gradeLevel', t.grade_level, 'section', t.section, 'count', t.n)
                       order by t.grade_level, t.section)
        from (select grade_level, section, count(*) as n from vals group by grade_level, section) t), '[]'::jsonb),
    'validations', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', v.id, 'studentName', s.first_name || ' ' || s.last_name, 'lrn', s.lrn,
               'gradeLevel', v.grade_level, 'section', v.section, 'validatedAt', v.validated_at,
               'approvedBy', coalesce(a.first_name || ' ' || a.last_name, 'N/A'))
             order by v.validated_at desc, v.id desc)
        from vals v
        join public.profiles s on s.id = v.student_id
        left join public.profiles a on a.id = v.approved_by_id), '[]'::jsonb),
    'concerns', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'title', c.title, 'category', c.category, 'categoryLabel', c.category_label,
               'status', c.status, 'createdAt', c.created_at, 'schoolYearLinked', c.school_year_id is not null,
               'studentName', s.first_name || ' ' || s.last_name, 'lrn', s.lrn)
             order by c.created_at desc)
        from cons c join public.profiles s on s.id = c.user_id), '[]'::jsonb))
  into result;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function public._school_year_json(public.school_years) from public, anon, authenticated;
revoke execute on function public._start_school_year_revalidation(bigint, text) from public, anon, authenticated;

revoke execute on function public.create_school_year(text) from public, anon;
revoke execute on function public.activate_school_year(bigint) from public, anon;
revoke execute on function public.archive_school_year(bigint) from public, anon;
revoke execute on function public.get_school_year_report(bigint) from public, anon;
grant execute on function public.create_school_year(text) to authenticated;
grant execute on function public.activate_school_year(bigint) to authenticated;
grant execute on function public.archive_school_year(bigint) to authenticated;
grant execute on function public.get_school_year_report(bigint) to authenticated;
