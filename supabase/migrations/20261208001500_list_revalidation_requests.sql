-- The counselor's revalidation queue, with the review type worked out here.
--
-- Until now the screen loaded the pending requests itself, joined the roster
-- for the previous grade, and guessed the review type with its own copy of the
-- grade rule. That copy disagreed with submit_revalidation(): it called a
-- request "catch-up" whenever the submitted grade was above the expected next
-- grade, while the database calls it catch-up only when the student missed 2
-- or more revalidation cycles. See
-- docs/architecture/2026-12-08-account-enrollment-module.md (decision 8).
--
-- list_revalidation_requests() returns every pending request of a student who
-- is still awaiting revalidation, newest first, as a jsonb array. The previous
-- enrollment, expected next grade, missed cycles and review type use the same
-- helpers and rules as get_revalidation_summary() and submit_revalidation() in
-- 20261208000500_account_lifecycle.sql, measured against the request's own
-- school year (the active one if the request has none).
--
-- This only adds a function, so it is safe to apply while an older frontend
-- is still live.

create function public.list_revalidation_requests() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  active_sy public.school_years;
  result jsonb := '[]'::jsonb;
  req record;
  prev record;
  v_target_label text;
  v_expected text;
  v_manual boolean;
  v_missed integer;
  v_catch_up boolean;
  v_min integer;
  v_submitted integer;
begin
  perform public._require_reviewer();

  select * into active_sy from public.school_years where status = 'active' limit 1;

  for req in
    select r.id, r.submitted_at, r.grade_level, r.section,
           r.school_id_proof_original_name, r.school_id_proof_stored_name,
           s.id as sy_id, s.label as sy_label,
           p.id as student_id, p.first_name, p.last_name, p.username, p.lrn, p.email,
           p.revalidation_submission_unlocked
      from public.revalidation_requests r
      join public.profiles p on p.id = r.user_id
      left join public.school_years s on s.id = r.school_year_id
     where r.status = 'pending_review'
       and p.role = 'student'
       and p.account_status = 'pending_revalidation'
     order by r.submitted_at desc, r.id desc
  loop
    v_target_label := coalesce(req.sy_label, active_sy.label);
    select * into prev from public._latest_enrollment(req.student_id, v_target_label);
    v_expected := public._expected_next_grade(prev.grade_level);
    v_manual := coalesce(req.revalidation_submission_unlocked, false) and v_expected is null;
    v_missed := case
      when public._school_year_start(prev.school_year_label) is null
        or public._school_year_start(v_target_label) is null then 1
      else greatest(1, public._school_year_start(v_target_label) - public._school_year_start(prev.school_year_label)) end;
    v_catch_up := v_manual or (v_expected is not null and v_missed >= 2);
    v_min := case when v_manual then 7 else public._grade_number(v_expected) end;
    v_submitted := public._grade_number(req.grade_level);

    result := result || jsonb_build_array(jsonb_build_object(
      'id', req.id,
      'submittedAt', req.submitted_at,
      'schoolYear', case when req.sy_id is not null
        then jsonb_build_object('id', req.sy_id, 'label', req.sy_label) end,
      'student', jsonb_build_object(
        'id', req.student_id,
        'firstName', req.first_name,
        'lastName', req.last_name,
        'username', req.username,
        'lrn', req.lrn,
        'email', req.email),
      'previousGradeLevel', prev.grade_level,
      'previousSection', prev.section,
      'newGradeLevel', req.grade_level,
      'newSection', req.section,
      'expectedNextGrade', v_expected,
      'missedCycleCount', v_missed,
      -- Same expression as the reviewType submit_revalidation() returns.
      'reviewType', case when v_manual then 'guidance_manual'
                         when v_catch_up and v_submitted > v_min then 'catch_up'
                         else 'standard' end,
      'schoolIdProofName', req.school_id_proof_original_name,
      'schoolIdProofPath', req.school_id_proof_stored_name));
  end loop;

  return result;
end;
$$;

revoke execute on function public.list_revalidation_requests() from public, anon;
grant execute on function public.list_revalidation_requests() to authenticated;
