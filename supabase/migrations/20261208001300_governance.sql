-- Slice 7b: case governance and procedure checkpoints.
--
-- Ports server/routes/governanceRoutes.js (server/controllers/governanceController.js)
-- except the two reports, which come with slice 7c. Each function keeps the
-- Express route's checks, their order and its messages, returns the JSON body
-- it sent, and writes the audit_events row its writeAuditEvent() wrote.
--
-- Who may do what follows the Express helpers:
-- - getConcernAccess (server/services/concernAccess.js) is _case_scope():
--   the guidance counselor sees every case with scope "*"; a student sees
--   only their own; everyone else needs a live case_access grant, and only a
--   records auditor keeps it once the case is archived.
-- - ROLE_SCOPES (server/services/permissionService.js) is _allowed_scopes().
-- - authorizePermission(...) is has_permission(...).
--
-- FEATURE_SPECIALIZED_WORKFLOW isn't ported: the specialized-staff routes are
-- always on, as Express had them by default. The staff and grant lists
-- answer as Express did with the feature on. Slice 3 dropped the intake
-- switch the same way.

-- ---------------------------------------------------------------------------
-- Internal helpers (not callable from the app)
-- ---------------------------------------------------------------------------
create function public._allowed_scopes(p_role public.app_role) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_role
    when 'adviser' then '["case:summary", "coordination:read", "coordination:update"]'
    when 'cpc_member' then '["case:summary", "procedure:protection", "intervention:read", "referral:read", "follow_up:read"]'
    when 'school_head' then '["case:summary", "procedure:oversight", "urgent:read", "audit:read"]'
    when 'mental_health_personnel' then '["case:summary", "procedure:mental_health", "referral:read", "follow_up:read"]'
    when 'records_auditor' then '["audit:read"]'
    when 'administrator' then '["audit:read"]'
    else '[]' end::jsonb;
$$;

-- getConcernAccess for the current caller.
create function public._case_scope(
  p_concern_id bigint, out concern_found boolean, out authorized boolean, out granted_scopes jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.concerns;
  v_role public.app_role := public.my_role();
  grant_row public.case_access;
begin
  authorized := false;
  granted_scopes := '[]'::jsonb;
  select * into c from public.concerns where id = p_concern_id;
  concern_found := found;
  if not concern_found or not public.can_use_system() then
    return;
  end if;
  if v_role = 'guidance_counselor' then
    authorized := true;
    granted_scopes := '["*"]'::jsonb;
  elsif v_role = 'student' then
    authorized := c.user_id = auth.uid();
    if authorized then granted_scopes := '["student:self"]'::jsonb; end if;
  else
    select * into grant_row from public.case_access ca
     where ca.concern_id = p_concern_id and ca.user_id = auth.uid() and ca.revoked_at is null
       and (ca.expires_at is null or ca.expires_at > now())
     order by ca.granted_at desc, ca.id desc limit 1;
    authorized := grant_row.id is not null and (c.record_state <> 'archived' or v_role = 'records_auditor');
    if authorized then granted_scopes := grant_row.scopes; end if;
  end if;
end;
$$;

create function public._scope_has(p_scopes jsonb, p_scope text) returns boolean
language sql immutable set search_path = '' as $$
  select p_scopes ? '*' or p_scopes ? p_scope;
$$;

-- ensureScopedAccess: the caller's scopes on the case, or the Express refusal.
create function public._require_case_scope(p_concern_id bigint, p_required text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  acc record;
begin
  select * into acc from public._case_scope(p_concern_id);
  if not acc.concern_found then
    raise exception 'Concern not found.' using errcode = 'P0002';
  end if;
  if not acc.authorized or (p_required is not null and not public._scope_has(acc.granted_scopes, p_required)) then
    raise exception 'This case section is outside your assigned access scope.' using errcode = '42501';
  end if;
  return acc.granted_scopes;
end;
$$;

-- procedureAllowed
create function public._procedure_allowed(p_procedure_key text, p_scopes jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.my_role() = 'guidance_counselor'
      or (p_procedure_key in ('anti_bullying', 'child_protection', 'car_cicl_management', 'safeguarding', 'safety_response')
          and (p_scopes ? 'procedure:protection' or p_scopes ? 'procedure:oversight'))
      or (p_procedure_key in ('mental_health_support', 'mental_health_referral')
          and (p_scopes ? 'procedure:mental_health' or p_scopes ? 'procedure:oversight'));
$$;

create function public._require_permission(p_permission text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission(p_permission) then
    raise exception 'You are not allowed to perform this action.' using errcode = '42501';
  end if;
end;
$$;

create function public._grant_json(ca public.case_access) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', ca.id, 'concernId', ca.concern_id, 'userId', ca.user_id,
    'userName', (select p.first_name || ' ' || p.last_name from public.profiles p where p.id = ca.user_id),
    'accessRole', ca.access_role, 'scopes', ca.scopes, 'confidentialityCeiling', ca.confidentiality_ceiling,
    'reason', ca.reason, 'grantedAt', ca.granted_at, 'expiresAt', ca.expires_at, 'revokedAt', ca.revoked_at);
$$;

-- ---------------------------------------------------------------------------
-- GET /api/governance/staff
-- ---------------------------------------------------------------------------
create function public.list_specialized_staff() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_permission('case.grant_access');
  return jsonb_build_object('staff', coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'firstName', p.first_name, 'lastName', p.last_name,
                                        'role', p.role, 'allowedScopes', public._allowed_scopes(p.role))
                     order by p.role, p.first_name, p.last_name)
      from public.profiles p
     where p.role in ('adviser', 'cpc_member', 'school_head', 'mental_health_personnel', 'records_auditor')), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- GET /api/governance/my-cases
-- ---------------------------------------------------------------------------
create function public.get_my_assigned_cases() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_use_system() then
    raise exception 'You are not allowed to perform this action.' using errcode = '42501';
  end if;
  return jsonb_build_object('cases', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', c.id, 'lifecycleStage', c.lifecycle_stage, 'recordState', c.record_state,
             'categoryLabel', cc.label, 'scopes', ca.scopes,
             'confidentialityCeiling', ca.confidentiality_ceiling, 'expiresAt', ca.expires_at)
           order by ca.granted_at desc)
      from public.case_access ca
      join public.concerns c on c.id = ca.concern_id
      left join public.concern_categories cc on cc.id = c.category_id
     where ca.user_id = auth.uid() and ca.revoked_at is null
       and (ca.expires_at is null or ca.expires_at > now())
       and (c.record_state = 'active' or public.my_role() = 'records_auditor')), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- GET, POST /api/governance/cases/:id/access and PATCH …/:grantId/revoke
-- ---------------------------------------------------------------------------
create function public.get_case_grants(p_concern_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_permission('case.grant_access');
  return jsonb_build_object('grants', coalesce((
    select jsonb_agg(public._grant_json(ca) order by ca.granted_at desc, ca.id desc)
      from public.case_access ca where ca.concern_id = p_concern_id), '[]'::jsonb));
end;
$$;

create function public.grant_case_access(
  p_concern_id bigint, p_user_id uuid, p_scopes jsonb, p_reason text,
  p_confidentiality_ceiling text default null, p_expires_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  -- Express kept each distinct scope, in order, as a string.
  v_scopes jsonb := case when jsonb_typeof(p_scopes) = 'array' then coalesce((
    select jsonb_agg(t.s order by t.first_at) from (
      select e #>> '{}' as s, min(n) as first_at from jsonb_array_elements(p_scopes) with ordinality x(e, n)
       where jsonb_typeof(e) <> 'null' group by 1) t), '[]'::jsonb) else '[]'::jsonb end;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_ceiling text := coalesce(nullif(btrim(coalesce(p_confidentiality_ceiling, '')), ''), 'standard');
  v_role public.app_role;
  v_allowed jsonb;
  new_id bigint;
begin
  perform public._require_permission('case.grant_access');
  if p_user_id is null or v_reason = '' or jsonb_array_length(v_scopes) = 0
     or v_ceiling not in ('standard', 'restricted', 'highly_restricted') then
    raise exception 'User, permitted scopes, confidentiality ceiling, and reason are required.';
  end if;
  if not exists (select 1 from public.concerns where id = p_concern_id) then
    raise exception 'Concern not found.' using errcode = 'P0002';
  end if;
  select role into v_role from public.profiles where id = p_user_id;
  if not found then
    raise exception 'Staff user not found.';
  end if;
  v_allowed := public._allowed_scopes(v_role);
  if jsonb_array_length(v_allowed) = 0
     or exists (select 1 from jsonb_array_elements_text(v_scopes) s where not v_allowed ? s) then
    raise exception 'One or more scopes are not permitted for the selected role.';
  end if;

  update public.case_access
     set revoked_at = now(), revoked_by = auth.uid(), revocation_reason = 'Replaced by a new access grant'
   where concern_id = p_concern_id and user_id = p_user_id and revoked_at is null;
  insert into public.case_access (concern_id, user_id, access_role, scopes, confidentiality_ceiling,
                                  granted_by, expires_at, reason)
  values (p_concern_id, p_user_id, v_role::text, v_scopes, v_ceiling::public.confidentiality_level,
          auth.uid(), p_expires_at, v_reason)
  returning id into new_id;
  perform public._audit_concern(p_concern_id, 'case_access_granted', 'case_access', new_id::text,
    jsonb_build_object('role', v_role, 'userId', p_user_id, 'scopeCount', jsonb_array_length(v_scopes)));
  return jsonb_build_object('id', new_id, 'userId', p_user_id, 'role', v_role, 'scopes', v_scopes);
end;
$$;

create function public.revoke_case_access(p_concern_id bigint, p_grant_id bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform public._require_permission('case.grant_access');
  if v_reason = '' then
    raise exception 'A revocation reason is required.';
  end if;
  update public.case_access
     set revoked_at = now(), revoked_by = auth.uid(), revocation_reason = v_reason
   where id = p_grant_id and concern_id = p_concern_id and revoked_at is null;
  if not found then
    raise exception 'Active access grant not found.' using errcode = 'P0002';
  end if;
  perform public._audit_concern(p_concern_id, 'case_access_revoked', 'case_access', p_grant_id::text, null);
  return jsonb_build_object('message', 'Case access revoked.');
end;
$$;

-- ---------------------------------------------------------------------------
-- GET /api/governance/cases/:id/workspace
-- ---------------------------------------------------------------------------
create function public.get_case_workspace(p_concern_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_scopes jsonb := public._require_case_scope(p_concern_id);
  payload jsonb;
begin
  select jsonb_build_object('case', jsonb_build_object(
           'id', c.id, 'lifecycleStage', c.lifecycle_stage, 'recordState', c.record_state, 'categoryLabel', cc.label)
           || case when public._scope_has(v_scopes, 'case:summary') then jsonb_build_object('severity', a.severity) else '{}' end)
    into payload
    from public.concerns c
    left join public.concern_categories cc on cc.id = c.category_id
    left join public.concern_assessments a on a.concern_id = c.id
   where c.id = p_concern_id;

  if public._scope_has(v_scopes, 'coordination:read') then
    payload := payload || jsonb_build_object('coordination', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'coordination_type', x.coordination_type, 'contact_method', x.contact_method,
                                          'reason', x.reason, 'coordinated_at', x.coordinated_at, 'delivery_status', x.delivery_status,
                                          'outcome', x.outcome, 'agreed_action', x.agreed_action) order by x.id desc)
        from public.concern_coordination x where x.concern_id = p_concern_id), '[]'::jsonb));
  end if;
  if public._scope_has(v_scopes, 'referral:read') then
    payload := payload || jsonb_build_object('referrals', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'destination_type', x.destination_type, 'destination_name', x.destination_name,
                                          'urgency', x.urgency, 'status', x.status, 'referred_at', x.referred_at,
                                          'accepted_at', x.accepted_at, 'outcome', x.outcome, 'next_action', x.next_action) order by x.id desc)
        from public.concern_referrals x where x.concern_id = p_concern_id), '[]'::jsonb));
  end if;
  if public._scope_has(v_scopes, 'follow_up:read') then
    payload := payload || jsonb_build_object('followUps', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'due_at', x.due_at, 'completed_at', x.completed_at,
                                          'contact_type', x.contact_type, 'status', x.status, 'progress_outcome', x.progress_outcome,
                                          'remaining_risk', x.remaining_risk, 'next_action', x.next_action) order by x.id desc)
        from public.concern_follow_ups x where x.concern_id = p_concern_id), '[]'::jsonb));
  end if;

  perform public._audit_concern(p_concern_id, 'case_view', 'scoped_workspace', null,
    jsonb_build_object('scopeCount', jsonb_array_length(v_scopes)));
  return payload;
end;
$$;

-- ---------------------------------------------------------------------------
-- GET and PATCH /api/governance/cases/:id/procedures/:procedureKey/checkpoints
-- ---------------------------------------------------------------------------
create function public.get_procedure_checkpoints(p_concern_id bigint, p_procedure_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_scopes jsonb := public._require_case_scope(p_concern_id);
begin
  if not public._procedure_allowed(p_procedure_key, v_scopes) then
    raise exception 'This procedure is outside your assigned scope.' using errcode = '42501';
  end if;
  return jsonb_build_object('procedureKey', p_procedure_key, 'checkpoints', coalesce((
    select jsonb_agg(jsonb_build_object(
             'template_id', t.id, 'checkpoint_key', t.checkpoint_key, 'label', t.label,
             'required_for_closure', t.required_for_closure, 'requiredForClosure', t.required_for_closure,
             'completed', coalesce(x.completed, false), 'completion_note', x.completion_note,
             'completed_by', x.completed_by, 'completed_at', x.completed_at)
           order by t.display_order)
      from public.procedure_checkpoint_templates t
      join public.policies_and_procedures pp on pp.id = t.policy_or_procedure_id
      left join public.concern_procedure_checkpoints x on x.template_id = t.id and x.concern_id = p_concern_id
     where pp.key = p_procedure_key), '[]'::jsonb));
end;
$$;

create function public.update_procedure_checkpoint(
  p_concern_id bigint, p_procedure_key text, p_template_id bigint, p_completed boolean, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_completed boolean := coalesce(p_completed, false);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_scopes jsonb;
begin
  if v_completed and v_note is null then
    raise exception 'A completion note is required.';
  end if;
  v_scopes := public._require_case_scope(p_concern_id);
  if not public._procedure_allowed(p_procedure_key, v_scopes) then
    raise exception 'This procedure is outside your assigned scope.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.procedure_checkpoint_templates t
      join public.policies_and_procedures pp on pp.id = t.policy_or_procedure_id
     where t.id = p_template_id and pp.key = p_procedure_key) then
    raise exception 'Procedure checkpoint not found.' using errcode = 'P0002';
  end if;

  insert into public.concern_procedure_checkpoints (concern_id, template_id, completed, completion_note, completed_by, completed_at)
  values (p_concern_id, p_template_id, v_completed, v_note, auth.uid(), case when v_completed then now() end)
  on conflict (concern_id, template_id) do update
     set completed = excluded.completed, completion_note = excluded.completion_note,
         completed_by = excluded.completed_by, completed_at = excluded.completed_at, updated_at = now();
  perform public._audit_concern(p_concern_id, 'procedure_checkpoint_changed', 'procedure_checkpoint', p_template_id::text,
    jsonb_build_object('completed', v_completed, 'procedureKey', p_procedure_key));
  return jsonb_build_object('message', 'Procedure checkpoint updated.');
end;
$$;

-- ---------------------------------------------------------------------------
-- GET /api/governance/cases/:id/audit
-- ---------------------------------------------------------------------------
create function public.get_case_audit(p_concern_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_use_system() then
    raise exception 'You are not allowed to perform this action.' using errcode = '42501';
  end if;
  if public.my_role() not in ('guidance_counselor', 'administrator') then
    perform public._require_case_scope(p_concern_id, 'audit:read');
  end if;
  return jsonb_build_object('events', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', t.id, 'eventType', t.event_type, 'entityType', t.entity_type, 'entityId', t.entity_id,
             'metadata', t.safe_metadata, 'createdAt', t.created_at,
             'actor', case when t.first_name is not null
                        then jsonb_build_object('name', t.first_name || ' ' || t.last_name, 'role', t.role) end)
           order by t.created_at desc, t.id desc)
      from (select ae.id, ae.event_type, ae.entity_type, ae.entity_id, ae.safe_metadata, ae.created_at,
                   p.first_name, p.last_name, p.role
              from public.audit_events ae left join public.profiles p on p.id = ae.actor_id
             where ae.concern_id = p_concern_id
             order by ae.created_at desc, ae.id desc limit 250) t), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- POST /api/governance/cases/:id/client-event
-- ---------------------------------------------------------------------------
create function public.record_case_client_event(p_concern_id bigint, p_event_type text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_event text := btrim(coalesce(p_event_type, ''));
  acc record;
begin
  if v_event not in ('case_print', 'case_export') then
    raise exception 'Unsupported client audit event.';
  end if;
  select * into acc from public._case_scope(p_concern_id);
  if not acc.concern_found then
    raise exception 'Concern not found.' using errcode = 'P0002';
  end if;
  if not acc.authorized or public.my_role() <> 'guidance_counselor' then
    raise exception 'You are not allowed to record this case action.' using errcode = '42501';
  end if;
  perform public._audit_concern(p_concern_id, v_event, 'case_report', null, null);
  return jsonb_build_object('message', 'Audit event recorded.');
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
       and p.proname = any (array['_allowed_scopes', '_case_scope', '_scope_has', '_require_case_scope',
                                  '_procedure_allowed', '_require_permission', '_grant_json'])
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;

  for f in
    select p.oid::regprocedure from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname = any (array['list_specialized_staff', 'get_my_assigned_cases', 'get_case_grants',
                                  'grant_case_access', 'revoke_case_access', 'get_case_workspace',
                                  'get_procedure_checkpoints', 'update_procedure_checkpoint',
                                  'get_case_audit', 'record_case_client_event'])
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
