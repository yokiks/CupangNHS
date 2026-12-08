-- Table privileges for signed-in users.
--
-- Older Supabase projects granted every new public table to anon and
-- authenticated by default; the earlier migrations relied on that and only
-- revoked what each role must not do. New projects no longer grant select,
-- insert, update or delete by default, so on cupangnhs-dev every table read
-- failed with "permission denied" and nobody could log in.
--
-- These grants restore exactly what the earlier migrations assumed: the
-- default grant minus each migration's revokes. Row-level security still
-- decides which rows each user reaches. anon gets no table access; it only
-- calls the sign-up functions. login_attempts stays closed to both roles.
--
-- A new table needs its own grant here or in its migration from now on.

-- Read-only to the app; changes go through security-definer functions.
grant select on
  public.audit_events,
  public.category_policy_mappings,
  public.classification_policy_mappings,
  public.concern_attachments,
  public.concern_categories,
  public.concern_follow_up_events,
  public.concern_messages,
  public.enrollment_validation_history,
  public.notifications,
  public.permission_definitions,
  public.policies_and_procedures,
  public.procedure_checkpoint_templates,
  public.profiles,
  public.revalidation_requests,
  public.role_permissions,
  public.school_years,
  public.special_classifications,
  public.student_records
to authenticated;

-- Writable where row-level security allows it.
grant select, insert, update, delete on
  public.case_access,
  public.concern_archive_events,
  public.concern_assessments,
  public.concern_assignments,
  public.concern_closure_reviews,
  public.concern_closures,
  public.concern_coordination,
  public.concern_follow_ups,
  public.concern_intake_details,
  public.concern_interventions,
  public.concern_involved_students,
  public.concern_message_reads,
  public.concern_procedure_checkpoints,
  public.concern_procedures,
  public.concern_referral_status_history,
  public.concern_referrals,
  public.concern_reopenings,
  public.concern_reports,
  public.concern_special_classifications,
  public.concern_status_history,
  public.urgent_alerts
to authenticated;

-- Inserts go through submit_concern() and request_concern_withdrawal().
grant select, update, delete on public.concern_withdrawal_requests to authenticated;
grant select, update on public.concerns to authenticated;

-- Column grants made earlier (profiles' editable fields, notifications.read_flag)
-- are unchanged.
