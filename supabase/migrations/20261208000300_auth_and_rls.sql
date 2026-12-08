-- Profiles, access helpers and row-level security.
--
-- Mirrors the Express rules:
--   * authenticate + canAccountUseSystem (server/services/accountAccess.js):
--     a guidance counselor always has access; anyone else only while their
--     account is active, pending_revalidation or inactive.
--   * authorizePermission: role_permissions decides what a role may do.
-- Writes that span several tables (submitting a concern, approving an account,
-- case workflow steps) go through security-definer functions in later
-- migrations; the policies here cover direct reads and simple edits.

-- ---------------------------------------------------------------------------
-- New Auth user -> profile row
-- ---------------------------------------------------------------------------
-- Sign-up sends the profile fields as user metadata. The role comes only from
-- app_metadata, which only the service role can set, so a student cannot sign
-- themselves up as staff. Staff accounts are created by an admin Edge Function.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  staff_role public.app_role := nullif(new.raw_app_meta_data ->> 'role', '')::public.app_role;
begin
  insert into public.profiles (
    id, first_name, last_name, username, lrn, email, role, account_status,
    parent_name, parent_email, parent_contact
  ) values (
    new.id,
    coalesce(meta ->> 'first_name', ''),
    coalesce(meta ->> 'last_name', ''),
    coalesce(nullif(meta ->> 'username', ''), new.id::text),
    nullif(meta ->> 'lrn', ''),
    lower(new.email),
    coalesce(staff_role, 'student'),
    (case when staff_role is null then 'pending_approval' else 'active' end)::public.account_status,
    nullif(meta ->> 'parent_name', ''),
    nullif(lower(meta ->> 'parent_email'), ''),
    nullif(meta ->> 'parent_contact', '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Access helpers. SECURITY DEFINER so policies can read profiles without
-- recursing into the profiles policies.
-- ---------------------------------------------------------------------------
create function public.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid();
$$;

-- Same rule as canAccountUseSystem in the Express app.
create function public.can_use_system() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.role = 'guidance_counselor'
        or p.account_status in ('active', 'pending_revalidation', 'inactive')
    from public.profiles p where p.id = auth.uid()
  ), false);
$$;

-- Fully active: may submit concerns and use every student feature.
create function public.is_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.role = 'guidance_counselor' or p.account_status = 'active'
    from public.profiles p where p.id = auth.uid()
  ), false);
$$;

create function public.is_role(variadic roles public.app_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_use_system() and public.my_role() = any (roles);
$$;

create function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_use_system() and public.my_role() <> 'student';
$$;

create function public.has_permission(permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_use_system() and exists (
    select 1 from public.role_permissions rp
    where rp.role = public.my_role() and rp.permission_key = permission
  );
$$;

-- Who reviews registrations, revalidations and school ID proofs.
create function public.can_review_accounts() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_role('guidance_counselor') or public.has_permission('staff.manage');
$$;

-- A concern is visible to its student, to roles with case.view_all, to a
-- currently assigned staff member, and to anyone holding live case access.
create function public.can_view_concern(cid bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_use_system() and (
    exists (select 1 from public.concerns c where c.id = cid and c.user_id = auth.uid())
    or public.has_permission('case.view_all')
    or exists (
      select 1 from public.concern_assignments a
      where a.concern_id = cid and a.assigned_user_id = auth.uid() and a.ended_at is null
    )
    or exists (
      select 1 from public.case_access ca
      where ca.concern_id = cid and ca.user_id = auth.uid()
        and ca.revoked_at is null and (ca.expires_at is null or ca.expires_at > now())
    )
  );
$$;

create function public.is_concern_owner(cid bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.concerns c where c.id = cid and c.user_id = auth.uid());
$$;

create function public.can_manage_concern(cid bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_permission('case.manage') and public.can_view_concern(cid);
$$;

-- Helpers are for policies and the app; nobody anonymous needs them.
revoke execute on function
  public.my_role(), public.can_use_system(), public.is_active(),
  public.is_role(public.app_role[]), public.is_staff(), public.has_permission(text),
  public.can_review_accounts(), public.can_view_concern(bigint),
  public.is_concern_owner(bigint), public.can_manage_concern(bigint)
from public, anon;
grant execute on function
  public.my_role(), public.can_use_system(), public.is_active(),
  public.is_role(public.app_role[]), public.is_staff(), public.has_permission(text),
  public.can_review_accounts(), public.can_view_concern(bigint),
  public.is_concern_owner(bigint), public.can_manage_concern(bigint)
to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security: on for every public table, nothing for anon.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;

-- Reference tables: readable by any signed-in user; changed only by the
-- service role (migrations, admin Edge Functions).
do $$
declare t text;
begin
  foreach t in array array[
    'concern_categories', 'policies_and_procedures', 'category_policy_mappings',
    'special_classifications', 'classification_policy_mappings',
    'permission_definitions', 'role_permissions', 'procedure_checkpoint_templates',
    'school_years'
  ] loop
    execute format('create policy "signed-in users read" on public.%I for select to authenticated using (true)', t);
    execute format('revoke insert, update, delete on public.%I from authenticated', t);
  end loop;
end;
$$;

-- student_records: the LRN roster. Staff read it; students see their own row.
create policy "staff read roster" on public.student_records
  for select to authenticated using (public.is_staff());
create policy "students read own roster row" on public.student_records
  for select to authenticated
  using (lrn = (select p.lrn from public.profiles p where p.id = auth.uid()));
revoke insert, update, delete on public.student_records from authenticated;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
-- Everyone can read their own profile, even while pending approval, so the
-- app can show "waiting for approval" or "rejected" screens.
create policy "read own profile" on public.profiles
  for select to authenticated using (id = auth.uid());
create policy "staff read profiles" on public.profiles
  for select to authenticated using (public.is_staff());
create policy "update own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Users may only change their own contact details and photo. Role, account
-- status and approval fields change only through review functions.
revoke insert, update, delete on public.profiles from authenticated;
grant update (
  first_name, last_name, parent_name, parent_email, parent_contact,
  profile_photo_original_name, profile_photo_stored_name,
  profile_photo_mime, profile_photo_size
) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- concerns
-- ---------------------------------------------------------------------------
-- Submission (concern + intake + involved students + attachments + alerts)
-- goes through a submit_concern() function, so no direct insert policy.
create policy "view permitted concerns" on public.concerns
  for select to authenticated using (public.can_view_concern(id));
create policy "case managers update concerns" on public.concerns
  for update to authenticated
  using (public.can_manage_concern(id)) with check (public.can_manage_concern(id));
revoke insert, delete on public.concerns from authenticated;

-- ---------------------------------------------------------------------------
-- Staff-only case workflow tables: visible to staff who can see the concern,
-- writable by case managers.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'concern_reports', 'concern_intake_details', 'concern_involved_students',
    'urgent_alerts', 'concern_assessments', 'concern_assignments',
    'concern_special_classifications', 'concern_procedures',
    'concern_interventions', 'concern_referrals', 'concern_coordination',
    'concern_closure_reviews', 'concern_reopenings', 'concern_archive_events',
    'concern_procedure_checkpoints', 'case_access'
  ] loop
    execute format(
      'create policy "staff view case records" on public.%I for select to authenticated
         using (public.is_staff() and public.can_view_concern(concern_id))', t);
    execute format(
      'create policy "case managers write case records" on public.%I for all to authenticated
         using (public.can_manage_concern(concern_id))
         with check (public.can_manage_concern(concern_id))', t);
  end loop;
end;
$$;

-- A user can always see their own case_access grants.
create policy "see own case access" on public.case_access
  for select to authenticated using (user_id = auth.uid() and public.can_use_system());

-- Referral history hangs off referrals, not concerns.
create policy "staff view referral history" on public.concern_referral_status_history
  for select to authenticated using (
    public.is_staff() and exists (
      select 1 from public.concern_referrals r
      where r.id = referral_id and public.can_view_concern(r.concern_id)));
create policy "case managers write referral history" on public.concern_referral_status_history
  for insert to authenticated with check (
    exists (
      select 1 from public.concern_referrals r
      where r.id = referral_id and public.can_manage_concern(r.concern_id)));

-- ---------------------------------------------------------------------------
-- Records the student also sees
-- ---------------------------------------------------------------------------
-- Status history and attachments: anyone who can see the concern.
create policy "view status history" on public.concern_status_history
  for select to authenticated using (public.can_view_concern(concern_id));
create policy "case managers write status history" on public.concern_status_history
  for insert to authenticated with check (public.can_manage_concern(concern_id));

create policy "view attachments" on public.concern_attachments
  for select to authenticated using (public.can_view_concern(concern_id));
-- Attachment rows are created by submit_concern() and the messaging function.
revoke insert, update, delete on public.concern_attachments from authenticated;

-- Messages: students never see internal notes.
create policy "staff view messages" on public.concern_messages
  for select to authenticated using (public.is_staff() and public.can_view_concern(concern_id));
create policy "student views shared messages" on public.concern_messages
  for select to authenticated using (
    not is_internal and public.is_concern_owner(concern_id) and public.can_use_system());
-- Sending goes through a function that also creates notifications.
revoke insert, update, delete on public.concern_messages from authenticated;

create policy "own read markers" on public.concern_message_reads
  for all to authenticated
  using (user_id = auth.uid() and public.can_view_concern(concern_id))
  with check (user_id = auth.uid() and public.can_view_concern(concern_id));

-- Follow-ups: staff see all; the student sees the ones shared with them and
-- answers through respond_to_follow_up().
create policy "staff view follow-ups" on public.concern_follow_ups
  for select to authenticated using (public.is_staff() and public.can_view_concern(concern_id));
create policy "student views shared follow-ups" on public.concern_follow_ups
  for select to authenticated using (
    student_visible and public.is_concern_owner(concern_id) and public.can_use_system());
create policy "case managers write follow-ups" on public.concern_follow_ups
  for all to authenticated
  using (public.can_manage_concern(concern_id)) with check (public.can_manage_concern(concern_id));

create policy "staff view follow-up events" on public.concern_follow_up_events
  for select to authenticated using (
    public.is_staff() and exists (
      select 1 from public.concern_follow_ups f
      where f.id = follow_up_id and public.can_view_concern(f.concern_id)));
revoke insert, update, delete on public.concern_follow_up_events from authenticated;

-- Closures: staff see everything. Students get only student_safe_summary,
-- through a function, so there is no student policy here.
create policy "staff view closures" on public.concern_closures
  for select to authenticated using (public.is_staff() and public.can_view_concern(concern_id));
create policy "case managers write closures" on public.concern_closures
  for all to authenticated
  using (public.can_manage_concern(concern_id)) with check (public.can_manage_concern(concern_id));

-- Withdrawal requests: the student creates and sees their own; staff decide.
create policy "view withdrawal requests" on public.concern_withdrawal_requests
  for select to authenticated using (public.can_view_concern(concern_id));
create policy "student requests withdrawal" on public.concern_withdrawal_requests
  for insert to authenticated with check (
    requested_by = auth.uid() and decision = 'pending'
    and public.is_concern_owner(concern_id) and public.is_active());
create policy "case managers decide withdrawals" on public.concern_withdrawal_requests
  for update to authenticated
  using (public.can_manage_concern(concern_id)) with check (public.can_manage_concern(concern_id));

-- ---------------------------------------------------------------------------
-- Notifications: your own only. Rows are created by functions and triggers.
-- ---------------------------------------------------------------------------
create policy "read own notifications" on public.notifications
  for select to authenticated using (user_id = auth.uid() and public.can_use_system());
create policy "mark own notifications read" on public.notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke insert, delete, update on public.notifications from authenticated;
grant update (read_flag) on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- Audit log: read with audit.view; written only by security-definer functions.
-- ---------------------------------------------------------------------------
create policy "auditors read audit events" on public.audit_events
  for select to authenticated using (public.has_permission('audit.view'));
revoke insert, update, delete on public.audit_events from authenticated;

-- ---------------------------------------------------------------------------
-- Revalidation and enrollment history
-- ---------------------------------------------------------------------------
create policy "read own revalidation requests" on public.revalidation_requests
  for select to authenticated using (user_id = auth.uid());
create policy "reviewers read revalidation requests" on public.revalidation_requests
  for select to authenticated using (public.can_review_accounts());
-- Submitting and reviewing go through functions (they also change the profile).
revoke insert, update, delete on public.revalidation_requests from authenticated;

create policy "read own enrollment history" on public.enrollment_validation_history
  for select to authenticated using (student_id = auth.uid());
create policy "reviewers read enrollment history" on public.enrollment_validation_history
  for select to authenticated using (public.can_review_accounts());
revoke insert, update, delete on public.enrollment_validation_history from authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: replaces the Express SSE stream.
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.notifications, public.concern_messages;
