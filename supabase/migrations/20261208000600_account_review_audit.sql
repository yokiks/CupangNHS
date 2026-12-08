-- Audit the account review actions from slice 2.
--
-- The Express handlers never wrote audit_events for these, so
-- 20261208000500_account_lifecycle.sql didn't either. This migration redefines
-- the reviewer functions so each successful call writes one audit_events row.
-- Behaviour, checks, order of checks and messages are unchanged; the only
-- addition is the perform public._audit(...) call just before each return.
--
--   approve_registration          -> registration_approved          (student_account)
--   reject_registration           -> registration_rejected          (student_account)
--   set_student_account_status    -> student_status_changed         (student_account)
--   allow_revalidation_submission -> revalidation_submission_allowed (student_account)
--   mark_student_graduated        -> student_graduated              (student_account)
--   approve_revalidation          -> revalidation_approved          (revalidation_request)
--   reject_revalidation           -> revalidation_rejected          (revalidation_request)
--
-- safe_metadata holds ids, statuses, the school year and hasReason only. Free-
-- text reasons and personal details (names, LRN, grade, section, files) stay
-- out: the reason is already on the profile or request row.
--
-- A failed call raises before the audit insert and the whole call rolls back,
-- so it leaves no audit row.

-- Internal helper: one audit row for the current caller. Not callable from the app.
create function public._audit(
  p_event_type text, p_entity_type text, p_entity_id text, p_metadata jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_events (actor_id, concern_id, event_type, entity_type, entity_id, safe_metadata)
  values (auth.uid(), null, p_event_type, p_entity_type, p_entity_id, p_metadata);
$$;
revoke execute on function public._audit(text, text, text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Registration review
-- ---------------------------------------------------------------------------
create or replace function public.approve_registration(p_student_id uuid) returns jsonb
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

  perform public._audit('registration_approved', 'student_account', student.id::text,
    jsonb_build_object('studentId', student.id, 'schoolYearId', sy.id, 'schoolYearLabel', sy.label));

  return jsonb_build_object(
    'message', 'Registration approved.',
    'schoolYear', jsonb_build_object('id', sy.id, 'label', sy.label));
end;
$$;

-- Unlike Express, a reason is required: the student sees it and needs to
-- know what to fix.
create or replace function public.reject_registration(p_student_id uuid, p_reason text) returns jsonb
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

  perform public._audit('registration_rejected', 'student_account', student.id::text,
    jsonb_build_object('studentId', student.id, 'hasReason', v_reason is not null));

  return jsonb_build_object('message', 'Registration rejected.');
end;
$$;

-- Status changes from the student account manager (updateStudentStatus).
create or replace function public.set_student_account_status(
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

  perform public._audit('student_status_changed', 'student_account', student.id::text,
    jsonb_build_object('studentId', student.id,
                       'fromStatus', student.account_status, 'toStatus', p_status,
                       'hasReason', v_reason is not null));

  return jsonb_build_object('message', case
    when p_status = 'deleted' then 'Account archived.'
    when v_restoring then 'Archived account restored to inactive.'
    else 'Account status updated.' end);
end;
$$;

-- ---------------------------------------------------------------------------
-- Revalidation: reviewer side
-- ---------------------------------------------------------------------------
-- Lets a student whose next grade can't be worked out submit anyway
-- (allowRevalidationSubmission).
create or replace function public.allow_revalidation_submission(p_student_id uuid) returns jsonb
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

  perform public._audit('revalidation_submission_allowed', 'student_account', student.id::text,
    jsonb_build_object('studentId', student.id));

  return jsonb_build_object('message', 'Student can now proceed with enrollment revalidation submission.');
end;
$$;

create or replace function public.mark_student_graduated(p_student_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  student public.profiles;
  roster public.student_records;
  v_closed integer;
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
  get diagnostics v_closed = row_count;

  perform public._notify(student.id,
    'Your student account has been marked as graduated by the guidance office.');

  perform public._audit('student_graduated', 'student_account', student.id::text,
    jsonb_build_object('studentId', student.id, 'fromStatus', student.account_status,
                       'closedPendingRequests', v_closed));

  return jsonb_build_object('message', 'Student marked as graduated.', 'studentStatus', 'graduated');
end;
$$;

create or replace function public.approve_revalidation(p_request_id bigint) returns jsonb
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

  perform public._audit('revalidation_approved', 'revalidation_request', req.id::text,
    jsonb_build_object('requestId', req.id, 'studentId', student.id,
                       'schoolYearId', v_sy_id, 'schoolYearLabel', v_sy_label));

  return jsonb_build_object(
    'message', 'Revalidation request approved.',
    'schoolYear', jsonb_build_object('id', v_sy_id, 'label', v_sy_label));
end;
$$;

-- The student stays pending_revalidation and may resubmit. The reason is
-- optional, as in Express.
create or replace function public.reject_revalidation(p_request_id bigint, p_reason text default null) returns jsonb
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

  perform public._audit('revalidation_rejected', 'revalidation_request', req.id::text,
    jsonb_build_object('requestId', req.id, 'studentId', req.user_id,
                       'hasReason', v_reason is not null));

  return jsonb_build_object(
    'message', 'Revalidation request rejected.',
    'studentStatus', 'pending_revalidation',
    'rejectionReason', v_reason);
end;
$$;
