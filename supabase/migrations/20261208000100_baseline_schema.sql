-- CupangNHS on Supabase: baseline schema.
--
-- Squashes the 37 MySQL/Knex migrations in server/migrations/ into one
-- Postgres starting point. The pilot starts with fresh data, so no history
-- is replayed. Differences from the MySQL schema:
--   * `users` becomes `profiles`, keyed by auth.users.id (uuid). Passwords
--     live in Supabase Auth, so password_hash and password_resets are gone.
--   * Every column that pointed at users.id is now a uuid pointing at
--     profiles.id.
--   * MySQL ENUM columns become Postgres enum types.
--   * Uploaded files live in Storage; the *_stored_name columns hold the
--     object path inside the bucket instead of a local file name.

-- ---------------------------------------------------------------------------
-- Enum types
-- ---------------------------------------------------------------------------
create type public.app_role as enum (
  'student', 'guidance_counselor', 'adviser', 'administrator', 'cpc_member',
  'school_head', 'mental_health_personnel', 'records_auditor'
);
create type public.account_status as enum (
  'active', 'pending_approval', 'pending_revalidation', 'rejected',
  'inactive', 'graduated', 'transferred', 'deleted'
);
create type public.concern_category_key as enum (
  'academic', 'career_college', 'attendance', 'financial_social', 'family',
  'peer_relationship', 'bullying', 'harassment', 'discrimination', 'behavioral',
  'mental_emotional_wellbeing', 'child_protection', 'safety', 'other', 'general'
);
create type public.concern_status as enum ('pending', 'read', 'in_review', 'resolved', 'deleted');
create type public.lifecycle_stage as enum (
  'submitted', 'triage', 'assessed', 'active_intervention', 'referred',
  'follow_up', 'closure_review', 'closed', 'withdrawn'
);
create type public.record_state as enum ('active', 'archived');
create type public.notification_type as enum ('status_update', 'info');
create type public.school_year_status as enum ('active', 'archived');
create type public.revalidation_status as enum ('pending_review', 'approved', 'rejected');
create type public.scan_status as enum ('not_scanned', 'pending', 'clean', 'blocked', 'failed');
create type public.policy_type as enum ('law', 'deped_policy', 'school_procedure', 'referral_procedure');
create type public.mapping_type as enum ('suggested', 'conditional');
create type public.person_role as enum ('affected_student', 'alleged_respondent', 'witness', 'other');
create type public.safety_response as enum ('yes', 'no', 'unsure', 'prefer_to_explain');
create type public.severity as enum ('general', 'moderate', 'high_risk');
create type public.confidentiality_level as enum ('standard', 'restricted', 'highly_restricted');
create type public.procedure_source as enum ('category_suggestion', 'classification_suggestion', 'manual');
create type public.procedure_decision as enum ('suggested', 'confirmed', 'removed', 'completed');
create type public.intervention_status as enum ('planned', 'in_progress', 'completed', 'cancelled');
create type public.referral_destination as enum (
  'internal', 'external_school', 'health_service', 'emergency_service',
  'government_agency', 'community_support', 'other'
);
create type public.referral_urgency as enum ('routine', 'priority', 'urgent', 'emergency');
create type public.referral_status as enum ('planned', 'sent', 'accepted', 'declined', 'completed', 'cancelled');
create type public.coordination_type as enum ('parent', 'guardian', 'adviser', 'school_head', 'other');
create type public.delivery_status as enum ('pending', 'sent', 'delivered', 'failed', 'not_applicable');
create type public.follow_up_status as enum ('scheduled', 'due', 'completed', 'missed', 'cancelled');
create type public.follow_up_student_response as enum ('confirmed', 'reschedule_requested');
create type public.withdrawal_decision as enum ('pending', 'approved', 'rejected');
create type public.archive_action as enum ('archived', 'unarchived');

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at current
-- ---------------------------------------------------------------------------
create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------------
create table public.school_years (
  id bigint generated always as identity primary key,
  label text not null unique,
  status public.school_year_status not null default 'archived',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- At most one active school year.
create unique index school_years_one_active on public.school_years (status) where status = 'active';

create table public.student_records (
  id bigint generated always as identity primary key,
  lrn text not null unique,
  first_name text not null,
  last_name text not null,
  grade_level text,
  section text
);

create table public.concern_categories (
  id bigint generated always as identity primary key,
  key text not null unique,
  label text not null,
  group_key text not null,
  group_label text not null,
  student_description text not null,
  requires_other_detail boolean not null default false,
  display_order integer not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.policies_and_procedures (
  id bigint generated always as identity primary key,
  key text not null unique,
  name text not null,
  type public.policy_type not null,
  reference_code text,
  student_short_text text,
  internal_description text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.category_policy_mappings (
  category_id bigint not null references public.concern_categories (id) on delete cascade,
  policy_or_procedure_id bigint not null references public.policies_and_procedures (id) on delete cascade,
  mapping_type public.mapping_type not null,
  student_visible boolean not null default true,
  display_order integer not null default 0,
  primary key (category_id, policy_or_procedure_id)
);

create table public.special_classifications (
  id bigint generated always as identity primary key,
  key text not null unique,
  label text not null,
  description text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.classification_policy_mappings (
  classification_id bigint not null references public.special_classifications (id) on delete cascade,
  policy_or_procedure_id bigint not null references public.policies_and_procedures (id) on delete cascade,
  mapping_type public.mapping_type not null default 'suggested',
  display_order integer not null default 0,
  primary key (classification_id, policy_or_procedure_id)
);

create table public.permission_definitions (
  key text primary key,
  description text not null
);

create table public.role_permissions (
  role public.app_role not null,
  permission_key text not null references public.permission_definitions (key) on delete cascade,
  primary key (role, permission_key)
);

create table public.procedure_checkpoint_templates (
  id bigint generated always as identity primary key,
  policy_or_procedure_id bigint not null references public.policies_and_procedures (id) on delete cascade,
  checkpoint_key text not null,
  label text not null,
  required_for_closure boolean not null default true,
  display_order integer not null,
  constraint uq_procedure_checkpoint_template unique (policy_or_procedure_id, checkpoint_key)
);

-- ---------------------------------------------------------------------------
-- Profiles (replaces the MySQL users table)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  first_name text not null,
  last_name text not null,
  username text not null unique,
  lrn text unique,
  email text,
  role public.app_role not null default 'student',
  account_status public.account_status not null default 'pending_approval',
  parent_name text,
  parent_email text,
  parent_contact text,
  school_id_proof_original_name text,
  school_id_proof_stored_name text,
  school_id_proof_mime text,
  school_id_proof_size integer,
  rejection_reason text,
  approved_at timestamptz,
  rejected_at timestamptz,
  last_validated_school_year_id bigint references public.school_years (id) on delete set null,
  profile_photo_original_name text,
  profile_photo_stored_name text,
  profile_photo_mime text,
  profile_photo_size integer,
  revalidation_submission_unlocked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_username_lower on public.profiles (lower(username));
create index profiles_role_status on public.profiles (role, account_status);

-- ---------------------------------------------------------------------------
-- Concerns and their child records
-- ---------------------------------------------------------------------------
create table public.concerns (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  description text not null,
  category public.concern_category_key not null default 'academic',
  category_id bigint references public.concern_categories (id) on delete restrict,
  other_category_detail text,
  status public.concern_status not null default 'pending',
  school_year_id bigint references public.school_years (id) on delete set null,
  lifecycle_stage public.lifecycle_stage not null default 'submitted',
  record_state public.record_state not null default 'active',
  archived_at timestamptz,
  archived_by uuid references public.profiles (id) on delete set null,
  archive_reason text,
  legacy_resolution_review_required boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index concerns_user_id on public.concerns (user_id);
create index concerns_category_id on public.concerns (category_id);
create index concerns_lifecycle_stage on public.concerns (lifecycle_stage);
create index idx_concern_record_lifecycle on public.concerns (record_state, lifecycle_stage);

create table public.concern_messages (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  sender_id uuid references public.profiles (id) on delete set null,
  sender_role text not null,
  body text not null,
  -- Internal notes are visible to the Guidance Office only.
  is_internal boolean not null default false,
  created_at timestamptz not null default now()
);
create index concern_messages_concern_created on public.concern_messages (concern_id, created_at);

create table public.concern_attachments (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  message_id bigint references public.concern_messages (id) on delete set null,
  original_name text not null,
  -- Object path inside the concern-attachments bucket.
  stored_name text not null,
  mime_type text not null,
  size integer not null,
  scan_status public.scan_status not null default 'not_scanned',
  created_at timestamptz not null default now()
);
create index concern_attachments_concern on public.concern_attachments (concern_id);

create table public.concern_message_reads (
  concern_id bigint not null references public.concerns (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_message_id bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (concern_id, user_id)
);

create table public.concern_reports (
  id bigint generated always as identity primary key,
  concern_id bigint not null unique references public.concerns (id) on delete cascade,
  counselor_id uuid not null references public.profiles (id),
  admin_notes text,
  findings text,
  recommendations text,
  closing_remarks text,
  follow_up_required boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.concern_status_history (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  changed_by uuid not null references public.profiles (id),
  old_status public.concern_status,
  new_status public.concern_status not null,
  created_at timestamptz not null default now()
);
create index concern_status_history_concern on public.concern_status_history (concern_id);

create table public.concern_involved_students (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  submitted_role public.person_role not null default 'other',
  confirmed_role public.person_role,
  created_at timestamptz not null default now(),
  unique (concern_id, user_id)
);

create table public.concern_intake_details (
  id bigint generated always as identity primary key,
  concern_id bigint not null unique references public.concerns (id) on delete cascade,
  incident_occurred_at timestamptz,
  incident_location text,
  additional_information text,
  immediate_danger_response public.safety_response not null,
  self_harm_response public.safety_response not null,
  violence_threat_response public.safety_response not null,
  suspected_abuse_response public.safety_response not null,
  urgent_help_response public.safety_response not null,
  other_urgent_safety_response public.safety_response not null,
  immediate_action_required boolean not null default false,
  safety_gate_triggered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index concern_intake_details_immediate on public.concern_intake_details (immediate_action_required);

create table public.urgent_alerts (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  alert_type text not null default 'safety_gate',
  recipient_role text not null,
  triggering_indicators text not null,
  alerted_at timestamptz not null default now(),
  acknowledged_by uuid references public.profiles (id) on delete set null,
  acknowledged_at timestamptz,
  initial_action text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (concern_id, alert_type)
);
create index urgent_alerts_recipient_ack on public.urgent_alerts (recipient_role, acknowledged_at);

create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  concern_id bigint references public.concerns (id) on delete cascade,
  urgent_alert_id bigint references public.urgent_alerts (id) on delete set null,
  message text not null,
  type public.notification_type not null default 'status_update',
  read_flag boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_user_created on public.notifications (user_id, created_at desc);
create index notifications_urgent_alert on public.notifications (urgent_alert_id);

create table public.concern_assessments (
  id bigint generated always as identity primary key,
  concern_id bigint not null unique references public.concerns (id) on delete cascade,
  assessor_id uuid not null references public.profiles (id) on delete restrict,
  severity public.severity not null,
  severity_rationale text not null,
  immediate_safety_review_completed boolean not null default false,
  immediate_danger_indicators text,
  assessment_summary text not null,
  confidentiality_level public.confidentiality_level not null default 'standard',
  response_due_at timestamptz,
  assessed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index concern_assessments_severity_due on public.concern_assessments (severity, response_due_at);

create table public.concern_assignments (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  assigned_user_id uuid not null references public.profiles (id) on delete restrict,
  assigned_role text not null default 'guidance_counselor',
  assigned_by uuid not null references public.profiles (id) on delete restrict,
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  reason text not null,
  end_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index concern_assignments_concern_ended on public.concern_assignments (concern_id, ended_at);
create index concern_assignments_user_ended on public.concern_assignments (assigned_user_id, ended_at);

create table public.concern_special_classifications (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  classification_id bigint not null references public.special_classifications (id) on delete restrict,
  classified_by uuid not null references public.profiles (id) on delete restrict,
  classification_reason text not null,
  classified_at timestamptz not null default now(),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_concern_classification unique (concern_id, classification_id)
);
create index concern_special_classifications_active on public.concern_special_classifications (concern_id, active);

create table public.concern_procedures (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  policy_or_procedure_id bigint not null references public.policies_and_procedures (id) on delete restrict,
  source public.procedure_source not null,
  decision public.procedure_decision not null default 'suggested',
  decision_reason text,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_concern_procedure unique (concern_id, policy_or_procedure_id)
);
create index concern_procedures_decision on public.concern_procedures (concern_id, decision);

create table public.concern_interventions (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  intervention_type text not null,
  plan text not null,
  responsible_user_id uuid not null references public.profiles (id) on delete restrict,
  target_outcome text not null,
  safeguards text,
  started_at timestamptz,
  completed_at timestamptz,
  status public.intervention_status not null default 'planned',
  outcome text,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index concern_interventions_status on public.concern_interventions (concern_id, status);

create table public.concern_referrals (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  destination_type public.referral_destination not null,
  destination_name text not null,
  urgency public.referral_urgency not null,
  reason text not null,
  information_disclosed text not null,
  authority_or_consent_note text not null,
  referred_by uuid not null references public.profiles (id) on delete restrict,
  referred_at timestamptz,
  handoff_at timestamptz,
  accepted_at timestamptz,
  status public.referral_status not null default 'planned',
  outcome text,
  next_action text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index concern_referrals_status on public.concern_referrals (concern_id, status);

create table public.concern_referral_status_history (
  id bigint generated always as identity primary key,
  referral_id bigint not null references public.concern_referrals (id) on delete cascade,
  old_status public.referral_status,
  new_status public.referral_status not null,
  change_reason text not null,
  changed_by uuid not null references public.profiles (id) on delete restrict,
  changed_at timestamptz not null default now()
);
create index concern_referral_status_history_ref on public.concern_referral_status_history (referral_id, changed_at);

create table public.concern_coordination (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  coordination_type public.coordination_type not null,
  person_contacted text not null,
  contact_method text not null,
  reason text not null,
  information_disclosed text not null,
  authority_or_consent_note text not null,
  authorized_by uuid not null references public.profiles (id) on delete restrict,
  coordinated_by uuid not null references public.profiles (id) on delete restrict,
  coordinated_at timestamptz,
  delivery_status public.delivery_status not null default 'pending',
  outcome text,
  agreed_action text,
  delivery_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index concern_coordination_delivery on public.concern_coordination (concern_id, delivery_status);

create table public.concern_follow_ups (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  assigned_owner_id uuid references public.profiles (id) on delete restrict,
  due_at timestamptz,
  completed_at timestamptz,
  contact_type text,
  progress_outcome text,
  remaining_risk text,
  next_action text,
  next_follow_up_at timestamptz,
  status public.follow_up_status not null default 'scheduled',
  legacy_requirement boolean not null default false,
  student_visible boolean not null default false,
  student_note text,
  student_response public.follow_up_student_response,
  student_response_note text,
  student_responded_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_followup_owner_status_due on public.concern_follow_ups (assigned_owner_id, status, due_at);
create index concern_follow_ups_status on public.concern_follow_ups (concern_id, status);

create table public.concern_follow_up_events (
  id bigint generated always as identity primary key,
  follow_up_id bigint not null references public.concern_follow_ups (id) on delete cascade,
  event_type text not null,
  event_key text not null unique,
  details text,
  actor_id uuid references public.profiles (id) on delete set null,
  notification_user_id uuid references public.profiles (id) on delete set null,
  notification_sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index concern_follow_up_events_created on public.concern_follow_up_events (follow_up_id, created_at);

create table public.concern_closure_reviews (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  eligible boolean not null,
  checklist_snapshot text not null,
  reviewed_by uuid not null references public.profiles (id) on delete restrict,
  reviewed_at timestamptz not null default now()
);
create index concern_closure_reviews_reviewed on public.concern_closure_reviews (concern_id, reviewed_at);

create table public.concern_closures (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  closure_reason text not null,
  case_outcome text not null,
  intervention_disposition text not null,
  referral_disposition text not null,
  follow_up_disposition text not null,
  residual_risk text not null,
  student_safe_summary text not null,
  closed_by uuid not null references public.profiles (id) on delete restrict,
  closed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index concern_closures_closed on public.concern_closures (concern_id, closed_at);

create table public.concern_reopenings (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  reason text not null,
  from_stage text not null,
  target_stage text not null,
  reopened_by uuid not null references public.profiles (id) on delete restrict,
  reopened_at timestamptz not null default now()
);
create index concern_reopenings_reopened on public.concern_reopenings (concern_id, reopened_at);

create table public.concern_withdrawal_requests (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  requested_by uuid not null references public.profiles (id) on delete restrict,
  reason text not null,
  decision public.withdrawal_decision not null default 'pending',
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  student_decision_note text,
  continuing_school_action text,
  requested_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index concern_withdrawal_requests_decision on public.concern_withdrawal_requests (concern_id, decision);

create table public.concern_archive_events (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  action public.archive_action not null,
  reason text not null,
  acted_by uuid not null references public.profiles (id) on delete restrict,
  acted_at timestamptz not null default now()
);
create index concern_archive_events_acted on public.concern_archive_events (concern_id, acted_at);

create table public.case_access (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  access_role text not null,
  scopes jsonb not null default '[]'::jsonb,
  confidentiality_ceiling public.confidentiality_level not null default 'standard',
  granted_by uuid not null references public.profiles (id) on delete restrict,
  granted_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete set null,
  reason text not null,
  revocation_reason text
);
create index case_access_concern_revoked on public.case_access (concern_id, revoked_at);
create index case_access_user_revoked on public.case_access (user_id, revoked_at);

create table public.concern_procedure_checkpoints (
  id bigint generated always as identity primary key,
  concern_id bigint not null references public.concerns (id) on delete cascade,
  template_id bigint not null references public.procedure_checkpoint_templates (id) on delete cascade,
  completed boolean not null default false,
  completion_note text,
  completed_by uuid references public.profiles (id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_concern_procedure_checkpoint unique (concern_id, template_id)
);

create table public.audit_events (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id) on delete set null,
  concern_id bigint references public.concerns (id) on delete set null,
  event_type text not null,
  entity_type text,
  entity_id text,
  safe_metadata jsonb,
  request_method text,
  request_path text,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now()
);
create index audit_events_concern_created on public.audit_events (concern_id, created_at);
create index audit_events_actor_created on public.audit_events (actor_id, created_at);
create index audit_events_type_created on public.audit_events (event_type, created_at);

-- ---------------------------------------------------------------------------
-- Account revalidation
-- ---------------------------------------------------------------------------
create table public.revalidation_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  school_year_id bigint references public.school_years (id) on delete set null,
  grade_level text not null,
  section text not null,
  school_id_proof_original_name text not null,
  school_id_proof_stored_name text not null,
  school_id_proof_mime text not null,
  school_id_proof_size integer not null,
  status public.revalidation_status not null default 'pending_review',
  rejection_reason text,
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index revalidation_requests_user on public.revalidation_requests (user_id, status);

create table public.enrollment_validation_history (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.profiles (id) on delete cascade,
  school_year_id bigint references public.school_years (id) on delete set null,
  school_year_label text,
  grade_level text not null,
  section text not null,
  school_id_proof_original_name text not null,
  school_id_proof_stored_name text not null,
  school_id_proof_mime text not null,
  school_id_proof_size integer not null,
  validated_at timestamptz not null default now(),
  approved_by_id uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now()
);
create index enrollment_validation_history_student on public.enrollment_validation_history (student_id);

-- ---------------------------------------------------------------------------
-- updated_at triggers on every table that has the column
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  for t in
    select c.table_name from information_schema.columns c
    join information_schema.tables tb
      on tb.table_schema = c.table_schema and tb.table_name = c.table_name
    where c.table_schema = 'public' and c.column_name = 'updated_at'
      and tb.table_type = 'BASE TABLE'
  loop
    execute format(
      'create trigger set_updated_at before update on public.%I
         for each row execute function public.set_updated_at()', t);
  end loop;
end;
$$;
