-- Slice 3: students submit concerns and view their own.
--
-- Ports these Express handlers (server/controllers, server/services):
--   createConcern + safetyGateService     -> submit_concern()
--   createConcern file upload (Multer)    -> record_concern_attachments()
--   getConcerns (student branch)          -> list_my_concerns()
--   getConcernReport, getConcernFollowUps,
--   getCaseDisposition (student branch)   -> get_my_concern_detail()
--   downloadConcernAttachment             -> open_concern_attachment()
--   requestWithdrawal                     -> request_concern_withdrawal()
--   respondToFollowUp                     -> respond_to_follow_up()
--   searchStudents                        -> search_students()
--
-- Messages, checks and their order follow Express. Where Express audited a
-- route (auditJson / writeAuditEvent) the function writes one audit_events row.
-- Counselor email alerts (counselorAlertService) are not sent here: they move
-- to an Edge Function in slice 6. Live SSE pushes become Realtime in slice 5;
-- the notification rows are written now.

-- ---------------------------------------------------------------------------
-- Internal helpers (not callable from the app)
-- ---------------------------------------------------------------------------

-- One audit row tied to a concern, for the current caller.
create function public._audit_concern(
  p_concern_id bigint, p_event_type text, p_entity_type text, p_entity_id text, p_metadata jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_events (actor_id, concern_id, event_type, entity_type, entity_id, safe_metadata)
  values (auth.uid(), p_concern_id, p_event_type, p_entity_type, p_entity_id, p_metadata);
$$;

-- A notification about a concern (Express inserted these inline).
create function public._notify_concern(
  p_user_id uuid, p_concern_id bigint, p_message text,
  p_type public.notification_type default 'status_update', p_urgent_alert_id bigint default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, concern_id, urgent_alert_id, message, type)
  values (p_user_id, p_concern_id, p_urgent_alert_id, p_message, p_type);
$$;

-- Same account-status rules and messages as createConcern. Express also let
-- counselors submit; here only students may (see README, slice 3 notes).
create function public._require_concern_submitter() returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if not found or me.role <> 'student' then
    raise exception 'You are not allowed to perform this action.' using errcode = '42501';
  end if;
  -- Express treated 'rejected' like 'pending_revalidation'.
  if me.account_status in ('pending_revalidation', 'rejected') then
    raise exception 'Your account requires enrollment revalidation before submitting concerns.' using errcode = '42501';
  end if;
  if me.account_status = 'inactive' then
    raise exception 'Inactive students cannot submit concerns.' using errcode = '42501';
  end if;
  if me.account_status = 'graduated' then
    raise exception 'Graduated students cannot submit new concerns.' using errcode = '42501';
  end if;
  if me.account_status <> 'active' then
    raise exception 'You cannot submit concerns while your account is not active.' using errcode = '42501';
  end if;
end;
$$;

-- calculateDueState in server/services/followUpReminderService.js (UTC days).
create function public._follow_up_due_state(f public.concern_follow_ups) returns text
language sql stable set search_path = '' as $$
  select case
    when f.legacy_requirement and f.due_at is null then 'legacy_unscheduled'
    when f.status in ('completed', 'cancelled', 'missed') then f.status::text
    when f.due_at is null then 'unscheduled'
    when f.due_at < now() then 'overdue'
    when f.due_at < (date_trunc('day', now() at time zone 'utc') + interval '1 day') at time zone 'utc' then 'due_today'
    when f.due_at <= now() + interval '7 days' then 'due_soon'
    else 'scheduled'
  end;
$$;

-- The student-safe follow-up shape (map(row, true) in followUpController).
create function public._student_follow_up_json(f public.concern_follow_ups) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', f.id, 'concernId', f.concern_id, 'dueAt', f.due_at, 'completedAt', f.completed_at,
    'contactType', f.contact_type, 'status', f.status, 'dueState', public._follow_up_due_state(f),
    'studentVisible', f.student_visible, 'studentNote', f.student_note,
    'studentResponse', f.student_response, 'studentResponseNote', f.student_response_note,
    'studentRespondedAt', f.student_responded_at);
$$;

-- buildConcernResponse in concernController (the fields a student list needs).
create function public._concern_json(c public.concerns) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id,
    'title', c.title,
    'description', c.description,
    'category', coalesce(cc.key, case when c.category = 'general' then 'general_legacy' else c.category::text end),
    'categoryLabel', cc.label,
    'categoryGroup', case when cc.group_key is not null
      then jsonb_build_object('key', cc.group_key, 'label', cc.group_label) end,
    'otherCategoryDetail', c.other_category_detail,
    'status', c.status,
    'lifecycleStage', c.lifecycle_stage,
    'recordState', c.record_state,
    'archivedAt', c.archived_at,
    'archiveReason', c.archive_reason,
    'legacyResolutionReviewRequired', c.legacy_resolution_review_required,
    'createdAt', c.created_at,
    'updatedAt', c.updated_at,
    'schoolYear', case when c.school_year_id is not null
      then jsonb_build_object('id', c.school_year_id, 'label', sy.label) end,
    'userId', c.user_id)
  from (select 1) one
  left join public.concern_categories cc on cc.id = c.category_id
  left join public.school_years sy on sy.id = c.school_year_id;
$$;

-- Express attachment rules (CONCERN_FILE_TYPES in server/routes/concernRoutes.js).
create function public._concern_file_type_ok(p_original_name text, p_mime text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_mime = any (case lower(substring(p_original_name from '(\.[^.]*)$'))
    when '.jpg' then array['image/jpeg']
    when '.jpeg' then array['image/jpeg']
    when '.png' then array['image/png']
    when '.pdf' then array['application/pdf']
    when '.doc' then array['application/msword']
    when '.docx' then array['application/vnd.openxmlformats-officedocument.wordprocessingml.document']
  end), false);
$$;

revoke execute on function
  public._audit_concern(bigint, text, text, text, jsonb),
  public._notify_concern(uuid, bigint, text, public.notification_type, bigint),
  public._require_concern_submitter(),
  public._follow_up_due_state(public.concern_follow_ups),
  public._student_follow_up_json(public.concern_follow_ups),
  public._concern_json(public.concerns),
  public._concern_file_type_ok(text, text)
from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- submit_concern: concern + intake + involved students + status history +
-- auto-assignment + urgent alert + counselor notifications, in one transaction.
-- ---------------------------------------------------------------------------
-- p_incident_occurred_at is text so a bad value gets the Express message
-- instead of a cast error. Send an ISO timestamp with a time zone.
-- p_safety_responses: {"immediateDanger": "no", ...} (all six keys).
-- p_involved_persons: [{"userId": "<uuid>", "role": "witness"}, ...] or [].
create function public.submit_concern(
  p_title text,
  p_description text,
  p_category text,
  p_other_category_detail text default null,
  p_incident_occurred_at text default null,
  p_incident_location text default null,
  p_additional_information text default null,
  p_safety_responses jsonb default null,
  p_involved_persons jsonb default '[]'::jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  questions text[] := array['immediateDanger', 'selfHarm', 'violenceThreat', 'suspectedAbuse', 'urgentHelp', 'otherUrgentSafety'];
  q text;
  answer text;
  answers text[] := array[]::text[];
  indicators text[] := array[]::text[];
  urgent boolean;
  entry jsonb;
  person_id uuid;
  person_role text;
  persons jsonb := '{}'::jsonb;   -- userId -> role, last one wins like the Express Map
  person_order uuid[] := array[]::uuid[];
  v_title text := btrim(coalesce(p_title, ''));
  v_description text := btrim(coalesce(p_description, ''));
  v_category text := btrim(coalesce(p_category, ''));
  v_other text := btrim(coalesce(p_other_category_detail, ''));
  v_location text := btrim(coalesce(p_incident_location, ''));
  v_additional text := btrim(coalesce(p_additional_information, ''));
  v_occurred timestamptz;
  cat public.concern_categories;
  v_school_year bigint;
  new_concern public.concerns;
  counselor_ids uuid[];
  alert_id bigint;
  notif_msg text;
  result jsonb;
begin
  perform public._require_concern_submitter();

  -- Involved persons
  if p_involved_persons is not null and p_involved_persons <> 'null'::jsonb then
    if jsonb_typeof(p_involved_persons) <> 'array' then
      raise exception 'The involved-person selection or role is invalid.';
    end if;
    for entry in select value from jsonb_array_elements(p_involved_persons) loop
      begin
        if jsonb_typeof(entry) = 'object' then
          person_id := (entry ->> 'userId')::uuid;
          person_role := coalesce(entry ->> 'role', 'other');
        else
          person_id := (entry #>> '{}')::uuid;
          person_role := 'other';
        end if;
      exception when others then
        raise exception 'The involved-person selection or role is invalid.';
      end;
      if person_id is null or person_role not in ('affected_student', 'alleged_respondent', 'witness', 'other') then
        raise exception 'The involved-person selection or role is invalid.';
      end if;
      if not persons ? person_id::text then
        person_order := person_order || person_id;
      end if;
      persons := persons || jsonb_build_object(person_id::text, person_role);
    end loop;
    if persons ? me::text then
      raise exception 'You cannot add yourself as an involved student.';
    end if;
  end if;

  if v_title = '' or v_description = '' or v_category = '' then
    raise exception 'Title, description, and category are required.';
  end if;

  -- Safety gate (parseSafetyResponses)
  if p_safety_responses is null or jsonb_typeof(p_safety_responses) <> 'object' then
    raise exception 'Complete all immediate-safety questions before submitting.';
  end if;
  foreach q in array questions loop
    answer := btrim(coalesce(p_safety_responses ->> q, ''));
    if answer not in ('yes', 'no', 'unsure', 'prefer_to_explain') then
      raise exception 'Complete all immediate-safety questions using one of the available answers.';
    end if;
    answers := answers || answer;
    if answer = 'yes' then
      indicators := indicators || q;
    end if;
  end loop;
  urgent := cardinality(indicators) > 0;

  if nullif(btrim(coalesce(p_incident_occurred_at, '')), '') is not null then
    begin
      v_occurred := p_incident_occurred_at::timestamptz;
    exception when others then
      raise exception 'Incident date and time must be valid and cannot be in the future.';
    end;
    if v_occurred > now() + interval '5 minutes' then
      raise exception 'Incident date and time must be valid and cannot be in the future.';
    end if;
  end if;
  if char_length(v_location) > 255 or char_length(v_additional) > 5000 then
    raise exception 'Incident details exceed the allowed length.';
  end if;

  select * into cat from public.concern_categories where key = v_category and active;
  if not found then
    raise exception 'Select a valid active concern category.';
  end if;
  if cat.requires_other_detail and v_other = '' then
    raise exception 'Please describe the type of concern when selecting Other.';
  end if;

  select id into v_school_year from public.school_years where status = 'active' limit 1;

  if exists (
    select 1 from public.concerns
     where user_id = me and title = v_title and status in ('pending', 'read', 'in_review')
  ) then
    raise exception 'You already submitted this concern. Please wait for the counselor to respond or update the existing concern.';
  end if;

  if cardinality(person_order) > 0 and exists (
    select 1 from unnest(person_order) as pid
     where not exists (
       select 1 from public.profiles p
        where p.id = pid and p.role = 'student' and p.account_status = 'active')
  ) then
    raise exception 'One or more involved students are unavailable or no longer active. Remove them and try again.';
  end if;

  insert into public.concerns (
    user_id, school_year_id, title, description, category, category_id, other_category_detail, status
  ) values (
    me, v_school_year, v_title, v_description, cat.key::public.concern_category_key, cat.id,
    nullif(v_other, ''), 'pending'
  ) returning * into new_concern;

  insert into public.concern_intake_details (
    concern_id, incident_occurred_at, incident_location, additional_information,
    immediate_danger_response, self_harm_response, violence_threat_response,
    suspected_abuse_response, urgent_help_response, other_urgent_safety_response,
    immediate_action_required, safety_gate_triggered_at
  ) values (
    new_concern.id, v_occurred, nullif(v_location, ''), nullif(v_additional, ''),
    answers[1]::public.safety_response, answers[2]::public.safety_response,
    answers[3]::public.safety_response, answers[4]::public.safety_response,
    answers[5]::public.safety_response, answers[6]::public.safety_response,
    urgent, case when urgent then now() end
  );

  insert into public.concern_status_history (concern_id, changed_by, old_status, new_status)
  values (new_concern.id, me, null, 'pending');

  insert into public.concern_involved_students (concern_id, user_id, submitted_role)
  select new_concern.id, pid, (persons ->> pid::text)::public.person_role
    from unnest(person_order) with ordinality as t(pid, ord)
   order by ord
  on conflict (concern_id, user_id) do nothing;

  select coalesce(array_agg(id order by created_at, id), array[]::uuid[]) into counselor_ids
    from public.profiles
   where role = 'guidance_counselor' and account_status = 'active';

  if cardinality(counselor_ids) = 1 then
    insert into public.concern_assignments (concern_id, assigned_user_id, assigned_role, assigned_by, reason)
    values (new_concern.id, counselor_ids[1], 'guidance_counselor', counselor_ids[1],
            'Automatically assigned to the only active guidance counselor.');
    update public.concerns set lifecycle_stage = 'triage', updated_at = now()
     where id = new_concern.id and lifecycle_stage = 'submitted';
  end if;

  if urgent then
    insert into public.urgent_alerts (concern_id, alert_type, recipient_role, triggering_indicators)
    values (new_concern.id, 'safety_gate', 'guidance_counselor', to_jsonb(indicators)::text)
    returning id into alert_id;
  end if;

  notif_msg := case when urgent
    then 'Urgent safety alert: A new concern requires immediate authorized review.'
    else 'A new student concern is ready for authorized review.' end;
  insert into public.notifications (user_id, concern_id, urgent_alert_id, message, type)
  select cid, new_concern.id, alert_id, notif_msg, 'info' from unnest(counselor_ids) as cid;

  -- The response is the concern as it was before auto-assignment, like Express.
  result := public._concern_json(new_concern) || jsonb_build_object(
    'immediateActionRequired', urgent,
    'safetyGateTriggeredAt', (select safety_gate_triggered_at from public.concern_intake_details where concern_id = new_concern.id),
    'urgentAlert', case when urgent
      then jsonb_build_object('id', alert_id, 'acknowledged', false, 'acknowledgedAt', null) end);
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- record_concern_attachments: after the browser has uploaded the files to
-- concern-attachments/<concern id>/..., record them. Same type and size rules
-- as the Express upload; the stored object's own size and type win over what
-- the browser reports.
-- p_files: [{"path": "12/....jpg", "originalName": "photo.jpg", "mime": "image/jpeg", "size": 123}]
-- ---------------------------------------------------------------------------
create function public.record_concern_attachments(p_concern_id bigint, p_files jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  f jsonb;
  v_path text;
  v_name text;
  v_mime text;
  v_size bigint;
  obj_meta jsonb;
  existing integer;
  saved jsonb := '[]'::jsonb;
  row_id bigint;
  row_created timestamptz;
begin
  select * into c from public.concerns where id = p_concern_id;
  if not found then
    raise exception 'Concern not found.' using errcode = 'P0002';
  end if;
  if c.user_id is distinct from auth.uid() then
    raise exception 'You are not allowed to access this concern.' using errcode = '42501';
  end if;
  perform public._require_concern_submitter();
  if c.record_state = 'archived' or c.lifecycle_stage in ('closed', 'withdrawn') then
    raise exception 'Attachments can only be added to an open concern.';
  end if;

  if p_files is null or jsonb_typeof(p_files) <> 'array' then
    raise exception 'Attachments must be JPG, JPEG, PNG, PDF, DOC, or DOCX files with a matching file type.';
  end if;
  select count(*) into existing from public.concern_attachments
   where concern_id = c.id and message_id is null;
  if existing + jsonb_array_length(p_files) > 10 then
    raise exception 'A maximum of 10 attachments is allowed.';
  end if;

  for f in select value from jsonb_array_elements(p_files) loop
    v_path := f ->> 'path';
    v_name := btrim(coalesce(f ->> 'originalName', ''));
    if v_path is null or storage.foldername(v_path) is distinct from array[c.id::text] then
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
    if exists (select 1 from public.concern_attachments where concern_id = c.id and stored_name = v_path) then
      raise exception 'This attachment was already recorded.';
    end if;

    insert into public.concern_attachments (concern_id, original_name, stored_name, mime_type, size)
    values (c.id, v_name, v_path, v_mime, v_size)
    returning id, created_at into row_id, row_created;
    saved := saved || jsonb_build_object(
      'id', row_id, 'name', v_name, 'path', v_path, 'mimeType', v_mime, 'size', v_size,
      'scanStatus', 'not_scanned', 'createdAt', row_created);
  end loop;
  return saved;
end;
$$;

-- ---------------------------------------------------------------------------
-- list_my_concerns: the student's own concern list (getConcerns, student
-- branch). Archived history stays visible unless filtered.
-- ---------------------------------------------------------------------------
create function public.list_my_concerns(
  p_status text default null,
  p_lifecycle_stage text default null,
  p_archive_state text default null,
  p_category text default null,
  p_sort_by text default 'created_at',
  p_sort_order text default 'DESC'
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  sort_col text := case when p_sort_by in ('created_at', 'updated_at', 'status', 'category') then p_sort_by else 'created_at' end;
  descending boolean := upper(coalesce(p_sort_order, 'DESC')) <> 'ASC';
  v_out jsonb;
begin
  if not public.can_use_system() then
    raise exception 'You are not allowed to perform this action.' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(public._concern_json(c) || jsonb_build_object('unreadMessages', coalesce(u.unread, 0))
           order by
             case when descending then null else case sort_col
               when 'created_at' then to_char(c.created_at at time zone 'utc', 'YYYYMMDDHH24MISSUS')
               when 'updated_at' then to_char(c.updated_at at time zone 'utc', 'YYYYMMDDHH24MISSUS')
               when 'status' then lpad(array_position(enum_range(null::public.concern_status), c.status)::text, 3, '0')
               else c.category::text end end asc,
             case when not descending then null else case sort_col
               when 'created_at' then to_char(c.created_at at time zone 'utc', 'YYYYMMDDHH24MISSUS')
               when 'updated_at' then to_char(c.updated_at at time zone 'utc', 'YYYYMMDDHH24MISSUS')
               when 'status' then lpad(array_position(enum_range(null::public.concern_status), c.status)::text, 3, '0')
               else c.category::text end end desc,
             c.id desc), '[]'::jsonb)
    into v_out
    from public.concerns c
    left join public.concern_categories cc on cc.id = c.category_id
    left join lateral (
      select count(*) as unread
        from public.concern_messages m
        left join public.concern_message_reads r on r.concern_id = m.concern_id and r.user_id = me
       where m.concern_id = c.id and m.sender_role <> 'student' and not m.is_internal
         and m.id > coalesce(r.last_read_message_id, 0)
    ) u on true
   where c.user_id = me
     and (p_archive_state is null or p_archive_state not in ('active', 'archived') or c.record_state::text = p_archive_state)
     and (p_status is null or p_status = 'deleted' or p_status not in ('pending', 'read', 'in_review', 'resolved', 'in_progress')
          or (p_status = 'in_progress' and c.status in ('read', 'in_review'))
          or c.status::text = p_status)
     and (p_lifecycle_stage is null
          or p_lifecycle_stage not in ('submitted', 'triage', 'assessed', 'active_intervention', 'referred', 'follow_up', 'closure_review', 'closed', 'withdrawn')
          or c.lifecycle_stage::text = p_lifecycle_stage)
     and (nullif(p_category, '') is null or cc.key = p_category
          or (c.category_id is null and c.category::text = case when p_category = 'general_legacy' then 'general' else p_category end));
  return v_out;
end;
$$;

-- ---------------------------------------------------------------------------
-- get_my_concern_detail: what StudentConcernDetail shows, in one call
-- (getConcernReport + getConcernFollowUps + getCaseDisposition, student view).
-- Audited as case_view / case_report, like the Express report route.
-- ---------------------------------------------------------------------------
create function public.get_my_concern_detail(p_concern_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  me public.profiles;
  intake public.concern_intake_details;
  roster public.student_records;
  rep public.concern_reports;
  closure public.concern_closures;
begin
  if not public.can_use_system() then
    raise exception 'You are not allowed to access this concern.' using errcode = '42501';
  end if;
  select * into c from public.concerns where id = p_concern_id;
  if not found then
    raise exception 'Concern not found.' using errcode = 'P0002';
  end if;
  if c.user_id is distinct from auth.uid() then
    raise exception 'You are not allowed to access this concern.' using errcode = '42501';
  end if;

  select * into me from public.profiles where id = c.user_id;
  select * into intake from public.concern_intake_details where concern_id = c.id;
  select * into roster from public.student_records where lrn = me.lrn;
  select * into rep from public.concern_reports where concern_id = c.id;
  select * into closure from public.concern_closures where concern_id = c.id
   order by closed_at desc, id desc limit 1;

  perform public._audit_concern(c.id, 'case_view', 'case_report', null, null);

  return jsonb_build_object(
    'concern', public._concern_json(c) || jsonb_build_object(
      'intakeDetails', case when intake.id is not null then jsonb_build_object(
        'incidentOccurredAt', intake.incident_occurred_at,
        'incidentLocation', intake.incident_location,
        'additionalInformation', intake.additional_information,
        'safetyResponses', jsonb_build_object(
          'immediateDanger', intake.immediate_danger_response,
          'selfHarm', intake.self_harm_response,
          'violenceThreat', intake.violence_threat_response,
          'suspectedAbuse', intake.suspected_abuse_response,
          'urgentHelp', intake.urgent_help_response,
          'otherUrgentSafety', intake.other_urgent_safety_response),
        'immediateActionRequired', intake.immediate_action_required,
        'safetyGateTriggeredAt', intake.safety_gate_triggered_at) end),
    'student', jsonb_build_object(
      'id', me.id, 'firstName', me.first_name, 'lastName', me.last_name,
      'gradeLevel', roster.grade_level, 'section', roster.section),
    'report', case when rep.id is not null then jsonb_build_object(
      'recommendations', rep.recommendations, 'closingRemarks', rep.closing_remarks,
      'followUpRequired', rep.follow_up_required, 'updatedAt', rep.updated_at) end,
    'statusHistory', coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'oldStatus', h.old_status, 'newStatus', h.new_status,
                                          'timestamp', h.created_at) order by h.created_at, h.id)
        from public.concern_status_history h where h.concern_id = c.id), '[]'::jsonb),
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.original_name, 'path', a.stored_name,
                                          'mimeType', a.mime_type, 'size', a.size,
                                          'scanStatus', a.scan_status, 'createdAt', a.created_at)
                       order by a.id desc)
        from public.concern_attachments a where a.concern_id = c.id), '[]'::jsonb),
    'followUps', coalesce((
      select jsonb_agg(public._student_follow_up_json(f) order by f.created_at, f.id)
        from public.concern_follow_ups f where f.concern_id = c.id and f.student_visible), '[]'::jsonb),
    'disposition', jsonb_build_object(
      'lifecycleStage', c.lifecycle_stage,
      'closure', case when closure.id is not null then jsonb_build_object(
        'studentSafeSummary', closure.student_safe_summary, 'closedAt', closure.closed_at) end,
      'withdrawalRequests', coalesce((
        select jsonb_agg(jsonb_build_object('id', w.id, 'reason', w.reason, 'decision', w.decision,
                                            'requestedAt', w.requested_at, 'decidedAt', w.decided_at,
                                            'studentDecisionNote', w.student_decision_note)
                         order by w.requested_at desc, w.id desc)
          from public.concern_withdrawal_requests w where w.concern_id = c.id), '[]'::jsonb)));
end;
$$;

-- ---------------------------------------------------------------------------
-- open_concern_attachment: checks and audits a download, then returns the
-- object path for createSignedUrl() (downloadConcernAttachment).
-- ---------------------------------------------------------------------------
create function public.open_concern_attachment(p_attachment_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a public.concern_attachments;
begin
  select * into a from public.concern_attachments where id = p_attachment_id;
  if not found then
    raise exception 'Attachment not found.' using errcode = 'P0002';
  end if;
  if not public.can_view_concern(a.concern_id) then
    raise exception 'You are not allowed to access this concern.' using errcode = '42501';
  end if;
  if public.my_role() not in ('student', 'guidance_counselor') then
    raise exception 'Attachment access is not included in this assigned scope.' using errcode = '42501';
  end if;
  if a.scan_status = 'blocked' then
    raise exception 'This attachment is blocked.' using errcode = '42501';
  end if;

  perform public._audit_concern(a.concern_id, 'attachment_download', 'concern_attachment', a.id::text,
    jsonb_build_object('scanStatus', a.scan_status));

  return jsonb_build_object('bucket', 'concern-attachments', 'path', a.stored_name,
                            'name', a.original_name, 'mimeType', a.mime_type);
end;
$$;

-- ---------------------------------------------------------------------------
-- request_concern_withdrawal (requestWithdrawal). Like Express, any student
-- who may use the system can ask, not only fully active ones.
-- ---------------------------------------------------------------------------
create function public.request_concern_withdrawal(p_concern_id bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  c public.concerns;
  new_id bigint;
begin
  if not public.is_role('student') then
    raise exception 'You are not allowed to perform this action.' using errcode = '42501';
  end if;
  if v_reason = '' then
    raise exception 'A withdrawal-request reason is required.';
  end if;
  select * into c from public.concerns where id = p_concern_id for update;
  if not found then
    raise exception 'Concern not found.' using errcode = 'P0002';
  end if;
  if c.user_id is distinct from auth.uid() then
    raise exception 'Only the reporting student can request withdrawal.' using errcode = '42501';
  end if;
  if c.lifecycle_stage in ('closed', 'withdrawn') then
    raise exception 'A closed or withdrawn case cannot receive a new withdrawal request.';
  end if;
  if exists (select 1 from public.concern_withdrawal_requests where concern_id = c.id and decision = 'pending') then
    raise exception 'A withdrawal request is already pending.';
  end if;

  insert into public.concern_withdrawal_requests (concern_id, requested_by, reason)
  values (c.id, auth.uid(), v_reason) returning id into new_id;

  insert into public.notifications (user_id, concern_id, message, type)
  select p.id, c.id, 'A student withdrawal request requires authorized review.', 'status_update'
    from public.profiles p where p.role = 'guidance_counselor';

  perform public._audit_concern(c.id, 'withdrawal_requested', 'withdrawal', new_id::text,
    jsonb_build_object('requestId', new_id));

  return jsonb_build_object('id', new_id, 'decision', 'pending');
end;
$$;

-- ---------------------------------------------------------------------------
-- respond_to_follow_up (respondToFollowUp)
-- ---------------------------------------------------------------------------
create function public.respond_to_follow_up(
  p_concern_id bigint, p_follow_up_id bigint, p_response text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_response text := btrim(coalesce(p_response, ''));
  v_note text := btrim(coalesce(p_note, ''));
  c public.concerns;
  f public.concern_follow_ups;
  v_event_key text;
begin
  if not public.is_role('student') then
    raise exception 'You are not allowed to perform this action.' using errcode = '42501';
  end if;
  if v_response not in ('confirmed', 'reschedule_requested') then
    raise exception 'Choose to confirm the appointment or request a new schedule.';
  end if;
  if v_response = 'reschedule_requested' and v_note = '' then
    raise exception 'Tell the Guidance Office when you are available.';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'The note must not exceed 1000 characters.';
  end if;
  select * into c from public.concerns where id = p_concern_id;
  if not found then
    raise exception 'Concern not found.' using errcode = 'P0002';
  end if;
  if c.user_id is distinct from auth.uid() then
    raise exception 'You are not allowed to access this concern.' using errcode = '42501';
  end if;
  select * into f from public.concern_follow_ups
   where id = p_follow_up_id and concern_id = c.id and student_visible for update;
  if not found then
    raise exception 'Appointment not found.' using errcode = 'P0002';
  end if;
  if f.status not in ('scheduled', 'due') then
    raise exception 'This appointment is no longer active.';
  end if;

  update public.concern_follow_ups
     set student_response = v_response::public.follow_up_student_response,
         student_response_note = nullif(v_note, ''), student_responded_at = now(), updated_at = now()
   where id = f.id
  returning * into f;

  v_event_key := format('followup:%s:student_%s:%s', f.id, v_response,
                      (extract(epoch from clock_timestamp()) * 1000)::bigint);
  insert into public.concern_follow_up_events (
    follow_up_id, event_type, event_key, details, actor_id, notification_user_id, notification_sent_at)
  values (f.id, 'student_' || v_response, v_event_key,
          coalesce(nullif(v_note, ''), 'Student confirmed the appointment.'), auth.uid(), f.assigned_owner_id,
          case when f.assigned_owner_id is not null then now() end)
  on conflict (event_key) do nothing;

  if f.assigned_owner_id is not null then
    perform public._notify_concern(f.assigned_owner_id, c.id,
      case when v_response = 'confirmed'
        then 'A student confirmed a follow-up appointment.'
        else 'A student requested a new schedule for a follow-up appointment.' end,
      'info');
  end if;

  perform public._audit_concern(c.id, 'follow_up_student_response', 'follow_up', f.id::text,
    jsonb_build_object('followUpId', f.id, 'response', v_response));

  return jsonb_build_object('followUp', public._student_follow_up_json(f));
end;
$$;

-- ---------------------------------------------------------------------------
-- search_students (searchStudents): pick involved students on the form.
-- Students can't read other profiles directly, so this returns names and LRN
-- of active students only.
-- ---------------------------------------------------------------------------
create function public.search_students(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  term text := btrim(coalesce(p_query, ''));
  v_out jsonb;
begin
  if not public.can_use_system() then
    raise exception 'You are not allowed to perform this action.' using errcode = '42501';
  end if;
  if char_length(term) < 2 then
    return '[]'::jsonb;
  end if;
  term := '%' || term || '%';
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'firstName', s.first_name,
                                               'lastName', s.last_name, 'lrn', s.lrn)
                            order by s.last_name, s.first_name), '[]'::jsonb)
    into v_out
    from (
      select id, first_name, last_name, lrn from public.profiles
       where role = 'student' and account_status = 'active' and id <> auth.uid()
         and (first_name ilike term or last_name ilike term or lrn ilike term
              or (first_name || ' ' || last_name) ilike term)
       order by last_name, first_name
       limit 20
    ) s;
  return v_out;
end;
$$;

-- ---------------------------------------------------------------------------
-- Withdrawal requests: students no longer insert or read the table directly.
-- A direct insert skipped the counselor notifications and the closed/pending
-- checks, and a direct read exposed the counselor's internal decision_note and
-- continuing_school_action. Students use the functions above instead.
-- ---------------------------------------------------------------------------
drop policy "student requests withdrawal" on public.concern_withdrawal_requests;
drop policy "view withdrawal requests" on public.concern_withdrawal_requests;
create policy "staff view withdrawal requests" on public.concern_withdrawal_requests
  for select to authenticated using (public.is_staff() and public.can_view_concern(concern_id));
revoke insert on public.concern_withdrawal_requests from authenticated;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function
  public.submit_concern(text, text, text, text, text, text, text, jsonb, jsonb),
  public.record_concern_attachments(bigint, jsonb),
  public.list_my_concerns(text, text, text, text, text, text),
  public.get_my_concern_detail(bigint),
  public.open_concern_attachment(bigint),
  public.request_concern_withdrawal(bigint, text),
  public.respond_to_follow_up(bigint, bigint, text, text),
  public.search_students(text)
from public, anon;
grant execute on function
  public.submit_concern(text, text, text, text, text, text, text, jsonb, jsonb),
  public.record_concern_attachments(bigint, jsonb),
  public.list_my_concerns(text, text, text, text, text, text),
  public.get_my_concern_detail(bigint),
  public.open_concern_attachment(bigint),
  public.request_concern_withdrawal(bigint, text),
  public.respond_to_follow_up(bigint, bigint, text, text),
  public.search_students(text)
to authenticated;
