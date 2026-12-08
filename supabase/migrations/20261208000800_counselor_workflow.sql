-- Slice 4: the guidance counselor's case work.
--
-- Ports the counselor routes in server/routes/concernRoutes.js and
-- server/routes/followUpRoutes.js. Each function returns the same JSON body
-- the Express route sent, keeps its checks, their order and its messages, and
-- writes the audit_events row its auditJson(eventType, entityType) wrote.
--
-- Access: every Express route here was authorize(["guidance_counselor"]).
-- Only that role has the case.manage permission, so the functions check
-- has_permission('case.manage') first, like the route did. Routes that also
-- ran requireMutableConcern call _require_mutable_concern() next.
--
-- Not here: the parent email (notify-parent, slice 6 Edge Function), live
-- pushes (Realtime, slice 5), governance and specialized roles (slice 7).

-- ---------------------------------------------------------------------------
-- Internal helpers (not callable from the app)
-- ---------------------------------------------------------------------------
create function public._require_case_manager() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission('case.manage') then
    raise exception 'You are not allowed to perform this action.' using errcode = '42501';
  end if;
end;
$$;

create function public._case_concern(p_concern_id bigint) returns public.concerns
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.concerns;
begin
  select * into c from public.concerns where id = p_concern_id;
  if not found then
    raise exception 'Concern not found.' using errcode = 'P0002';
  end if;
  return c;
end;
$$;

-- requireMutableConcern (server/middleware/caseLifecycleMiddleware.js).
-- A change to a case in closure review sends it back to "assessed".
create function public._require_mutable_concern(p_concern_id bigint) returns public.concerns
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
begin
  select * into c from public.concerns where id = p_concern_id for update;
  if not found then
    raise exception 'Concern not found.' using errcode = 'P0002';
  end if;
  if c.record_state = 'archived' then
    raise exception 'Archived records are read-only. Return the record from archive before making changes.';
  end if;
  if c.lifecycle_stage in ('closed', 'withdrawn') then
    raise exception 'Closed or withdrawn cases are read-only until formally reopened.';
  end if;
  if c.lifecycle_stage = 'closure_review' then
    update public.concerns set lifecycle_stage = 'assessed', updated_at = now()
     where id = c.id returning * into c;
  end if;
  return c;
end;
$$;

create function public._person_name(p_user_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.first_name || ' ' || p.last_name from public.profiles p where p.id = p_user_id;
$$;

create function public._is_counselor(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = p_user_id and role = 'guidance_counselor');
$$;

-- new Date(value) in Express: blank -> null, unparseable -> bad.
create function public._parse_time(p_value text, out ts timestamptz, out bad boolean)
language plpgsql immutable set search_path = '' as $$
begin
  bad := false;
  if nullif(btrim(coalesce(p_value, '')), '') is null then
    ts := null;
    return;
  end if;
  begin
    ts := p_value::timestamptz;
  exception when others then
    ts := null;
    bad := true;
  end;
end;
$$;

-- parseIndicators in assessmentController: a JSON array of strings, or the
-- stored text as a single item.
create function public._indicator_list(p_value text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v jsonb;
begin
  if p_value is null or p_value = '' then
    return '[]'::jsonb;
  end if;
  begin
    v := p_value::jsonb;
  exception when others then
    return jsonb_build_array(p_value);
  end;
  if jsonb_typeof(v) = 'array' then
    return coalesce((select jsonb_agg(e) from jsonb_array_elements(v) e where jsonb_typeof(e) = 'string'), '[]'::jsonb);
  end if;
  return jsonb_build_array(p_value);
end;
$$;

-- Shared upload check for files already in concern-attachments/<concern id>/
-- (same rules as record_concern_attachments in slice 3).
create function public._checked_upload(
  p_concern_id bigint, f jsonb,
  out v_path text, out v_name text, out v_mime text, out v_size bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  obj_meta jsonb;
begin
  v_path := f ->> 'path';
  v_name := btrim(coalesce(f ->> 'originalName', ''));
  if v_path is null or storage.foldername(v_path) is distinct from array[p_concern_id::text] then
    raise exception 'Attachments must be uploaded to this concern''s folder.' using errcode = '42501';
  end if;
  select o.metadata into obj_meta from storage.objects o
   where o.bucket_id = 'concern-attachments' and o.name = v_path;
  if not found then
    raise exception 'Uploaded attachment was not found. Please upload it again.';
  end if;
  v_mime := coalesce(obj_meta ->> 'mimetype', f ->> 'mime');
  begin
    v_size := coalesce((obj_meta ->> 'size')::bigint, (f ->> 'size')::bigint);
  exception when others then
    v_size := null;
  end;
  if v_name = '' or not public._concern_file_type_ok(v_name, v_mime) then
    raise exception 'Attachments must be JPG, JPEG, PNG, PDF, DOC, or DOCX files with a matching file type.';
  end if;
  if v_size is null or v_size <= 0 or v_size > 10485760 then
    raise exception 'Each attachment must not exceed 10 MB.';
  end if;
  if exists (select 1 from public.concern_attachments where concern_id = p_concern_id and stored_name = v_path) then
    raise exception 'This attachment was already recorded.';
  end if;
end;
$$;

-- buildConcernResponse with the counselor joins (getConcerns, counselor branch).
create function public._case_concern_json(c public.concerns) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public._concern_json(c) || jsonb_build_object(
    'firstName', s.first_name,
    'lastName', s.last_name,
    'studentId', s.lrn,
    'student', jsonb_build_object('id', s.id, 'firstName', s.first_name, 'lastName', s.last_name, 'lrn', s.lrn),
    'concernCount', (select count(*) from public.concerns c2 where c2.user_id = c.user_id),
    'immediateActionRequired', coalesce(cid.immediate_action_required, false),
    'safetyGateTriggeredAt', cid.safety_gate_triggered_at,
    'urgentAlert', case when ua.id is not null then jsonb_build_object(
      'id', ua.id, 'acknowledged', ua.acknowledged_at is not null, 'acknowledgedAt', ua.acknowledged_at) end,
    'assessment', case when ca.id is not null then jsonb_build_object(
      'severity', ca.severity, 'confidentialityLevel', ca.confidentiality_level,
      'responseDueAt', ca.response_due_at, 'assessedAt', ca.assessed_at) end,
    'activeAssignment', case when asg.id is not null then jsonb_build_object(
      'id', asg.id, 'assignedUserId', asg.assigned_user_id,
      'assignedUserName', public._person_name(asg.assigned_user_id),
      'assignedRole', asg.assigned_role, 'assignedAt', asg.assigned_at) end)
  from public.profiles s
  left join public.concern_intake_details cid on cid.concern_id = c.id
  left join public.urgent_alerts ua on ua.concern_id = c.id and ua.alert_type = 'safety_gate'
  left join public.concern_assessments ca on ca.concern_id = c.id
  left join lateral (
    select a.* from public.concern_assignments a
     where a.concern_id = c.id and a.ended_at is null
     order by a.assigned_at desc, a.id desc limit 1
  ) asg on true
  where s.id = c.user_id;
$$;

create function public._assessment_json(a public.concern_assessments) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when a.id is null then null else jsonb_build_object(
    'id', a.id, 'concernId', a.concern_id, 'assessorId', a.assessor_id,
    'assessorName', public._person_name(a.assessor_id),
    'severity', a.severity, 'severityRationale', a.severity_rationale,
    'immediateSafetyReviewCompleted', a.immediate_safety_review_completed,
    'immediateDangerIndicators', public._indicator_list(a.immediate_danger_indicators),
    'assessmentSummary', a.assessment_summary, 'confidentialityLevel', a.confidentiality_level,
    'responseDueAt', a.response_due_at, 'assessedAt', a.assessed_at, 'updatedAt', a.updated_at) end;
$$;

create function public._assignment_json(a public.concern_assignments) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'concernId', a.concern_id, 'assignedUserId', a.assigned_user_id,
    'assignedUserName', public._person_name(a.assigned_user_id), 'assignedRole', a.assigned_role,
    'assignedBy', a.assigned_by, 'assignedByName', public._person_name(a.assigned_by),
    'assignedAt', a.assigned_at, 'endedAt', a.ended_at, 'reason', a.reason, 'endReason', a.end_reason);
$$;

create function public._intervention_json(i public.concern_interventions) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', i.id, 'concernId', i.concern_id, 'interventionType', i.intervention_type, 'plan', i.plan,
    'responsibleUserId', i.responsible_user_id, 'responsibleUserName', public._person_name(i.responsible_user_id),
    'targetOutcome', i.target_outcome, 'safeguards', i.safeguards, 'startedAt', i.started_at,
    'completedAt', i.completed_at, 'status', i.status, 'outcome', i.outcome,
    'createdBy', i.created_by, 'createdAt', i.created_at, 'updatedAt', i.updated_at);
$$;

create function public._referral_json(r public.concern_referrals) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'concernId', r.concern_id, 'destinationType', r.destination_type,
    'destinationName', r.destination_name, 'urgency', r.urgency, 'reason', r.reason,
    'informationDisclosed', r.information_disclosed, 'authorityOrConsentNote', r.authority_or_consent_note,
    'referredBy', r.referred_by, 'referredByName', public._person_name(r.referred_by),
    'referredAt', r.referred_at, 'handoffAt', r.handoff_at, 'acceptedAt', r.accepted_at,
    'status', r.status, 'outcome', r.outcome, 'nextAction', r.next_action,
    'createdAt', r.created_at, 'updatedAt', r.updated_at);
$$;

create function public._coordination_json(x public.concern_coordination) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', x.id, 'concernId', x.concern_id, 'coordinationType', x.coordination_type,
    'personContacted', x.person_contacted, 'contactMethod', x.contact_method, 'reason', x.reason,
    'informationDisclosed', x.information_disclosed, 'authorityOrConsentNote', x.authority_or_consent_note,
    'authorizedBy', x.authorized_by, 'authorizedByName', public._person_name(x.authorized_by),
    'coordinatedBy', x.coordinated_by, 'coordinatedByName', public._person_name(x.coordinated_by),
    'coordinatedAt', x.coordinated_at, 'deliveryStatus', x.delivery_status, 'outcome', x.outcome,
    'agreedAction', x.agreed_action, 'deliveryError', x.delivery_error,
    'createdAt', x.created_at, 'updatedAt', x.updated_at);
$$;

-- map(row) in followUpController (the counselor view).
create function public._follow_up_json(f public.concern_follow_ups) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public._student_follow_up_json(f) || jsonb_build_object(
    'concernTitle', (select title from public.concerns where id = f.concern_id),
    'assignedOwnerId', f.assigned_owner_id,
    'assignedOwnerName', public._person_name(f.assigned_owner_id),
    'progressOutcome', f.progress_outcome, 'remainingRisk', f.remaining_risk,
    'nextAction', f.next_action, 'nextFollowUpAt', f.next_follow_up_at,
    'legacyRequirement', f.legacy_requirement,
    'severity', (select severity from public.concern_assessments where concern_id = f.concern_id),
    'createdByName', public._person_name(f.created_by),
    'createdAt', f.created_at, 'updatedAt', f.updated_at);
$$;

-- insertEventOnce: true when the event key is new.
create function public._follow_up_event(
  p_follow_up_id bigint, p_event_type text, p_event_key text, p_details text,
  p_actor_id uuid, p_notification_user_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  inserted bigint;
begin
  insert into public.concern_follow_up_events (follow_up_id, event_type, event_key, details, actor_id, notification_user_id)
  values (p_follow_up_id, p_event_type, p_event_key, p_details, p_actor_id, p_notification_user_id)
  on conflict (event_key) do nothing
  returning id into inserted;
  return inserted is not null;
end;
$$;

create function public._follow_up_notified(p_event_key text) returns void
language sql security definer set search_path = '' as $$
  update public.concern_follow_up_events set notification_sent_at = now() where event_key = p_event_key;
$$;

-- processFollowUpReminders for one follow-up.
create function public._process_follow_up_reminder(p_follow_up_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  f public.concern_follow_ups;
  due_state text;
  sev public.severity;
  counselor uuid;
begin
  select * into f from public.concern_follow_ups where id = p_follow_up_id;
  due_state := public._follow_up_due_state(f);
  if due_state in ('due_today', 'overdue') and f.status = 'scheduled' then
    update public.concern_follow_ups set status = 'due', updated_at = now()
     where id = f.id and status = 'scheduled';
  end if;
  if due_state = 'due_today' and f.assigned_owner_id is not null then
    if public._follow_up_event(f.id, 'due_reminder', format('followup:%s:due', f.id),
         'Due reminder generated.', null, f.assigned_owner_id) then
      perform public._notify_concern(f.assigned_owner_id, f.concern_id, 'A follow-up assigned to you is due today.', 'info');
      perform public._follow_up_notified(format('followup:%s:due', f.id));
    end if;
  end if;
  if due_state = 'overdue' and f.assigned_owner_id is not null then
    if public._follow_up_event(f.id, 'overdue_reminder', format('followup:%s:overdue', f.id),
         'Overdue reminder generated.', null, f.assigned_owner_id) then
      perform public._notify_concern(f.assigned_owner_id, f.concern_id, 'A follow-up assigned to you is overdue. Review the case queue.', 'info');
      perform public._follow_up_notified(format('followup:%s:overdue', f.id));
    end if;
    select severity into sev from public.concern_assessments where concern_id = f.concern_id;
    if sev = 'high_risk' and public._follow_up_event(f.id, 'high_risk_overdue_escalation',
         format('followup:%s:high-risk-overdue', f.id), 'High-Risk overdue escalation generated.', null, null) then
      for counselor in select id from public.profiles where role = 'guidance_counselor' loop
        perform public._notify_concern(counselor, f.concern_id, 'A High-Risk follow-up is overdue and requires authorized review.', 'info');
      end loop;
      perform public._follow_up_notified(format('followup:%s:high-risk-overdue', f.id));
    end if;
  end if;
end;
$$;

-- mapMessage in messageController. Attachments carry their id; the app opens
-- them with open_concern_attachment().
create function public._message_json(m public.concern_messages, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'concernId', m.concern_id, 'body', m.body, 'internal', m.is_internal,
    'senderRole', m.sender_role,
    'senderName', case when m.sender_role = 'student'
      then coalesce(nullif(btrim(coalesce(public._person_name(m.sender_id), '')), ''), 'Student')
      else 'Guidance Office' end,
    'mine', m.sender_id = p_viewer,
    'createdAt', m.created_at,
    'attachments', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.original_name, 'path', a.stored_name,
                                          'mimeType', a.mime_type, 'size', a.size) order by a.id)
        from public.concern_attachments a where a.message_id = m.id), '[]'::jsonb));
$$;

-- closureChecklist in caseDispositionController.
create function public._closure_checklist(p_concern_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  sev public.severity;
  has_assessment boolean;
  urgent_open integer;
  procedures_open integer;
  checkpoint_gaps integer;
  interventions_open integer;
  referrals_open integer;
  follow_ups_open integer;
  actions_total integer;
  withdrawals_open integer;
  items jsonb;
begin
  select severity into sev from public.concern_assessments where concern_id = p_concern_id;
  has_assessment := found;
  select count(*) into urgent_open from public.urgent_alerts where concern_id = p_concern_id and acknowledged_at is null;
  select count(*) into procedures_open from public.concern_procedures where concern_id = p_concern_id and decision = 'confirmed';
  select count(*) into checkpoint_gaps
    from public.concern_procedures cp
    join public.procedure_checkpoint_templates pct
      on pct.policy_or_procedure_id = cp.policy_or_procedure_id and pct.required_for_closure
    left join public.concern_procedure_checkpoints cpc
      on cpc.concern_id = cp.concern_id and cpc.template_id = pct.id and cpc.completed
   where cp.concern_id = p_concern_id and cp.decision in ('confirmed', 'completed') and cpc.id is null;
  select count(*) into interventions_open from public.concern_interventions where concern_id = p_concern_id and status in ('planned', 'in_progress');
  select count(*) into referrals_open from public.concern_referrals where concern_id = p_concern_id and status in ('planned', 'sent', 'accepted');
  select count(*) into follow_ups_open from public.concern_follow_ups where concern_id = p_concern_id and status in ('scheduled', 'due');
  select (select count(*) from public.concern_interventions where concern_id = p_concern_id)
       + (select count(*) from public.concern_referrals where concern_id = p_concern_id) into actions_total;
  select count(*) into withdrawals_open from public.concern_withdrawal_requests where concern_id = p_concern_id and decision = 'pending';

  items := jsonb_build_array(
    jsonb_build_object('key', 'assessment', 'label', 'Structured assessment completed', 'complete', has_assessment),
    jsonb_build_object('key', 'urgent', 'label', 'Urgent alert acknowledged and initially disposed', 'complete', urgent_open = 0),
    jsonb_build_object('key', 'procedures', 'label', 'Confirmed procedures completed or otherwise disposed', 'complete', procedures_open = 0, 'count', procedures_open),
    jsonb_build_object('key', 'procedure_checkpoints', 'label', 'Required specialized-procedure checkpoints completed', 'complete', checkpoint_gaps = 0, 'count', checkpoint_gaps),
    jsonb_build_object('key', 'interventions', 'label', 'No active intervention remains', 'complete', interventions_open = 0, 'count', interventions_open),
    jsonb_build_object('key', 'referrals', 'label', 'No active referral remains', 'complete', referrals_open = 0, 'count', referrals_open),
    jsonb_build_object('key', 'follow_ups', 'label', 'No scheduled or due follow-up remains', 'complete', follow_ups_open = 0, 'count', follow_ups_open),
    jsonb_build_object('key', 'withdrawal', 'label', 'No withdrawal request remains pending', 'complete', withdrawals_open = 0, 'count', withdrawals_open),
    jsonb_build_object('key', 'high_risk_action', 'label', 'High-Risk case has a structured intervention or referral',
                       'complete', sev is distinct from 'high_risk' or actions_total > 0));
  return jsonb_build_object(
    'eligible', not exists (select 1 from jsonb_array_elements(items) i where not (i ->> 'complete')::boolean),
    'severity', sev,
    'items', items);
end;
$$;

-- ---------------------------------------------------------------------------
-- Concern queue, status, report, urgent alerts (concernController)
-- ---------------------------------------------------------------------------
create function public.list_case_queue(
  p_status text default null,
  p_lifecycle_stage text default null,
  p_archive_state text default null,
  p_category text default null,
  p_severity text default null,
  p_classification text default null,
  p_assignee_id uuid default null,
  p_due_status text default null,
  p_sort_by text default 'created_at',
  p_sort_order text default 'DESC'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  sort_col text := case when p_sort_by in ('created_at', 'updated_at', 'status', 'category') then p_sort_by else 'created_at' end;
  descending boolean := upper(coalesce(p_sort_order, 'DESC')) <> 'ASC';
  wanted_state text := case when p_archive_state = 'archived' or p_status = 'deleted' then 'archived' else 'active' end;
  v_out jsonb;
begin
  perform public._require_case_manager();

  with picked as (
    select c.*,
           case sort_col
             when 'created_at' then to_char(c.created_at at time zone 'utc', 'YYYYMMDDHH24MISSUS')
             when 'updated_at' then to_char(c.updated_at at time zone 'utc', 'YYYYMMDDHH24MISSUS')
             when 'status' then lpad(array_position(enum_range(null::public.concern_status), c.status)::text, 3, '0')
             else c.category::text end as sort_key
      from public.concerns c
      left join public.concern_categories cc on cc.id = c.category_id
      left join public.concern_assessments ca on ca.concern_id = c.id
      left join lateral (
        select a.assigned_user_id from public.concern_assignments a
         where a.concern_id = c.id and a.ended_at is null
         order by a.assigned_at desc, a.id desc limit 1
      ) asg on true
     where c.record_state::text = wanted_state
       and (p_status is null or p_status = 'deleted' or p_status not in ('pending', 'read', 'in_review', 'resolved', 'in_progress')
            or (p_status = 'in_progress' and c.status in ('read', 'in_review'))
            or c.status::text = p_status)
       and (p_lifecycle_stage is null
            or p_lifecycle_stage not in ('submitted', 'triage', 'assessed', 'active_intervention', 'referred', 'follow_up', 'closure_review', 'closed', 'withdrawn')
            or c.lifecycle_stage::text = p_lifecycle_stage)
       and (nullif(p_category, '') is null or cc.key = p_category
            or (c.category_id is null and c.category::text = case when p_category = 'general_legacy' then 'general' else p_category end))
       and (p_severity is null or p_severity not in ('general', 'moderate', 'high_risk', 'unassessed')
            or (p_severity = 'unassessed' and ca.id is null)
            or ca.severity::text = p_severity)
       and (nullif(p_classification, '') is null or exists (
             select 1 from public.concern_special_classifications csc
               join public.special_classifications sc on sc.id = csc.classification_id
              where csc.concern_id = c.id and csc.active and sc.key = p_classification))
       and (p_assignee_id is null or asg.assigned_user_id = p_assignee_id)
       and (p_due_status is null
            or (p_due_status = 'overdue' and ca.response_due_at < now())
            or (p_due_status = 'due_soon' and ca.response_due_at between now() and now() + interval '7 days')
            or (p_due_status = 'no_deadline' and ca.response_due_at is null)
            or p_due_status not in ('overdue', 'due_soon', 'no_deadline'))
  )
  select coalesce(jsonb_agg(
           public._case_concern_json(row(p.id, p.user_id, p.title, p.description, p.category, p.category_id,
             p.other_category_detail, p.status, p.school_year_id, p.lifecycle_stage, p.record_state,
             p.archived_at, p.archived_by, p.archive_reason, p.legacy_resolution_review_required,
             p.created_at, p.updated_at)::public.concerns)
           || jsonb_build_object(
             'involvedStudents', coalesce((
               select jsonb_agg(jsonb_build_object('id', s.id, 'firstName', s.first_name, 'lastName', s.last_name,
                                                   'lrn', s.lrn, 'submittedRole', i.submitted_role,
                                                   'confirmedRole', i.confirmed_role) order by i.id)
                 from public.concern_involved_students i join public.profiles s on s.id = i.user_id
                where i.concern_id = p.id), '[]'::jsonb),
             'classifications', coalesce((
               select jsonb_agg(jsonb_build_object('key', sc.key, 'label', sc.label) order by sc.id)
                 from public.concern_special_classifications csc
                 join public.special_classifications sc on sc.id = csc.classification_id
                where csc.concern_id = p.id and csc.active), '[]'::jsonb),
             'nextFollowUp', (
               select jsonb_build_object('id', f.id, 'dueAt', f.due_at, 'contactType', f.contact_type,
                                         'dueState', public._follow_up_due_state(f),
                                         'legacyRequirement', f.legacy_requirement)
                 from public.concern_follow_ups f
                where f.concern_id = p.id and f.status in ('scheduled', 'due')
                order by f.due_at is null, f.due_at, f.id limit 1),
             'unreadMessages', (
               select count(*) from public.concern_messages m
                 left join public.concern_message_reads r on r.concern_id = m.concern_id and r.user_id = me
                where m.concern_id = p.id and m.sender_role = 'student'
                  and m.id > coalesce(r.last_read_message_id, 0)))
           order by case when descending then null else p.sort_key end asc,
                    case when descending then p.sort_key end desc,
                    p.id desc), '[]'::jsonb)
    into v_out
    from picked p;
  return v_out;
end;
$$;

-- updateConcernStatus (PATCH /api/concerns/:id, with requireMutableConcern).
create function public.update_concern_status(p_concern_id bigint, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  old_status public.concern_status;
  status_message text;
  person uuid;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  if p_status is null or p_status not in ('pending', 'read', 'in_review', 'resolved') then
    raise exception 'Invalid status value.';
  end if;
  if p_status = 'resolved' then
    raise exception 'Use the controlled closure workflow to close a concern.';
  end if;
  old_status := c.status;
  if not ((old_status = 'pending' and p_status = 'read') or (old_status = 'read' and p_status = 'in_review')) then
    raise exception 'Concern status cannot move from % to %.', old_status, p_status;
  end if;

  update public.concerns set status = p_status::public.concern_status, updated_at = now()
   where id = c.id returning * into c;
  insert into public.concern_status_history (concern_id, changed_by, old_status, new_status)
  values (c.id, auth.uid(), old_status, c.status);

  status_message := case p_status
    when 'pending' then 'Your concern has been received and is pending review.'
    when 'read' then 'Your concern has been read by the guidance counselor.'
    when 'in_review' then 'Your concern is currently in progress.' end;
  perform public._notify_concern(c.user_id, c.id, c.title || ' — ' || status_message);
  for person in select user_id from public.concern_involved_students where concern_id = c.id loop
    perform public._notify_concern(person, c.id,
      'A concern in which you are listed has a status update: ' || status_message);
  end loop;
  return public._concern_json(c);
end;
$$;

-- getConcernReport, counselor view (audited case_view / case_report).
create function public.get_case_report(p_concern_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  s public.profiles;
  roster public.student_records;
  intake public.concern_intake_details;
  rep public.concern_reports;
  ua public.urgent_alerts;
  ca public.concern_assessments;
  asg public.concern_assignments;
  closure public.concern_closures;
begin
  perform public._require_case_manager();
  c := public._case_concern(p_concern_id);
  select * into s from public.profiles where id = c.user_id;
  select * into roster from public.student_records where lrn = s.lrn;
  select * into intake from public.concern_intake_details where concern_id = c.id;
  select * into rep from public.concern_reports where concern_id = c.id;
  select * into ua from public.urgent_alerts where concern_id = c.id and alert_type = 'safety_gate';
  select * into ca from public.concern_assessments where concern_id = c.id;
  select * into asg from public.concern_assignments where concern_id = c.id and ended_at is null
   order by assigned_at desc, id desc limit 1;
  select * into closure from public.concern_closures where concern_id = c.id order by closed_at desc limit 1;

  perform public._audit_concern(c.id, 'case_view', 'case_report', null, null);

  return jsonb_build_object(
    'concern', public._concern_json(c) || jsonb_build_object(
      'intakeDetails', case when intake.id is not null then jsonb_build_object(
        'incidentOccurredAt', intake.incident_occurred_at,
        'incidentLocation', intake.incident_location,
        'additionalInformation', intake.additional_information,
        'safetyResponses', jsonb_build_object(
          'immediateDanger', intake.immediate_danger_response, 'selfHarm', intake.self_harm_response,
          'violenceThreat', intake.violence_threat_response, 'suspectedAbuse', intake.suspected_abuse_response,
          'urgentHelp', intake.urgent_help_response, 'otherUrgentSafety', intake.other_urgent_safety_response),
        'immediateActionRequired', intake.immediate_action_required,
        'safetyGateTriggeredAt', intake.safety_gate_triggered_at) end),
    'student', jsonb_build_object('id', s.id, 'firstName', s.first_name, 'lastName', s.last_name,
                                  'lrn', s.lrn, 'gradeLevel', roster.grade_level, 'section', roster.section),
    'report', case when rep.id is not null then jsonb_build_object(
      'id', rep.id, 'counselorId', rep.counselor_id, 'adminNotes', rep.admin_notes, 'findings', rep.findings,
      'recommendations', rep.recommendations, 'closingRemarks', rep.closing_remarks,
      'followUpRequired', rep.follow_up_required, 'createdAt', rep.created_at, 'updatedAt', rep.updated_at) end,
    'involvedStudents', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'firstName', p.first_name, 'lastName', p.last_name, 'lrn', p.lrn,
                                          'submittedRole', i.submitted_role, 'confirmedRole', i.confirmed_role) order by i.id)
        from public.concern_involved_students i join public.profiles p on p.id = i.user_id
       where i.concern_id = c.id), '[]'::jsonb),
    'urgentAlert', case when ua.id is not null then jsonb_build_object(
      'id', ua.id, 'alertType', ua.alert_type,
      'triggeringIndicators', public._indicator_list(ua.triggering_indicators),
      'alertedAt', ua.alerted_at, 'acknowledged', ua.acknowledged_at is not null,
      'acknowledgedAt', ua.acknowledged_at,
      'acknowledgedBy', case when ua.acknowledged_by is not null then jsonb_build_object(
        'id', ua.acknowledged_by, 'name', public._person_name(ua.acknowledged_by)) end,
      'initialAction', ua.initial_action) end,
    'assessment', case when ca.id is not null then jsonb_build_object(
      'severity', ca.severity, 'severityRationale', ca.severity_rationale,
      'safetyReviewCompleted', ca.immediate_safety_review_completed,
      'immediateDangerIndicators', public._indicator_list(ca.immediate_danger_indicators),
      'summary', ca.assessment_summary, 'confidentialityLevel', ca.confidentiality_level,
      'responseDueAt', ca.response_due_at, 'assessedAt', ca.assessed_at,
      'assessorName', public._person_name(ca.assessor_id)) end,
    'assignment', case when asg.id is not null then jsonb_build_object(
      'id', asg.id, 'userId', asg.assigned_user_id, 'role', asg.assigned_role,
      'name', public._person_name(asg.assigned_user_id), 'assignedAt', asg.assigned_at, 'reason', asg.reason) end,
    'procedures', coalesce((
      select jsonb_agg(jsonb_build_object('id', cp.id, 'key', pp.key, 'name', pp.name, 'referenceCode', pp.reference_code,
                                          'source', cp.source, 'decision', cp.decision, 'decisionReason', cp.decision_reason,
                                          'decidedAt', cp.decided_at) order by cp.id)
        from public.concern_procedures cp join public.policies_and_procedures pp on pp.id = cp.policy_or_procedure_id
       where cp.concern_id = c.id), '[]'::jsonb),
    'interventions', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'type', i.intervention_type, 'plan', i.plan,
                                          'targetOutcome', i.target_outcome, 'safeguards', i.safeguards,
                                          'startedAt', i.started_at, 'completedAt', i.completed_at, 'status', i.status,
                                          'outcome', i.outcome, 'responsibleName', public._person_name(i.responsible_user_id))
                       order by i.id desc)
        from public.concern_interventions i where i.concern_id = c.id), '[]'::jsonb),
    'referrals', coalesce((
      select jsonb_agg(public._referral_json(r) order by r.id desc) from public.concern_referrals r where r.concern_id = c.id), '[]'::jsonb),
    'coordination', coalesce((
      select jsonb_agg(public._coordination_json(x) order by x.id desc) from public.concern_coordination x where x.concern_id = c.id), '[]'::jsonb),
    'followUps', coalesce((
      select jsonb_agg(public._follow_up_json(f) || jsonb_build_object('ownerName', public._person_name(f.assigned_owner_id))
                       order by f.id desc)
        from public.concern_follow_ups f where f.concern_id = c.id), '[]'::jsonb),
    'closure', case when closure.id is not null then jsonb_build_object(
      'id', closure.id, 'closureReason', closure.closure_reason, 'caseOutcome', closure.case_outcome,
      'interventionDisposition', closure.intervention_disposition, 'referralDisposition', closure.referral_disposition,
      'followUpDisposition', closure.follow_up_disposition, 'residualRisk', closure.residual_risk,
      'studentSafeSummary', closure.student_safe_summary, 'closedAt', closure.closed_at,
      'closedByName', public._person_name(closure.closed_by)) end,
    'statusHistory', coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'oldStatus', h.old_status, 'newStatus', h.new_status,
                                          'changedBy', public._person_name(h.changed_by), 'timestamp', h.created_at)
                       order by h.created_at, h.id)
        from public.concern_status_history h where h.concern_id = c.id), '[]'::jsonb),
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.original_name, 'path', a.stored_name,
                                          'mimeType', a.mime_type, 'size', a.size, 'scanStatus', a.scan_status,
                                          'createdAt', a.created_at) order by a.id desc)
        from public.concern_attachments a where a.concern_id = c.id), '[]'::jsonb));
end;
$$;

-- saveConcernReport (PUT /:id/report, audited case_report_changed).
create function public.save_case_report(
  p_concern_id bigint, p_admin_notes text default null, p_findings text default null,
  p_recommendations text default null, p_closing_remarks text default null,
  p_follow_up_required boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  rep public.concern_reports;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);

  insert into public.concern_reports (concern_id, counselor_id, admin_notes, findings, recommendations, closing_remarks, follow_up_required)
  values (c.id, auth.uid(), nullif(p_admin_notes, ''), nullif(p_findings, ''), nullif(p_recommendations, ''),
          nullif(p_closing_remarks, ''), coalesce(p_follow_up_required, false))
  on conflict (concern_id) do update
     set admin_notes = excluded.admin_notes, findings = excluded.findings,
         recommendations = excluded.recommendations, closing_remarks = excluded.closing_remarks,
         follow_up_required = excluded.follow_up_required, updated_at = now()
  returning * into rep;

  if coalesce(p_follow_up_required, false) and not exists (
    select 1 from public.concern_follow_ups where concern_id = c.id and status in ('scheduled', 'due')
  ) then
    insert into public.concern_follow_ups
      (concern_id, assigned_owner_id, due_at, contact_type, status, legacy_requirement, student_visible, created_by)
    values (c.id, auth.uid(), null, 'Report checkbox follow-up requirement', 'scheduled', true, false, auth.uid());
  end if;

  perform public._audit_concern(c.id, 'case_report_changed', 'case_report', rep.id::text, null);
  return jsonb_build_object(
    'id', rep.id, 'concernId', rep.concern_id, 'counselorId', rep.counselor_id, 'adminNotes', rep.admin_notes,
    'findings', rep.findings, 'recommendations', rep.recommendations, 'closingRemarks', rep.closing_remarks,
    'followUpRequired', rep.follow_up_required, 'createdAt', rep.created_at, 'updatedAt', rep.updated_at);
end;
$$;

create function public.list_urgent_alerts(p_acknowledged text default 'all') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_case_manager();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', ua.id, 'concernId', ua.concern_id, 'alertType', ua.alert_type, 'recipientRole', ua.recipient_role,
      'triggeringIndicators', public._indicator_list(ua.triggering_indicators),
      'alertedAt', ua.alerted_at, 'acknowledgedAt', ua.acknowledged_at,
      'acknowledgedBy', case when ua.acknowledged_by is not null then jsonb_build_object(
        'id', ua.acknowledged_by, 'name', public._person_name(ua.acknowledged_by)) end,
      'initialAction', ua.initial_action,
      'concern', jsonb_build_object('title', c.title, 'status', c.status, 'studentName', public._person_name(c.user_id)))
      order by ua.alerted_at desc)
      from public.urgent_alerts ua join public.concerns c on c.id = ua.concern_id
     where ua.recipient_role = 'guidance_counselor'
       and (p_acknowledged is distinct from 'true' or ua.acknowledged_at is not null)
       and (p_acknowledged is distinct from 'false' or ua.acknowledged_at is null)), '[]'::jsonb);
end;
$$;

create function public.acknowledge_urgent_alert(p_alert_id bigint, p_initial_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_action text := btrim(coalesce(p_initial_action, ''));
  ua public.urgent_alerts;
begin
  perform public._require_case_manager();
  if p_alert_id is null or p_alert_id <= 0 then
    raise exception 'Invalid urgent alert.';
  end if;
  if v_action = '' or char_length(v_action) > 5000 then
    raise exception 'Record the initial action taken before acknowledging the alert.';
  end if;
  select * into ua from public.urgent_alerts where id = p_alert_id and recipient_role = 'guidance_counselor' for update;
  if not found then
    raise exception 'Urgent alert not found.' using errcode = 'P0002';
  end if;
  if ua.acknowledged_at is null then
    update public.urgent_alerts
       set acknowledged_by = auth.uid(), acknowledged_at = now(), initial_action = v_action, updated_at = now()
     where id = ua.id returning * into ua;
  end if;
  return jsonb_build_object('id', ua.id, 'concernId', ua.concern_id, 'acknowledged', true,
                            'acknowledgedAt', ua.acknowledged_at, 'acknowledgedBy', ua.acknowledged_by,
                            'initialAction', ua.initial_action);
end;
$$;

-- generateConcernReport (GET /report, audited case_export / overall_report).
create function public.generate_concern_report(
  p_start_date text default null, p_end_date text default null,
  p_status text default null, p_category text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_start date;
  v_end date;
  v_concerns jsonb;
  v_summary jsonb;
  v_rows public.concerns[];
begin
  perform public._require_case_manager();
  begin
    v_start := nullif(btrim(coalesce(p_start_date, '')), '')::date;
    v_end := nullif(btrim(coalesce(p_end_date, '')), '')::date;
  exception when others then
    raise exception 'Report dates are invalid.';
  end;

  select coalesce(array_agg(c), '{}') into v_rows from public.concerns c
    left join public.concern_categories cc on cc.id = c.category_id
   where (v_start is null or (c.created_at at time zone 'utc')::date >= v_start)
     and (v_end is null or (c.created_at at time zone 'utc')::date <= v_end)
     and (p_status is null or p_status not in ('pending', 'read', 'in_review', 'resolved', 'in_progress', 'deleted')
          or c.status::text = p_status)
     and (nullif(p_category, '') is null or cc.key = p_category
          or (c.category_id is null and c.category::text = case when p_category = 'general_legacy' then 'general' else p_category end));

  select coalesce(jsonb_agg(public._concern_json(r) || jsonb_build_object(
           'firstName', s.first_name, 'lastName', s.last_name, 'studentId', s.lrn,
           'student', jsonb_build_object('id', s.id, 'firstName', s.first_name, 'lastName', s.last_name, 'lrn', s.lrn),
           'involvedStudents', coalesce((
             select jsonb_agg(jsonb_build_object('id', p.id, 'firstName', p.first_name, 'lastName', p.last_name, 'lrn', p.lrn) order by i.id)
               from public.concern_involved_students i join public.profiles p on p.id = i.user_id
              where i.concern_id = r.id), '[]'::jsonb),
           'classifications', coalesce((
             select jsonb_agg(jsonb_build_object('key', sc.key, 'label', sc.label) order by sc.id)
               from public.concern_special_classifications csc
               join public.special_classifications sc on sc.id = csc.classification_id
              where csc.concern_id = r.id and csc.active), '[]'::jsonb))
         order by r.created_at desc, r.id desc), '[]'::jsonb)
    into v_concerns
    from unnest(v_rows) r join public.profiles s on s.id = r.user_id;

  select jsonb_build_object(
    'total', cardinality(v_rows),
    'byStatus', jsonb_build_object(
      'pending', (select count(*) from unnest(v_rows) where status = 'pending'),
      'read', (select count(*) from unnest(v_rows) where status = 'read'),
      'in_review', (select count(*) from unnest(v_rows) where status = 'in_review'),
      'resolved', (select count(*) from unnest(v_rows) where status = 'resolved')),
    'byStage', coalesce((select jsonb_object_agg(stage, n) from (
      select case when r.status = 'pending' and r.lifecycle_stage in ('submitted', 'triage') then 'submitted'
                  when r.lifecycle_stage = 'submitted' then 'triage'
                  else r.lifecycle_stage::text end as stage, count(*) as n
        from unnest(v_rows) r group by 1) t), '{}'::jsonb),
    'byCategory', coalesce((select jsonb_object_agg(k, n) from (
      select coalesce(cc.key, case when r.category = 'general' then 'general_legacy' else r.category::text end) as k, count(*) as n
        from unnest(v_rows) r left join public.concern_categories cc on cc.id = r.category_id group by 1) t), '{}'::jsonb))
    into v_summary;

  perform public._audit_concern(null, 'case_export', 'overall_report', null, null);
  return jsonb_build_object('generatedAt', now(), 'summary', v_summary, 'concerns', v_concerns);
end;
$$;

-- getFlaggedStudents
create function public.get_flagged_students(p_school_year_id bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  sy public.school_years;
begin
  perform public._require_case_manager();
  if p_school_year_id is not null then
    if p_school_year_id <= 0 then
      raise exception 'A valid school year is required.';
    end if;
    select * into sy from public.school_years where id = p_school_year_id;
  else
    select * into sy from public.school_years where status = 'active' limit 1;
  end if;
  if sy.id is null then
    raise exception 'School year not found.' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'schoolYear', jsonb_build_object('id', sy.id, 'label', sy.label, 'status', sy.status),
    'frequentReporters', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'firstName', t.first_name, 'lastName', t.last_name, 'lrn', t.lrn,
                                          'accountStatus', t.account_status, 'reportCount', t.n,
                                          'currentCount', t.cur, 'archivedCount', t.arch)
                       order by t.n desc, t.last_name, t.first_name)
        from (select p.id, p.first_name, p.last_name, p.lrn, p.account_status, count(distinct c.id) as n,
                     count(distinct c.id) filter (where c.status <> 'deleted') as cur,
                     count(distinct c.id) filter (where c.status = 'deleted') as arch
                from public.concerns c join public.profiles p on p.id = c.user_id
               where c.school_year_id = sy.id
               group by p.id having count(distinct c.id) >= 2) t), '[]'::jsonb),
    'frequentlyInvolved', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'firstName', t.first_name, 'lastName', t.last_name, 'lrn', t.lrn,
                                          'accountStatus', t.account_status, 'involvedCount', t.n,
                                          'currentCount', t.cur, 'archivedCount', t.arch)
                       order by t.n desc, t.last_name, t.first_name)
        from (select p.id, p.first_name, p.last_name, p.lrn, p.account_status, count(distinct c.id) as n,
                     count(distinct c.id) filter (where c.status <> 'deleted') as cur,
                     count(distinct c.id) filter (where c.status = 'deleted') as arch
                from public.concern_involved_students i
                join public.concerns c on c.id = i.concern_id
                join public.profiles p on p.id = i.user_id
               where c.school_year_id = sy.id
               group by p.id having count(distinct c.id) >= 2) t), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- Assignees, assessment, classifications, assignments
-- ---------------------------------------------------------------------------
create function public.list_assignable_users() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_case_manager();
  return jsonb_build_object('assignees', coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'firstName', first_name, 'lastName', last_name, 'role', role)
                     order by first_name, last_name)
      from public.profiles
     where role = 'guidance_counselor' and (id = auth.uid() or account_status = 'active')), '[]'::jsonb));
end;
$$;

create function public.list_special_classifications() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_case_manager();
  return jsonb_build_object('classifications', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', sc.id, 'key', sc.key, 'label', sc.label, 'description', sc.description,
      'policiesAndProcedures', coalesce((
        select jsonb_agg(jsonb_build_object('id', pp.id, 'key', pp.key, 'name', pp.name, 'type', pp.type,
                                            'referenceCode', pp.reference_code, 'studentShortText', pp.student_short_text,
                                            'internalDescription', pp.internal_description,
                                            'mappingType', m.mapping_type, 'displayOrder', m.display_order)
                         order by m.display_order)
          from public.classification_policy_mappings m
          join public.policies_and_procedures pp on pp.id = m.policy_or_procedure_id
         where m.classification_id = sc.id and pp.active), '[]'::jsonb))
      order by sc.id)
      from public.special_classifications sc where sc.active), '[]'::jsonb));
end;
$$;

create function public.get_assessment(p_concern_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  intake public.concern_intake_details;
  a public.concern_assessments;
begin
  perform public._require_case_manager();
  c := public._case_concern(p_concern_id);
  select * into intake from public.concern_intake_details where concern_id = c.id;
  select * into a from public.concern_assessments where concern_id = c.id;
  perform public._audit_concern(c.id, 'case_view', 'assessment', a.id::text, null);
  return jsonb_build_object(
    'assessment', public._assessment_json(a),
    'lifecycleStage', c.lifecycle_stage,
    'concernContext', jsonb_build_object(
      'category', c.category, 'title', c.title, 'description', c.description,
      'otherCategoryDetail', c.other_category_detail,
      'additionalInformation', intake.additional_information,
      'immediateActionRequired', coalesce(intake.immediate_action_required, false),
      'safetyResponses', jsonb_build_object(
        'immediateDanger', intake.immediate_danger_response, 'selfHarm', intake.self_harm_response,
        'violenceThreat', intake.violence_threat_response, 'suspectedAbuse', intake.suspected_abuse_response,
        'urgentHelp', intake.urgent_help_response, 'otherUrgentSafety', intake.other_urgent_safety_response)));
end;
$$;

create function public.save_assessment(
  p_concern_id bigint,
  p_severity text,
  p_severity_rationale text,
  p_immediate_safety_review_completed boolean,
  p_immediate_danger_indicators jsonb default '[]'::jsonb,
  p_assessment_summary text default null,
  p_confidentiality_level text default null,
  p_response_due_at text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_rationale text := btrim(coalesce(p_severity_rationale, ''));
  v_summary text := btrim(coalesce(p_assessment_summary, ''));
  v_indicators jsonb := coalesce(p_immediate_danger_indicators, '[]'::jsonb);
  v_due timestamptz;
  v_bad boolean;
  a public.concern_assessments;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);

  if p_severity is null or p_severity not in ('general', 'moderate', 'high_risk')
     or p_confidentiality_level is null or p_confidentiality_level not in ('standard', 'restricted', 'highly_restricted') then
    raise exception 'Select a valid severity and confidentiality level.';
  end if;
  if p_immediate_safety_review_completed is not true then
    raise exception 'Complete the immediate-safety review before saving the assessment.';
  end if;
  if v_rationale = '' or v_summary = '' or char_length(v_rationale) > 5000 or char_length(v_summary) > 10000 then
    raise exception 'Assessment summary and severity rationale are required.';
  end if;
  if jsonb_typeof(v_indicators) <> 'array' or exists (
    select 1 from jsonb_array_elements(v_indicators) e
     where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') > 120
  ) then
    raise exception 'Immediate-danger indicators are invalid.';
  end if;
  select ts, bad into v_due, v_bad from public._parse_time(p_response_due_at);
  if v_bad then
    raise exception 'Response deadline is invalid.';
  end if;
  if c.status = 'deleted' then
    raise exception 'Archived concerns cannot be assessed.';
  end if;
  if p_severity = 'high_risk' and (
    v_due is null or not exists (select 1 from public.concern_assignments where concern_id = c.id and ended_at is null)
  ) then
    raise exception 'High-Risk assessment requires an active authorized assignment and response deadline.';
  end if;

  insert into public.concern_assessments
    (concern_id, assessor_id, severity, severity_rationale, immediate_safety_review_completed,
     immediate_danger_indicators, assessment_summary, confidentiality_level, response_due_at, assessed_at)
  values (c.id, auth.uid(), p_severity::public.severity, v_rationale, true, v_indicators::text, v_summary,
          p_confidentiality_level::public.confidentiality_level, v_due, now())
  on conflict (concern_id) do update
     set assessor_id = excluded.assessor_id, severity = excluded.severity,
         severity_rationale = excluded.severity_rationale, immediate_safety_review_completed = true,
         immediate_danger_indicators = excluded.immediate_danger_indicators,
         assessment_summary = excluded.assessment_summary, confidentiality_level = excluded.confidentiality_level,
         response_due_at = excluded.response_due_at, assessed_at = now(), updated_at = now()
  returning * into a;

  update public.concerns set lifecycle_stage = 'assessed', updated_at = now()
   where id = c.id and lifecycle_stage in ('submitted', 'triage');

  perform public._audit_concern(c.id, 'assessment_changed', 'assessment', a.id::text,
    jsonb_build_object('severity', a.severity, 'confidentialityLevel', a.confidentiality_level));
  return jsonb_build_object('assessment', public._assessment_json(a), 'lifecycleStage', 'assessed');
end;
$$;

create function public._classifications_json(p_concern_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('classifications', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', csc.id, 'key', sc.key, 'label', sc.label, 'description', sc.description,
      'reason', csc.classification_reason, 'classifiedAt', csc.classified_at,
      'classifiedBy', public._person_name(csc.classified_by)) order by sc.id)
      from public.concern_special_classifications csc
      join public.special_classifications sc on sc.id = csc.classification_id
     where csc.concern_id = p_concern_id and csc.active), '[]'::jsonb));
$$;

create function public.get_classifications(p_concern_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.concerns;
begin
  perform public._require_case_manager();
  c := public._case_concern(p_concern_id);
  return public._classifications_json(c.id);
end;
$$;

-- p_classifications: [{"key": "bullying_case", "reason": "..."}]
create function public.save_classifications(p_concern_id bigint, p_classifications jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  item jsonb;
  wanted integer;
  matched integer;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  if p_classifications is null or jsonb_typeof(p_classifications) <> 'array' then
    raise exception 'Classifications must be an array.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_classifications) e
     where btrim(coalesce(e ->> 'key', '')) = '' or btrim(coalesce(e ->> 'reason', '')) = ''
        or char_length(btrim(e ->> 'reason')) > 5000
  ) then
    raise exception 'Each classification requires a reason.';
  end if;
  select count(*), count(distinct btrim(e ->> 'key')) into wanted, matched from jsonb_array_elements(p_classifications) e;
  if wanted <> matched then
    raise exception 'Duplicate classifications are not allowed.';
  end if;
  select count(*) into matched from public.special_classifications
   where active and key in (select btrim(e ->> 'key') from jsonb_array_elements(p_classifications) e);
  if matched <> wanted then
    raise exception 'One or more classifications are invalid.';
  end if;

  update public.concern_special_classifications set active = false, updated_at = now() where concern_id = c.id;
  for item in select value from jsonb_array_elements(p_classifications) loop
    insert into public.concern_special_classifications
      (concern_id, classification_id, classified_by, classification_reason, classified_at, active)
    select c.id, sc.id, auth.uid(), btrim(item ->> 'reason'), now(), true
      from public.special_classifications sc where sc.key = btrim(item ->> 'key')
    on conflict (concern_id, classification_id) do update
       set classified_by = excluded.classified_by, classification_reason = excluded.classification_reason,
           classified_at = now(), active = true, updated_at = now();
  end loop;

  perform public._audit_concern(c.id, 'classification_changed', 'classification', null,
    jsonb_build_object('count', wanted));
  return public._classifications_json(c.id);
end;
$$;

create function public.get_assignments(p_concern_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.concerns;
begin
  perform public._require_case_manager();
  c := public._case_concern(p_concern_id);
  return jsonb_build_object('assignments', coalesce((
    select jsonb_agg(public._assignment_json(a) order by a.assigned_at desc, a.id desc)
      from public.concern_assignments a where a.concern_id = c.id), '[]'::jsonb));
end;
$$;

create function public.create_assignment(p_concern_id bigint, p_assigned_user_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_reason text := btrim(coalesce(p_reason, ''));
  a public.concern_assignments;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  if p_assigned_user_id is null or v_reason = '' or char_length(v_reason) > 5000 then
    raise exception 'Select an authorized assignee and record the assignment reason.';
  end if;
  if c.status = 'deleted' then
    raise exception 'Archived concerns cannot be assigned.';
  end if;
  if not public._is_counselor(p_assigned_user_id) then
    raise exception 'The selected user is not an authorized case assignee.';
  end if;

  update public.concern_assignments
     set ended_at = now(), end_reason = 'Reassigned by authorized guidance personnel', updated_at = now()
   where concern_id = c.id and ended_at is null;
  insert into public.concern_assignments (concern_id, assigned_user_id, assigned_role, assigned_by, reason)
  values (c.id, p_assigned_user_id, 'guidance_counselor', auth.uid(), v_reason)
  returning * into a;
  update public.concerns set lifecycle_stage = 'triage', updated_at = now()
   where id = c.id and lifecycle_stage = 'submitted';

  perform public._audit_concern(c.id, 'assignment_created', 'assignment', a.id::text,
    jsonb_build_object('assignedUserId', a.assigned_user_id));
  return jsonb_build_object('assignment', public._assignment_json(a));
end;
$$;

create function public.end_assignment(p_concern_id bigint, p_assignment_id bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_reason text := btrim(coalesce(p_reason, ''));
  ended_id bigint;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  if v_reason = '' or char_length(v_reason) > 5000 then
    raise exception 'An end reason is required.';
  end if;
  update public.concern_assignments set ended_at = now(), end_reason = v_reason, updated_at = now()
   where id = p_assignment_id and concern_id = c.id and ended_at is null
  returning id into ended_id;
  if ended_id is null then
    raise exception 'Active assignment not found.' using errcode = 'P0002';
  end if;
  perform public._audit_concern(c.id, 'assignment_ended', 'assignment', ended_id::text, null);
  return jsonb_build_object('message', 'Assignment ended.');
end;
$$;

-- ---------------------------------------------------------------------------
-- Procedures (procedureController)
-- ---------------------------------------------------------------------------
create function public._procedure_workspace(p_concern_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with c as (select * from public.concerns where id = p_concern_id),
  suggestions as (
    select distinct on (pp.id) pp.id, s.source, s.mapping_type
      from (
        select m.policy_or_procedure_id as pid, 'category_suggestion' as source, m.mapping_type, 1 as ord
          from public.category_policy_mappings m, c where m.category_id = c.category_id
        union all
        select m.policy_or_procedure_id, 'classification_suggestion', m.mapping_type, 2
          from public.concern_special_classifications csc
          join public.classification_policy_mappings m on m.classification_id = csc.classification_id
         where csc.concern_id = p_concern_id and csc.active
      ) s
      join public.policies_and_procedures pp on pp.id = s.pid and pp.active
     order by pp.id, s.ord
  ),
  merged as (
    select coalesce(cp.policy_or_procedure_id, sg.id) as pid,
           coalesce(cp.source::text, sg.source) as source,
           sg.mapping_type as suggestion_type,
           coalesce(cp.decision::text, 'suggested') as decision,
           cp.decision_reason, cp.decided_by, cp.decided_at
      from suggestions sg
      full join (select * from public.concern_procedures where concern_id = p_concern_id) cp
        on cp.policy_or_procedure_id = sg.id
  )
  select jsonb_build_object(
    'procedures', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pp.id, 'key', pp.key, 'name', pp.name, 'type', pp.type, 'referenceCode', pp.reference_code,
        'internalDescription', pp.internal_description, 'source', m.source, 'suggestionType', m.suggestion_type,
        'decision', m.decision, 'decisionReason', m.decision_reason, 'decidedBy', m.decided_by,
        'decidedAt', m.decided_at) order by pp.name)
        from merged m join public.policies_and_procedures pp on pp.id = m.pid), '[]'::jsonb),
    'availableProcedures', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'key', key, 'name', name, 'type', type,
                                          'referenceCode', reference_code, 'internalDescription', internal_description)
                       order by type, name)
        from public.policies_and_procedures where active), '[]'::jsonb));
$$;

create function public.get_procedures(p_concern_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.concerns;
begin
  perform public._require_case_manager();
  c := public._case_concern(p_concern_id);
  return public._procedure_workspace(c.id);
end;
$$;

create function public.save_procedure_decision(
  p_concern_id bigint, p_procedure_key text, p_decision text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_key text := btrim(coalesce(p_procedure_key, ''));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_procedure_id bigint;
  v_source text;
  missing integer;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  if v_key = '' or p_decision is null or p_decision not in ('confirmed', 'removed', 'completed') or char_length(v_reason) > 5000 then
    raise exception 'Select a valid procedure decision.';
  end if;
  select id into v_procedure_id from public.policies_and_procedures where key = v_key and active;
  if v_procedure_id is null then
    raise exception 'Procedure not found.';
  end if;
  if p_decision = 'completed' then
    select count(*) into missing
      from public.procedure_checkpoint_templates pct
      left join public.concern_procedure_checkpoints cpc
        on cpc.template_id = pct.id and cpc.concern_id = c.id and cpc.completed
     where pct.policy_or_procedure_id = v_procedure_id and pct.required_for_closure and cpc.id is null;
    if missing > 0 then
      raise exception 'Complete all required procedure checkpoints before marking this procedure completed.';
    end if;
  end if;

  v_source := case
    when exists (select 1 from public.category_policy_mappings
                  where category_id = c.category_id and policy_or_procedure_id = v_procedure_id) then 'category_suggestion'
    when exists (select 1 from public.concern_special_classifications csc
                   join public.classification_policy_mappings m on m.classification_id = csc.classification_id
                  where csc.concern_id = c.id and csc.active and m.policy_or_procedure_id = v_procedure_id) then 'classification_suggestion'
    else 'manual' end;
  if ((v_source <> 'manual' and p_decision = 'removed') or v_source = 'manual') and v_reason = '' then
    raise exception 'A reason is required when removing a suggestion or adding a manual procedure.';
  end if;

  insert into public.concern_procedures
    (concern_id, policy_or_procedure_id, source, decision, decision_reason, decided_by, decided_at)
  values (c.id, v_procedure_id, v_source::public.procedure_source, p_decision::public.procedure_decision,
          nullif(v_reason, ''), auth.uid(), now())
  on conflict (concern_id, policy_or_procedure_id) do update
     set source = excluded.source, decision = excluded.decision, decision_reason = excluded.decision_reason,
         decided_by = excluded.decided_by, decided_at = now(), updated_at = now();

  perform public._audit_concern(c.id, 'procedure_changed', 'procedure', v_procedure_id::text,
    jsonb_build_object('procedureKey', v_key, 'decision', p_decision));
  return public._procedure_workspace(c.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Interventions, referrals, coordination
-- ---------------------------------------------------------------------------
create function public.get_interventions(p_concern_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_case_manager();
  return jsonb_build_object('interventions', coalesce((
    select jsonb_agg(public._intervention_json(i) order by i.created_at desc, i.id desc)
      from public.concern_interventions i where i.concern_id = p_concern_id), '[]'::jsonb));
end;
$$;

create function public.create_intervention(
  p_concern_id bigint, p_intervention_type text, p_plan text, p_responsible_user_id uuid,
  p_target_outcome text, p_safeguards text default null, p_status text default 'planned',
  p_outcome text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_type text := btrim(coalesce(p_intervention_type, ''));
  v_plan text := btrim(coalesce(p_plan, ''));
  v_target text := btrim(coalesce(p_target_outcome, ''));
  v_status text := coalesce(nullif(btrim(coalesce(p_status, '')), ''), 'planned');
  v_outcome text := nullif(btrim(coalesce(p_outcome, '')), '');
  i public.concern_interventions;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  if v_type = '' or v_plan = '' or v_target = '' or p_responsible_user_id is null
     or v_status not in ('planned', 'in_progress', 'completed', 'cancelled') then
    raise exception 'Intervention type, plan, responsible counselor, target outcome, and valid status are required.';
  end if;
  if v_status = 'completed' and v_outcome is null then
    raise exception 'Record the intervention outcome before completion.';
  end if;
  if c.status = 'deleted' then
    raise exception 'Archived concerns cannot receive interventions.';
  end if;
  if not public._is_counselor(p_responsible_user_id) then
    raise exception 'Select an authorized responsible counselor.';
  end if;

  insert into public.concern_interventions
    (concern_id, intervention_type, plan, responsible_user_id, target_outcome, safeguards,
     started_at, completed_at, status, outcome, created_by)
  values (c.id, v_type, v_plan, p_responsible_user_id, v_target, nullif(btrim(coalesce(p_safeguards, '')), ''),
          case when v_status in ('in_progress', 'completed') then now() end,
          case when v_status = 'completed' then now() end,
          v_status::public.intervention_status, v_outcome, auth.uid())
  returning * into i;
  if v_status in ('in_progress', 'completed') then
    update public.concerns set lifecycle_stage = 'active_intervention', updated_at = now()
     where id = c.id and lifecycle_stage <> 'closed';
  end if;

  perform public._audit_concern(c.id, 'intervention_created', 'intervention', i.id::text,
    jsonb_build_object('status', i.status));
  return jsonb_build_object('intervention', public._intervention_json(i));
end;
$$;

create function public.update_intervention(
  p_concern_id bigint, p_intervention_id bigint, p_status text, p_outcome text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_outcome text := nullif(btrim(coalesce(p_outcome, '')), '');
  i public.concern_interventions;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  if p_status is null or p_status not in ('planned', 'in_progress', 'completed', 'cancelled') then
    raise exception 'A valid intervention status is required.';
  end if;
  if p_status = 'completed' and v_outcome is null then
    raise exception 'Record the intervention outcome before completion.';
  end if;
  update public.concern_interventions
     set status = p_status::public.intervention_status, outcome = v_outcome,
         started_at = case when p_status in ('in_progress', 'completed') then coalesce(started_at, now()) else started_at end,
         completed_at = case when p_status = 'completed' then now() end,
         updated_at = now()
   where id = p_intervention_id and concern_id = c.id
  returning * into i;
  if i.id is null then
    raise exception 'Intervention not found.' using errcode = 'P0002';
  end if;
  if p_status in ('in_progress', 'completed') then
    update public.concerns set lifecycle_stage = 'active_intervention', updated_at = now()
     where id = c.id and lifecycle_stage <> 'closed';
  end if;
  perform public._audit_concern(c.id, 'intervention_changed', 'intervention', i.id::text,
    jsonb_build_object('status', i.status));
  return jsonb_build_object('intervention', public._intervention_json(i));
end;
$$;

create function public.get_referrals(p_concern_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_case_manager();
  return jsonb_build_object('referrals', coalesce((
    select jsonb_agg(public._referral_json(r) || jsonb_build_object('statusHistory', coalesce((
             select jsonb_agg(jsonb_build_object('id', h.id, 'oldStatus', h.old_status, 'newStatus', h.new_status,
                                                 'changeReason', h.change_reason,
                                                 'changedByName', public._person_name(h.changed_by),
                                                 'changedAt', h.changed_at) order by h.changed_at, h.id)
               from public.concern_referral_status_history h where h.referral_id = r.id), '[]'::jsonb))
           order by r.created_at desc, r.id desc)
      from public.concern_referrals r where r.concern_id = p_concern_id), '[]'::jsonb));
end;
$$;

create function public.create_referral(
  p_concern_id bigint, p_destination_type text, p_destination_name text, p_urgency text, p_reason text,
  p_information_disclosed text, p_authority_or_consent_note text, p_next_action text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_name text := btrim(coalesce(p_destination_name, ''));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_info text := btrim(coalesce(p_information_disclosed, ''));
  v_authority text := btrim(coalesce(p_authority_or_consent_note, ''));
  r public.concern_referrals;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  if p_destination_type is null
     or p_destination_type not in ('internal', 'external_school', 'health_service', 'emergency_service', 'government_agency', 'community_support', 'other')
     or v_name = '' or p_urgency is null or p_urgency not in ('routine', 'priority', 'urgent', 'emergency')
     or v_reason = '' or v_info = '' or v_authority = '' then
    raise exception 'Destination, urgency, reason, disclosed information, and authority/consent note are required.';
  end if;
  if c.status = 'deleted' then
    raise exception 'Archived concerns cannot receive referrals.';
  end if;
  insert into public.concern_referrals
    (concern_id, destination_type, destination_name, urgency, reason, information_disclosed,
     authority_or_consent_note, referred_by, status, next_action)
  values (c.id, p_destination_type::public.referral_destination, v_name, p_urgency::public.referral_urgency,
          v_reason, v_info, v_authority, auth.uid(), 'planned', nullif(btrim(coalesce(p_next_action, '')), ''))
  returning * into r;
  insert into public.concern_referral_status_history (referral_id, old_status, new_status, change_reason, changed_by)
  values (r.id, null, 'planned', 'Referral plan created.', auth.uid());

  perform public._audit_concern(c.id, 'referral_created', 'referral', r.id::text,
    jsonb_build_object('destinationType', r.destination_type, 'urgency', r.urgency));
  return jsonb_build_object('referral', public._referral_json(r));
end;
$$;

create function public.update_referral(
  p_concern_id bigint, p_referral_id bigint, p_status text, p_change_reason text,
  p_outcome text default null, p_next_action text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_reason text := btrim(coalesce(p_change_reason, ''));
  v_outcome text := nullif(btrim(coalesce(p_outcome, '')), '');
  r public.concern_referrals;
  allowed text[];
  old_status public.referral_status;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  if p_status is null or p_status not in ('planned', 'sent', 'accepted', 'declined', 'completed', 'cancelled') or v_reason = '' then
    raise exception 'A valid status and change reason are required.';
  end if;
  select * into r from public.concern_referrals where id = p_referral_id and concern_id = c.id for update;
  if not found then
    raise exception 'Referral not found.' using errcode = 'P0002';
  end if;
  if r.status::text = p_status then
    raise exception 'Referral already has that status.';
  end if;
  allowed := case r.status
    when 'planned' then array['sent', 'cancelled']
    when 'sent' then array['accepted', 'declined', 'cancelled']
    when 'accepted' then array['completed', 'cancelled']
    when 'declined' then array['sent', 'cancelled']
    else array[]::text[] end;
  if not p_status = any (allowed) then
    raise exception 'Referral cannot move from % to %.', r.status, p_status;
  end if;
  if p_status = 'completed' and v_outcome is null then
    raise exception 'Record the referral outcome before completion.';
  end if;

  old_status := r.status;
  update public.concern_referrals
     set status = p_status::public.referral_status, outcome = v_outcome,
         next_action = nullif(btrim(coalesce(p_next_action, '')), ''),
         referred_at = case when p_status = 'sent' then coalesce(referred_at, now()) else referred_at end,
         handoff_at = case when p_status = 'sent' then coalesce(handoff_at, now()) else handoff_at end,
         accepted_at = case when p_status = 'accepted' then coalesce(accepted_at, now()) else accepted_at end,
         updated_at = now()
   where id = r.id returning * into r;
  insert into public.concern_referral_status_history (referral_id, old_status, new_status, change_reason, changed_by)
  values (r.id, old_status, r.status, v_reason, auth.uid());
  if p_status in ('sent', 'accepted') then
    update public.concerns set lifecycle_stage = 'referred', updated_at = now()
     where id = c.id and lifecycle_stage <> 'closed';
  end if;

  perform public._audit_concern(c.id, 'referral_changed', 'referral', r.id::text,
    jsonb_build_object('fromStatus', old_status, 'toStatus', r.status));
  return jsonb_build_object('referral', public._referral_json(r));
end;
$$;

create function public.get_coordination(p_concern_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_case_manager();
  return jsonb_build_object('coordination', coalesce((
    select jsonb_agg(public._coordination_json(x) order by x.created_at desc, x.id desc)
      from public.concern_coordination x where x.concern_id = p_concern_id), '[]'::jsonb));
end;
$$;

create function public.create_coordination(
  p_concern_id bigint, p_coordination_type text, p_person_contacted text, p_contact_method text,
  p_reason text, p_information_disclosed text, p_authority_or_consent_note text,
  p_delivery_status text default 'pending', p_outcome text default null, p_agreed_action text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_person text := btrim(coalesce(p_person_contacted, ''));
  v_method text := btrim(coalesce(p_contact_method, ''));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_info text := btrim(coalesce(p_information_disclosed, ''));
  v_authority text := btrim(coalesce(p_authority_or_consent_note, ''));
  v_delivery text := coalesce(nullif(btrim(coalesce(p_delivery_status, '')), ''), 'pending');
  x public.concern_coordination;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  if p_coordination_type is null or p_coordination_type not in ('parent', 'guardian', 'adviser', 'school_head', 'other')
     or v_person = '' or v_method = '' or v_reason = '' or v_info = '' or v_authority = ''
     or v_delivery not in ('pending', 'sent', 'delivered', 'failed', 'not_applicable') then
    raise exception 'Coordination type, person, method, reason, disclosed information, authority, and delivery status are required.';
  end if;
  if c.status = 'deleted' then
    raise exception 'Archived concerns cannot receive coordination records.';
  end if;
  insert into public.concern_coordination
    (concern_id, coordination_type, person_contacted, contact_method, reason, information_disclosed,
     authority_or_consent_note, authorized_by, coordinated_by, coordinated_at, delivery_status, outcome, agreed_action)
  values (c.id, p_coordination_type::public.coordination_type, v_person, v_method, v_reason, v_info, v_authority,
          auth.uid(), auth.uid(), case when v_delivery = 'pending' then null else now() end,
          v_delivery::public.delivery_status, nullif(btrim(coalesce(p_outcome, '')), ''),
          nullif(btrim(coalesce(p_agreed_action, '')), ''))
  returning * into x;
  perform public._audit_concern(c.id, 'coordination_created', 'coordination', x.id::text,
    jsonb_build_object('coordinationType', x.coordination_type, 'deliveryStatus', x.delivery_status));
  return jsonb_build_object('coordination', public._coordination_json(x));
end;
$$;

create function public.update_coordination(
  p_concern_id bigint, p_coordination_id bigint, p_delivery_status text,
  p_outcome text default null, p_agreed_action text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  x public.concern_coordination;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  if p_delivery_status is null or p_delivery_status not in ('pending', 'sent', 'delivered', 'failed', 'not_applicable') then
    raise exception 'A valid delivery status is required.';
  end if;
  update public.concern_coordination
     set delivery_status = p_delivery_status::public.delivery_status,
         outcome = nullif(btrim(coalesce(p_outcome, '')), ''),
         agreed_action = nullif(btrim(coalesce(p_agreed_action, '')), ''),
         coordinated_at = case when p_delivery_status <> 'pending' then coalesce(coordinated_at, now()) else coordinated_at end,
         delivery_error = null, updated_at = now()
   where id = p_coordination_id and concern_id = c.id
  returning * into x;
  if x.id is null then
    raise exception 'Coordination record not found.' using errcode = 'P0002';
  end if;
  perform public._audit_concern(c.id, 'coordination_changed', 'coordination', x.id::text,
    jsonb_build_object('deliveryStatus', x.delivery_status));
  return jsonb_build_object('coordination', public._coordination_json(x));
end;
$$;

-- ---------------------------------------------------------------------------
-- Follow-ups (followUpController)
-- ---------------------------------------------------------------------------
create function public.get_case_follow_ups(p_concern_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.concerns;
begin
  perform public._require_case_manager();
  c := public._case_concern(p_concern_id);
  return jsonb_build_object('followUps', coalesce((
    select jsonb_agg(public._follow_up_json(f) order by f.created_at, f.id)
      from public.concern_follow_ups f where f.concern_id = c.id), '[]'::jsonb));
end;
$$;

create function public.create_follow_up(
  p_concern_id bigint, p_assigned_owner_id uuid, p_due_at text, p_contact_type text, p_next_action text,
  p_student_visible boolean default false, p_student_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_due timestamptz;
  v_bad boolean;
  v_contact text := btrim(coalesce(p_contact_type, ''));
  v_next text := btrim(coalesce(p_next_action, ''));
  v_visible boolean := coalesce(p_student_visible, false);
  v_note text := nullif(btrim(coalesce(p_student_note, '')), '');
  f public.concern_follow_ups;
  v_key text;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  select ts, bad into v_due, v_bad from public._parse_time(p_due_at);
  if p_assigned_owner_id is null or v_due is null or v_bad or v_contact = '' or v_next = '' then
    raise exception 'Owner, valid due date, contact type, and next action are required.';
  end if;
  if v_visible and v_note is null then
    raise exception 'Add a student-safe appointment note when sharing the follow-up.';
  end if;
  if c.status = 'deleted' then
    raise exception 'Archived concerns cannot receive follow-ups.';
  end if;
  if not public._is_counselor(p_assigned_owner_id) then
    raise exception 'Select an authorized follow-up owner.';
  end if;

  insert into public.concern_follow_ups
    (concern_id, assigned_owner_id, due_at, contact_type, next_action, status, student_visible, student_note, created_by)
  values (c.id, p_assigned_owner_id, v_due, v_contact, v_next, 'scheduled', v_visible, v_note, auth.uid())
  returning * into f;
  v_key := format('followup:%s:scheduled', f.id);
  perform public._follow_up_event(f.id, 'scheduled', v_key, 'Follow-up scheduled.', auth.uid(), p_assigned_owner_id);
  perform public._notify_concern(p_assigned_owner_id, c.id, 'A follow-up has been assigned to you.', 'info');
  perform public._follow_up_notified(v_key);
  if v_visible then
    perform public._notify_concern(c.user_id, c.id,
      'A Guidance Office follow-up has been scheduled. Open your concern for the approved appointment details.', 'info');
  end if;
  update public.concerns set lifecycle_stage = 'follow_up', updated_at = now()
   where id = c.id and lifecycle_stage <> 'closed';

  perform public._audit_concern(c.id, 'follow_up_created', 'follow_up', f.id::text,
    jsonb_build_object('studentVisible', v_visible));
  return jsonb_build_object('followUp', public._follow_up_json(f));
end;
$$;

create function public.update_follow_up(
  p_concern_id bigint, p_follow_up_id bigint, p_assigned_owner_id uuid, p_due_at text,
  p_status text, p_reason text, p_contact_type text default null, p_next_action text default null,
  p_student_visible boolean default false, p_student_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_due timestamptz;
  v_bad boolean;
  v_status text := coalesce(nullif(btrim(coalesce(p_status, '')), ''), 'scheduled');
  v_reason text := btrim(coalesce(p_reason, ''));
  v_visible boolean := coalesce(p_student_visible, false);
  v_note text := nullif(btrim(coalesce(p_student_note, '')), '');
  f public.concern_follow_ups;
  time_changed boolean;
  v_event text;
  v_key text;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  select ts, bad into v_due, v_bad from public._parse_time(p_due_at);
  if p_assigned_owner_id is null or v_due is null or v_bad
     or v_status not in ('scheduled', 'cancelled', 'missed') or v_reason = '' then
    raise exception 'Owner, valid due date, status, and change reason are required.';
  end if;
  select * into f from public.concern_follow_ups where id = p_follow_up_id and concern_id = c.id for update;
  if not found then
    raise exception 'Follow-up not found.' using errcode = 'P0002';
  end if;
  if f.status not in ('scheduled', 'due') then
    raise exception 'Completed, missed, or cancelled follow-ups cannot be rescheduled.';
  end if;
  if not public._is_counselor(p_assigned_owner_id) then
    raise exception 'Select an authorized follow-up owner.';
  end if;
  if v_visible and v_note is null then
    raise exception 'Add a student-safe appointment note when sharing the follow-up.';
  end if;

  -- A new appointment time needs a fresh confirmation from the student.
  time_changed := f.due_at is null or abs(extract(epoch from (f.due_at - v_due))) >= 1;
  update public.concern_follow_ups
     set assigned_owner_id = p_assigned_owner_id, due_at = v_due,
         contact_type = coalesce(nullif(btrim(coalesce(p_contact_type, '')), ''), contact_type),
         next_action = coalesce(nullif(btrim(coalesce(p_next_action, '')), ''), next_action),
         status = v_status::public.follow_up_status, legacy_requirement = false,
         student_visible = v_visible, student_note = v_note,
         student_response = case when time_changed then null else student_response end,
         student_response_note = case when time_changed then null else student_response_note end,
         student_responded_at = case when time_changed then null else student_responded_at end,
         updated_at = now()
   where id = f.id returning * into f;

  v_event := case when v_status = 'scheduled' then 'rescheduled' else v_status end;
  v_key := format('followup:%s:%s:%s', f.id, v_event, (extract(epoch from clock_timestamp()) * 1000)::bigint);
  perform public._follow_up_event(f.id, v_event, v_key, v_reason, auth.uid(), p_assigned_owner_id);
  perform public._notify_concern(p_assigned_owner_id, c.id,
    case when v_status = 'scheduled' then 'An assigned follow-up has been rescheduled.'
         else format('An assigned follow-up was marked %s.', v_status) end, 'info');
  perform public._follow_up_notified(v_key);
  if v_visible and v_status = 'scheduled' then
    perform public._notify_concern(c.user_id, c.id,
      'A Guidance Office follow-up appointment has been updated. Open your concern for approved details.', 'info');
  end if;
  if v_status = 'scheduled' then
    update public.concerns set lifecycle_stage = 'follow_up', updated_at = now()
     where id = c.id and lifecycle_stage <> 'closed';
  end if;

  perform public._audit_concern(c.id, 'follow_up_changed', 'follow_up', f.id::text,
    jsonb_build_object('status', v_status, 'timeChanged', time_changed));
  return jsonb_build_object('followUp', public._follow_up_json(f));
end;
$$;

create function public.complete_follow_up(
  p_concern_id bigint, p_follow_up_id bigint, p_progress_outcome text, p_remaining_risk text,
  p_next_action text, p_next_follow_up_at text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_progress text := btrim(coalesce(p_progress_outcome, ''));
  v_risk text := btrim(coalesce(p_remaining_risk, ''));
  v_next text := btrim(coalesce(p_next_action, ''));
  v_next_at timestamptz;
  v_bad boolean;
  f public.concern_follow_ups;
  nxt public.concern_follow_ups;
  v_key text;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  select ts, bad into v_next_at, v_bad from public._parse_time(p_next_follow_up_at);
  if v_progress = '' or v_risk = '' or v_next = '' or v_bad then
    raise exception 'Outcome, remaining risk, and next action are required.';
  end if;
  select * into f from public.concern_follow_ups where id = p_follow_up_id and concern_id = c.id for update;
  if not found then
    raise exception 'Follow-up not found.' using errcode = 'P0002';
  end if;
  if f.status not in ('scheduled', 'due') then
    raise exception 'Only an active follow-up can be completed.';
  end if;

  update public.concern_follow_ups
     set status = 'completed', completed_at = now(), progress_outcome = v_progress, remaining_risk = v_risk,
         next_action = v_next, next_follow_up_at = v_next_at, updated_at = now()
   where id = f.id returning * into f;
  perform public._follow_up_event(f.id, 'completed', format('followup:%s:completed', f.id),
    'Outcome and remaining risk recorded.', auth.uid(), null);

  if v_next_at is not null then
    insert into public.concern_follow_ups
      (concern_id, assigned_owner_id, due_at, contact_type, next_action, status, student_visible, student_note, created_by)
    values (c.id, f.assigned_owner_id, v_next_at, f.contact_type, v_next, 'scheduled', f.student_visible, f.student_note, auth.uid())
    returning * into nxt;
    v_key := format('followup:%s:scheduled', nxt.id);
    perform public._follow_up_event(nxt.id, 'scheduled', v_key, format('Created from completed follow-up %s.', f.id),
      auth.uid(), f.assigned_owner_id);
    if f.assigned_owner_id is not null then
      perform public._notify_concern(f.assigned_owner_id, c.id,
        'A next follow-up has been assigned after completion of the previous follow-up.', 'info');
    end if;
    perform public._follow_up_notified(v_key);
  end if;
  update public.concerns set lifecycle_stage = 'follow_up', updated_at = now()
   where id = c.id and lifecycle_stage <> 'closed';
  if f.student_visible then
    perform public._notify_concern(c.user_id, c.id,
      case when v_next_at is not null
        then 'A Guidance Office follow-up was completed and another approved appointment was scheduled.'
        else 'A Guidance Office follow-up was completed.' end, 'info');
  end if;

  perform public._audit_concern(c.id, 'follow_up_completed', 'follow_up', f.id::text,
    jsonb_build_object('nextFollowUpId', nxt.id));
  return jsonb_build_object('followUp', public._follow_up_json(f), 'nextFollowUpId', nxt.id);
end;
$$;

-- getMyFollowUps (GET /api/follow-ups/my). Opening the queue also runs the
-- due/overdue reminders for the listed follow-ups, like Express did.
create function public.get_my_follow_up_queue(p_queue text default 'all') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v_queue text := coalesce(nullif(btrim(coalesce(p_queue, '')), ''), 'all');
  fid bigint;
  items jsonb;
begin
  perform public._require_case_manager();
  for fid in
    select id from public.concern_follow_ups
     where (assigned_owner_id = me or (legacy_requirement and assigned_owner_id is null))
       and status not in ('completed', 'cancelled')
  loop
    perform public._process_follow_up_reminder(fid);
  end loop;

  select coalesce(jsonb_agg(public._follow_up_json(f) order by f.due_at is null desc, f.due_at, f.id), '[]'::jsonb)
    into items
    from public.concern_follow_ups f
   where (f.assigned_owner_id = me or (f.legacy_requirement and f.assigned_owner_id is null))
     and f.status not in ('completed', 'cancelled');

  return jsonb_build_object(
    'followUps', coalesce((
      select jsonb_agg(i order by ord) from jsonb_array_elements(items) with ordinality t(i, ord)
       where v_queue in ('all', 'mine')
          or (v_queue = 'high_risk' and i ->> 'severity' = 'high_risk')
          or (v_queue = 'legacy' and i ->> 'dueState' = 'legacy_unscheduled')
          or (v_queue = 'today' and i ->> 'dueState' = 'due_today')
          or (v_queue not in ('high_risk', 'legacy', 'today') and i ->> 'dueState' = v_queue)), '[]'::jsonb),
    'counts', jsonb_build_object(
      'due_today', (select count(*) from jsonb_array_elements(items) i where i ->> 'dueState' = 'due_today'),
      'due_soon', (select count(*) from jsonb_array_elements(items) i where i ->> 'dueState' = 'due_soon'),
      'overdue', (select count(*) from jsonb_array_elements(items) i where i ->> 'dueState' = 'overdue'),
      'high_risk', (select count(*) from jsonb_array_elements(items) i where i ->> 'severity' = 'high_risk'),
      'legacy_unscheduled', (select count(*) from jsonb_array_elements(items) i where i ->> 'dueState' = 'legacy_unscheduled'))
      || coalesce((select jsonb_object_agg(k, n) from (
           select i ->> 'dueState' as k, count(*) as n from jsonb_array_elements(items) i
            where i ->> 'dueState' not in ('due_today', 'due_soon', 'overdue', 'legacy_unscheduled')
            group by 1) t), '{}'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- Messages (messageController), for students and counselors
-- ---------------------------------------------------------------------------
create function public.get_concern_messages(p_concern_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  is_student boolean;
  c public.concerns;
  last_id bigint;
begin
  if not public.is_role('student', 'guidance_counselor') then
    raise exception 'You are not allowed to perform this action.' using errcode = '42501';
  end if;
  is_student := public.my_role() = 'student';
  c := public._case_concern(p_concern_id);
  if not public.can_view_concern(c.id) then
    raise exception 'You are not allowed to access this concern.' using errcode = '42501';
  end if;

  select max(id) into last_id from public.concern_messages
   where concern_id = c.id and (not is_student or not is_internal);
  if last_id is not null then
    -- Opening the thread marks everything currently visible as read.
    insert into public.concern_message_reads (concern_id, user_id, last_read_message_id)
    values (c.id, me, last_id)
    on conflict (concern_id, user_id) do update
       set last_read_message_id = greatest(public.concern_message_reads.last_read_message_id, excluded.last_read_message_id),
           updated_at = now();
  end if;

  return jsonb_build_object(
    'messages', coalesce((
      select jsonb_agg(public._message_json(m, me) order by m.created_at, m.id)
        from public.concern_messages m
       where m.concern_id = c.id and (not is_student or not m.is_internal)), '[]'::jsonb),
    'canReply', not (c.record_state = 'archived' or c.status = 'deleted' or c.lifecycle_stage in ('closed', 'withdrawn')));
end;
$$;

-- p_files: files already uploaded to concern-attachments/<concern id>/, as
-- [{"path", "originalName", "mime", "size"}]. The message and its files are
-- saved together.
create function public.post_concern_message(
  p_concern_id bigint, p_body text, p_internal boolean default false, p_files jsonb default '[]'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  is_counselor boolean;
  v_body text := btrim(coalesce(p_body, ''));
  v_files jsonb := coalesce(p_files, '[]'::jsonb);
  v_internal boolean;
  c public.concerns;
  m public.concern_messages;
  f jsonb;
  up record;
  counselor uuid;
begin
  if not public.is_role('student', 'guidance_counselor') then
    raise exception 'You are not allowed to perform this action.' using errcode = '42501';
  end if;
  is_counselor := public.my_role() = 'guidance_counselor';
  v_internal := is_counselor and coalesce(p_internal, false);
  if jsonb_typeof(v_files) <> 'array' then
    raise exception 'Attachments must be JPG, JPEG, PNG, PDF, DOC, or DOCX files with a matching file type.';
  end if;

  if v_body = '' then
    raise exception 'Write a message before sending.';
  end if;
  if char_length(v_body) > 5000 then
    raise exception 'Messages must not exceed 5000 characters.';
  end if;
  if jsonb_array_length(v_files) > 5 then
    raise exception 'A maximum of 5 attachments is allowed per message.';
  end if;
  if v_internal and jsonb_array_length(v_files) > 0 then
    raise exception 'Internal notes cannot include attachments.';
  end if;

  c := public._case_concern(p_concern_id);
  if not public.can_view_concern(c.id) then
    raise exception 'You are not allowed to access this concern.' using errcode = '42501';
  end if;
  if c.record_state = 'archived' or c.status = 'deleted' or c.lifecycle_stage in ('closed', 'withdrawn') then
    raise exception 'This concern is closed or archived. Contact the Guidance Office if you need further help.';
  end if;

  insert into public.concern_messages (concern_id, sender_id, sender_role, body, is_internal)
  values (c.id, me, public.my_role()::text, v_body, v_internal)
  returning * into m;

  for f in select value from jsonb_array_elements(v_files) loop
    select * into up from public._checked_upload(c.id, f);
    insert into public.concern_attachments (concern_id, message_id, original_name, stored_name, mime_type, size)
    values (c.id, m.id, up.v_name, up.v_path, up.v_mime, up.v_size);
  end loop;

  if not is_counselor then
    for counselor in select id from public.profiles where role = 'guidance_counselor' loop
      perform public._notify_concern(counselor, c.id, format('New student message on "%s".', c.title), 'info');
    end loop;
  elsif not v_internal then
    perform public._notify_concern(c.user_id, c.id, 'The Guidance Office sent you a message about your concern.', 'info');
  end if;

  perform public._audit_concern(c.id, 'message_posted', 'message', m.id::text,
    jsonb_build_object('internal', v_internal, 'attachments', jsonb_array_length(v_files)));
  return jsonb_build_object('message', public._message_json(m, me));
end;
$$;

-- ---------------------------------------------------------------------------
-- Closure, reopening, withdrawal decisions, records archive
-- (caseDispositionController)
-- ---------------------------------------------------------------------------
create function public.get_case_disposition(p_concern_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.concerns;
begin
  perform public._require_case_manager();
  c := public._case_concern(p_concern_id);
  return jsonb_build_object(
    'lifecycleStage', c.lifecycle_stage, 'recordState', c.record_state,
    'archivedAt', c.archived_at, 'archiveReason', c.archive_reason,
    'legacyResolutionReviewRequired', c.legacy_resolution_review_required,
    'closures', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'closureReason', x.closure_reason, 'caseOutcome', x.case_outcome,
        'interventionDisposition', x.intervention_disposition, 'referralDisposition', x.referral_disposition,
        'followUpDisposition', x.follow_up_disposition, 'residualRisk', x.residual_risk,
        'studentSafeSummary', x.student_safe_summary, 'closedBy', x.closed_by,
        'closedByName', public._person_name(x.closed_by), 'closedAt', x.closed_at)
        order by x.closed_at desc, x.id desc)
        from public.concern_closures x where x.concern_id = c.id), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'eligible', r.eligible,
                                          'checklist', r.checklist_snapshot::jsonb,
                                          'reviewedBy', r.reviewed_by, 'reviewedAt', r.reviewed_at)
                       order by r.reviewed_at desc, r.id desc)
        from public.concern_closure_reviews r where r.concern_id = c.id), '[]'::jsonb),
    'reopenings', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'reason', r.reason, 'fromStage', r.from_stage,
                                          'targetStage', r.target_stage, 'reopenedBy', r.reopened_by,
                                          'reopenedAt', r.reopened_at) order by r.reopened_at desc, r.id desc)
        from public.concern_reopenings r where r.concern_id = c.id), '[]'::jsonb),
    -- Express sent these rows as they came from the database (snake_case).
    'withdrawalRequests', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'reason', w.reason, 'decision', w.decision,
                                          'requested_at', w.requested_at, 'decided_at', w.decided_at,
                                          'decision_note', w.decision_note, 'student_decision_note', w.student_decision_note,
                                          'continuing_school_action', w.continuing_school_action)
                       order by w.requested_at desc, w.id desc)
        from public.concern_withdrawal_requests w where w.concern_id = c.id), '[]'::jsonb),
    'archiveEvents', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'action', e.action, 'reason', e.reason,
                                          'actedBy', e.acted_by, 'actedAt', e.acted_at) order by e.acted_at desc, e.id desc)
        from public.concern_archive_events e where e.concern_id = c.id), '[]'::jsonb));
end;
$$;

create function public.review_closure(p_concern_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  checklist jsonb;
  review_id bigint;
begin
  perform public._require_case_manager();
  c := public._case_concern(p_concern_id);
  if c.record_state = 'archived' then
    raise exception 'Unarchive the record before closure review.';
  end if;
  if c.lifecycle_stage in ('closed', 'withdrawn') then
    raise exception 'This case already has a final lifecycle disposition.';
  end if;
  checklist := public._closure_checklist(c.id);
  insert into public.concern_closure_reviews (concern_id, eligible, checklist_snapshot, reviewed_by)
  values (c.id, (checklist ->> 'eligible')::boolean, checklist::text, auth.uid())
  returning id into review_id;
  if (checklist ->> 'eligible')::boolean then
    update public.concerns set lifecycle_stage = 'closure_review', updated_at = now() where id = c.id;
  end if;
  perform public._audit_concern(c.id, 'closure_reviewed', 'closure_review', review_id::text,
    jsonb_build_object('eligible', (checklist ->> 'eligible')::boolean));
  return jsonb_build_object('reviewId', review_id) || checklist;
end;
$$;

create function public.close_concern(
  p_concern_id bigint, p_closure_reason text, p_case_outcome text, p_intervention_disposition text,
  p_referral_disposition text, p_follow_up_disposition text, p_residual_risk text,
  p_student_safe_summary text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  fields text[] := array[
    btrim(coalesce(p_closure_reason, '')), btrim(coalesce(p_case_outcome, '')),
    btrim(coalesce(p_intervention_disposition, '')), btrim(coalesce(p_referral_disposition, '')),
    btrim(coalesce(p_follow_up_disposition, '')), btrim(coalesce(p_residual_risk, '')),
    btrim(coalesce(p_student_safe_summary, ''))];
  last_eligible boolean;
  closure_id bigint;
begin
  perform public._require_case_manager();
  if '' = any (fields) then
    raise exception 'All closure disposition and student-safe summary fields are required.';
  end if;
  select * into c from public.concerns where id = p_concern_id for update;
  if not found then
    raise exception 'Concern not found.' using errcode = 'P0002';
  end if;
  if c.record_state = 'archived' then
    raise exception 'Archived records cannot be closed.';
  end if;
  if c.lifecycle_stage = 'closed' then
    raise exception 'Case is already closed.';
  end if;
  if c.lifecycle_stage <> 'closure_review' then
    raise exception 'Run a fresh eligible closure review before closing the case.';
  end if;
  select eligible into last_eligible from public.concern_closure_reviews
   where concern_id = c.id order by reviewed_at desc, id desc limit 1;
  if not coalesce(last_eligible, false) or not (public._closure_checklist(c.id) ->> 'eligible')::boolean then
    raise exception 'Complete an eligible closure review before closing the case.';
  end if;

  insert into public.concern_closures
    (concern_id, closure_reason, case_outcome, intervention_disposition, referral_disposition,
     follow_up_disposition, residual_risk, student_safe_summary, closed_by)
  values (c.id, fields[1], fields[2], fields[3], fields[4], fields[5], fields[6], fields[7], auth.uid())
  returning id into closure_id;
  update public.concerns
     set lifecycle_stage = 'closed', status = 'resolved', legacy_resolution_review_required = false, updated_at = now()
   where id = c.id;
  if c.status <> 'resolved' then
    insert into public.concern_status_history (concern_id, changed_by, old_status, new_status)
    values (c.id, auth.uid(), c.status, 'resolved');
  end if;
  perform public._notify_concern(c.user_id, c.id,
    'Your case has been closed. Open the concern to view the Guidance Office closing summary.');

  perform public._audit_concern(c.id, 'case_closed', 'closure', closure_id::text, null);
  return jsonb_build_object('closureId', closure_id, 'lifecycleStage', 'closed');
end;
$$;

create function public.reopen_concern(p_concern_id bigint, p_reason text, p_target_stage text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_reason text := btrim(coalesce(p_reason, ''));
  reopening_id bigint;
begin
  perform public._require_case_manager();
  if v_reason = '' or p_target_stage is null or p_target_stage not in ('assessed', 'active_intervention', 'follow_up') then
    raise exception 'A reopening reason and approved active stage are required.';
  end if;
  select * into c from public.concerns where id = p_concern_id for update;
  if not found then
    raise exception 'Concern not found.' using errcode = 'P0002';
  end if;
  if c.record_state = 'archived' then
    raise exception 'Unarchive the record before reopening.';
  end if;
  if c.lifecycle_stage not in ('closed', 'withdrawn') then
    raise exception 'Only closed or withdrawn cases can be reopened.';
  end if;

  insert into public.concern_reopenings (concern_id, reason, from_stage, target_stage, reopened_by)
  values (c.id, v_reason, c.lifecycle_stage::text, p_target_stage, auth.uid())
  returning id into reopening_id;
  update public.concerns
     set lifecycle_stage = p_target_stage::public.lifecycle_stage, status = 'in_review',
         legacy_resolution_review_required = false, updated_at = now()
   where id = c.id;
  if c.status <> 'in_review' then
    insert into public.concern_status_history (concern_id, changed_by, old_status, new_status)
    values (c.id, auth.uid(), c.status, 'in_review');
  end if;
  perform public._notify_concern(c.user_id, c.id, 'Your case has been reopened for further Guidance Office action.');

  perform public._audit_concern(c.id, 'case_reopened', 'reopening', reopening_id::text,
    jsonb_build_object('fromStage', c.lifecycle_stage, 'targetStage', p_target_stage));
  return jsonb_build_object('lifecycleStage', p_target_stage, 'status', 'in_review');
end;
$$;

create function public.decide_withdrawal(
  p_concern_id bigint, p_request_id bigint, p_decision text, p_decision_note text,
  p_student_decision_note text, p_continuing_school_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_note text := btrim(coalesce(p_decision_note, ''));
  v_student_note text := btrim(coalesce(p_student_decision_note, ''));
  v_continuing text := btrim(coalesce(p_continuing_school_action, ''));
  w public.concern_withdrawal_requests;
  c public.concerns;
begin
  perform public._require_case_manager();
  if p_decision is null or p_decision not in ('approved', 'rejected') or v_note = '' or v_student_note = '' or v_continuing = '' then
    raise exception 'Decision, internal note, student-safe note, and continuing-school-action disposition are required.';
  end if;
  select * into w from public.concern_withdrawal_requests where id = p_request_id and concern_id = p_concern_id for update;
  if not found then
    raise exception 'Withdrawal request not found.' using errcode = 'P0002';
  end if;
  select * into c from public.concerns where id = w.concern_id for update;
  if w.decision <> 'pending' then
    raise exception 'Withdrawal request was already decided.';
  end if;

  update public.concern_withdrawal_requests
     set decision = p_decision::public.withdrawal_decision, decided_by = auth.uid(), decided_at = now(),
         decision_note = v_note, student_decision_note = v_student_note,
         continuing_school_action = v_continuing, updated_at = now()
   where id = w.id;
  if p_decision = 'approved' then
    update public.concerns set lifecycle_stage = 'withdrawn', status = 'resolved', updated_at = now() where id = c.id;
    if c.status <> 'resolved' then
      insert into public.concern_status_history (concern_id, changed_by, old_status, new_status)
      values (c.id, auth.uid(), c.status, 'resolved');
    end if;
  end if;
  perform public._notify_concern(c.user_id, c.id,
    format('Your withdrawal request was %s. Open the concern to view the decision note.', p_decision));

  perform public._audit_concern(c.id, 'withdrawal_decided', 'withdrawal', w.id::text,
    jsonb_build_object('requestId', w.id, 'decision', p_decision));
  return jsonb_build_object('id', w.id, 'decision', p_decision,
    'lifecycleStage', case when p_decision = 'approved' then 'withdrawn' else c.lifecycle_stage::text end);
end;
$$;

create function public.archive_concern(p_concern_id bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  c public.concerns;
  event_id bigint;
begin
  perform public._require_case_manager();
  if v_reason = '' then
    raise exception 'An archive reason is required.';
  end if;
  select * into c from public.concerns where id = p_concern_id for update;
  if not found then
    raise exception 'Concern not found.' using errcode = 'P0002';
  end if;
  if c.record_state = 'archived' then
    raise exception 'Concern is already archived.';
  end if;
  if c.legacy_resolution_review_required then
    raise exception 'Legacy resolved case must be reopened and completed through controlled closure before archival.';
  end if;
  if c.lifecycle_stage not in ('closed', 'withdrawn') then
    raise exception 'Only closed or withdrawn cases may enter the records archive.';
  end if;
  update public.concerns
     set record_state = 'archived', archived_at = now(), archived_by = auth.uid(), archive_reason = v_reason, updated_at = now()
   where id = c.id;
  insert into public.concern_archive_events (concern_id, action, reason, acted_by)
  values (c.id, 'archived', v_reason, auth.uid()) returning id into event_id;
  perform public._audit_concern(c.id, 'record_archived', 'archive', event_id::text, null);
  return jsonb_build_object('message', 'Closed case moved to the records archive.', 'recordState', 'archived');
end;
$$;

create function public.unarchive_concern(p_concern_id bigint, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Returned to active records by authorized guidance personnel.');
  c public.concerns;
  restored public.concern_status;
  prior public.concern_status;
  event_id bigint;
begin
  perform public._require_case_manager();
  select * into c from public.concerns where id = p_concern_id for update;
  if not found or c.record_state <> 'archived' then
    raise exception 'Archived concern not found.' using errcode = 'P0002';
  end if;
  restored := c.status;
  if restored = 'deleted' then
    select old_status into prior from public.concern_status_history
     where concern_id = c.id and new_status = 'deleted' order by created_at desc, id desc limit 1;
    restored := case when prior in ('pending', 'read', 'in_review', 'resolved') then prior else 'in_review' end;
  end if;
  update public.concerns
     set record_state = 'active', archived_at = null, archived_by = null, archive_reason = null,
         status = restored, updated_at = now()
   where id = c.id;
  insert into public.concern_archive_events (concern_id, action, reason, acted_by)
  values (c.id, 'unarchived', v_reason, auth.uid()) returning id into event_id;
  perform public._audit_concern(c.id, 'record_unarchived', 'archive', event_id::text, null);
  return jsonb_build_object('message', 'Concern returned from the records archive.', 'recordState', 'active', 'status', restored);
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname = any (array[
         '_require_case_manager', '_case_concern', '_require_mutable_concern', '_person_name', '_is_counselor',
         '_parse_time', '_indicator_list', '_checked_upload', '_case_concern_json', '_assessment_json',
         '_assignment_json', '_intervention_json', '_referral_json', '_coordination_json', '_follow_up_json',
         '_follow_up_event', '_follow_up_notified', '_process_follow_up_reminder', '_message_json',
         '_closure_checklist', '_classifications_json', '_procedure_workspace'])
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;

  for f in
    select p.oid::regprocedure from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname = any (array[
         'list_case_queue', 'update_concern_status', 'get_case_report', 'save_case_report',
         'list_urgent_alerts', 'acknowledge_urgent_alert', 'generate_concern_report', 'get_flagged_students',
         'list_assignable_users', 'list_special_classifications', 'get_assessment', 'save_assessment',
         'get_classifications', 'save_classifications', 'get_assignments', 'create_assignment', 'end_assignment',
         'get_procedures', 'save_procedure_decision', 'get_interventions', 'create_intervention',
         'update_intervention', 'get_referrals', 'create_referral', 'update_referral', 'get_coordination',
         'create_coordination', 'update_coordination', 'get_case_follow_ups', 'create_follow_up',
         'update_follow_up', 'complete_follow_up', 'get_my_follow_up_queue', 'get_concern_messages',
         'post_concern_message', 'get_case_disposition', 'review_closure', 'close_concern', 'reopen_concern',
         'decide_withdrawal', 'archive_concern', 'unarchive_concern'])
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
