-- Slice 7c: the governance reports and the counselor's student profile.
--
-- Ports GET /api/governance/reports/operational and /reports/trends
-- (server/controllers/governanceController.js), checked with
-- has_permission('report.operational') and ('report.trends') as the routes
-- did, and GET /api/students/:id/profile (server/controllers/studentController.js),
-- which was authorize(["guidance_counselor"]) and checks case.manage here, as
-- slice 4 does. Each returns the JSON body the Express route sent.
--
-- Differences:
-- - Counts and averages are numbers. MySQL sent the averages as text.
-- - The profile sends profilePhotoPath (the Storage path) instead of a
--   profilePhotoUrl; the page turns it into a signed link.
-- - Each listed concern also carries lifecycleStage and recordState, which
--   the page's stage badge and filter read. Express left them out, so every
--   concern there showed the stage implied by its old status.

-- ---------------------------------------------------------------------------
-- GET /api/governance/reports/operational
-- ---------------------------------------------------------------------------
create function public.get_operational_report() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
begin
  perform public._require_permission('report.operational');
  select jsonb_build_object(
    'lifecycleStages', coalesce((
      select jsonb_agg(jsonb_build_object('label', t.label, 'count', t.n)) from (
        select c.lifecycle_stage::text as label, count(*) as n from public.concerns c
         where c.record_state = 'active' group by c.lifecycle_stage) t), '[]'::jsonb),
    'severity', coalesce((
      select jsonb_agg(jsonb_build_object('label', t.label, 'count', t.n)) from (
        select coalesce(a.severity::text, 'unassessed') as label, count(*) as n
          from public.concerns c left join public.concern_assessments a on a.concern_id = c.id
         where c.record_state = 'active' group by a.severity) t), '[]'::jsonb),
    'procedures', coalesce((
      select jsonb_agg(jsonb_build_object('label', t.label, 'count', t.n)) from (
        select pp.name as label, count(*) as n
          from public.concern_procedures cp join public.policies_and_procedures pp on pp.id = cp.policy_or_procedure_id
         where cp.decision in ('confirmed', 'completed') group by pp.id, pp.name) t), '[]'::jsonb),
    'urgentAwaitingAcknowledgment', (select count(*) from public.urgent_alerts where acknowledged_at is null),
    'referralStatus', coalesce((
      select jsonb_agg(jsonb_build_object('label', t.label, 'count', t.n)) from (
        select r.status::text as label, count(*) as n from public.concern_referrals r group by r.status) t), '[]'::jsonb),
    'workload', coalesce((
      select jsonb_agg(jsonb_build_object('assigneeId', t.id, 'assigneeName', t.first_name || ' ' || t.last_name, 'count', t.n)) from (
        select p.id, p.first_name, p.last_name, count(ca.id) as n
          from public.concern_assignments ca join public.profiles p on p.id = ca.assigned_user_id
         where ca.ended_at is null group by p.id, p.first_name, p.last_name) t), '[]'::jsonb),
    'closureOutcomes', coalesce((
      select jsonb_agg(jsonb_build_object('label', t.label, 'count', t.n)) from (
        select cl.case_outcome as label, count(*) as n from public.concern_closures cl group by cl.case_outcome) t), '[]'::jsonb))
  into result;
  perform public._audit('operational_report_viewed', 'report', null, null);
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- GET /api/governance/reports/trends (de-identified)
-- ---------------------------------------------------------------------------
create function public.get_trend_report() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
begin
  perform public._require_permission('report.trends');
  select jsonb_build_object(
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('label', t.label, 'count', t.n)) from (
        select coalesce(cc.label, c.category::text) as label, count(*) as n
          from public.concerns c left join public.concern_categories cc on cc.id = c.category_id
         group by 1) t), '[]'::jsonb),
    'schoolYears', coalesce((
      select jsonb_agg(jsonb_build_object('label', t.label, 'count', t.n)) from (
        select coalesce(sy.label, 'Unassigned') as label, count(*) as n
          from public.concerns c left join public.school_years sy on sy.id = c.school_year_id
         group by 1) t), '[]'::jsonb),
    -- TIMESTAMPDIFF(HOUR, …) counts whole hours.
    'timing', (
      select jsonb_build_object(
        'average_hours_to_assessment', round(avg(trunc(extract(epoch from a.assessed_at - c.created_at) / 3600)), 1),
        'average_hours_to_closure', round(avg(trunc(extract(epoch from cl.closed_at - c.created_at) / 3600)), 1))
        from public.concerns c
        left join public.concern_assessments a on a.concern_id = c.id
        left join public.concern_closures cl on cl.concern_id = c.id),
    'followUpCompletion', coalesce((
      select jsonb_agg(jsonb_build_object('label', t.label, 'count', t.n)) from (
        select f.status::text as label, count(*) as n from public.concern_follow_ups f group by f.status) t), '[]'::jsonb),
    'closureOutcomes', coalesce((
      select jsonb_agg(jsonb_build_object('label', t.label, 'count', t.n)) from (
        select cl.case_outcome as label, count(*) as n from public.concern_closures cl group by cl.case_outcome) t), '[]'::jsonb),
    'deidentified', true)
  into result;
  perform public._audit('deidentified_trend_report_viewed', 'report', null, null);
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- GET /api/students/:id/profile
-- ---------------------------------------------------------------------------
create function public.get_student_profile(p_student_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s record;
  reported jsonb;
  involved jsonb;
begin
  perform public._require_case_manager();
  select p.id, p.first_name, p.last_name, p.lrn, p.email, p.parent_name, p.parent_email, p.parent_contact,
         p.account_status, p.profile_photo_stored_name, sr.grade_level, sr.section
    into s
    from public.profiles p left join public.student_records sr on sr.lrn = p.lrn
   where p.id = p_student_id and p.role = 'student';
  if not found then
    raise exception 'Student not found.' using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'title', c.title,
           'category', coalesce(cc.key, case when c.category = 'general' then 'general_legacy' else c.category::text end),
           'categoryLabel', cc.label, 'status', c.status, 'lifecycleStage', c.lifecycle_stage,
           'recordState', c.record_state, 'createdAt', c.created_at, 'updatedAt', c.updated_at)
         order by c.created_at desc), '[]'::jsonb)
    into reported
    from public.concerns c left join public.concern_categories cc on cc.id = c.category_id
   where c.user_id = p_student_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'title', c.title,
           'category', coalesce(cc.key, case when c.category = 'general' then 'general_legacy' else c.category::text end),
           'categoryLabel', cc.label, 'status', c.status, 'lifecycleStage', c.lifecycle_stage,
           'recordState', c.record_state, 'createdAt', c.created_at, 'updatedAt', c.updated_at,
           'reportedBy', r.first_name || ' ' || r.last_name)
         order by c.created_at desc), '[]'::jsonb)
    into involved
    from public.concern_involved_students i
    join public.concerns c on c.id = i.concern_id
    left join public.concern_categories cc on cc.id = c.category_id
    join public.profiles r on r.id = c.user_id
   where i.user_id = p_student_id;

  return jsonb_build_object(
    'student', jsonb_build_object(
      'id', s.id, 'firstName', s.first_name, 'lastName', s.last_name, 'lrn', s.lrn, 'email', s.email,
      'gradeLevel', nullif(s.grade_level, ''), 'section', nullif(s.section, ''),
      'parentName', nullif(s.parent_name, ''), 'parentEmail', nullif(s.parent_email, ''),
      'parentContact', nullif(s.parent_contact, ''), 'accountStatus', s.account_status,
      'profilePhotoPath', s.profile_photo_stored_name),
    'stats', jsonb_build_object('reportedCount', jsonb_array_length(reported), 'involvedCount', jsonb_array_length(involved)),
    'reportedConcerns', reported,
    'involvedConcerns', involved);
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function public.get_operational_report() from public, anon;
revoke execute on function public.get_trend_report() from public, anon;
revoke execute on function public.get_student_profile(uuid) from public, anon;
grant execute on function public.get_operational_report() to authenticated;
grant execute on function public.get_trend_report() to authenticated;
grant execute on function public.get_student_profile(uuid) to authenticated;
