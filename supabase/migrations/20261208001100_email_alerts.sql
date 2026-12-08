-- Slice 6: counselor alert emails and parent emails.
--
-- Ports these Express pieces (server/services, server/controllers):
--   counselorAlertService.alertCounselorsOfNewConcern
--       -> trigger _queue_counselor_alert() + Edge Function concern-alert,
--          which reads counselor_alert_context() and writes record_counselor_alert()
--   coordinationController.notifyParentWithCoordination (POST /:id/notify-parent)
--       -> Edge Function notify-parent, which calls start_parent_notice() as the
--          counselor and finish_parent_notice() as the service role
--
-- The emails themselves are sent by the Edge Functions over Gmail SMTP. Nothing
-- here sends mail, so a mail outage never blocks a student's submission.

-- pg_net queues HTTP calls from the database and sends them after commit.
-- The test database has no pg_net and stubs the net schema instead.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end;
$$;

-- The Edge Function checks this shared secret on every alert call. It is made
-- here, inside the database, so nobody has to type or copy it. The function's
-- URL differs per project and is added by hand (see supabase/README.md).
do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'concern_alert_secret') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'concern_alert_secret',
      'Shared secret between the concern alert trigger and the concern-alert Edge Function.');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Counselor alert on a new concern
-- ---------------------------------------------------------------------------

-- Runs at commit (deferred), after submit_concern() has written the intake
-- details and any urgent alert. Only concerns submitted through the app (a
-- signed-in caller) are alerted; seeded or imported rows are not. Never raises:
-- like Express, an alert problem must not undo the student's submission.
create function public._queue_counselor_alert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
  v_urgent boolean;
begin
  if auth.uid() is null then
    return null;
  end if;
  begin
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'edge_functions_url';
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'concern_alert_secret';
    if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
      v_urgent := exists (select 1 from public.urgent_alerts ua where ua.concern_id = new.id);
      insert into public.audit_events (actor_id, concern_id, event_type, entity_type, entity_id, safe_metadata)
      values (new.user_id, new.id, 'counselor_alert_email', 'concern', new.id::text,
              jsonb_build_object('urgent', v_urgent, 'sent', false, 'reason', 'not_configured'));
      return null;
    end if;
    perform net.http_post(
      url := rtrim(v_url, '/') || '/concern-alert',
      body := jsonb_build_object('concernId', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-alert-secret', v_secret),
      timeout_milliseconds := 20000);
  exception when others then
    raise warning 'Counselor alert for concern % was not queued: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;

create constraint trigger concerns_counselor_alert
  after insert on public.concerns
  deferrable initially deferred
  for each row execute function public._queue_counselor_alert();

-- What concern-alert needs to send one alert. Returns null for an unknown
-- concern. The email carries no student details (see mailService), so neither
-- does this.
create function public.counselor_alert_context(p_concern_id bigint, p_secret text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_expected text;
  c public.concerns;
begin
  select decrypted_secret into v_expected from vault.decrypted_secrets where name = 'concern_alert_secret';
  if coalesce(v_expected, '') = '' or p_secret is distinct from v_expected then
    raise exception 'Unauthorized.' using errcode = '42501';
  end if;
  select * into c from public.concerns where id = p_concern_id;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'concernId', c.id,
    'submittedAt', c.created_at,
    'urgent', exists (select 1 from public.urgent_alerts ua where ua.concern_id = c.id),
    'counselorEmails', coalesce((
      select jsonb_agg(distinct p.email) from public.profiles p
       where p.role = 'guidance_counselor' and p.account_status = 'active' and coalesce(p.email, '') <> ''),
      '[]'::jsonb));
end;
$$;

-- One audit row per alert attempt, as counselorAlertService wrote. The actor is
-- the student who submitted, as in Express (the request was theirs).
create function public.record_counselor_alert(
  p_concern_id bigint, p_urgent boolean, p_sent boolean, p_reason text) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_events (actor_id, concern_id, event_type, entity_type, entity_id, safe_metadata)
  select c.user_id, c.id, 'counselor_alert_email', 'concern', c.id::text,
         jsonb_build_object('urgent', coalesce(p_urgent, false), 'sent', coalesce(p_sent, false), 'reason', p_reason)
    from public.concerns c where c.id = p_concern_id;
$$;

-- ---------------------------------------------------------------------------
-- Parent email (notify-parent)
-- ---------------------------------------------------------------------------

-- Checks and records the counselor's request, then hands the Edge Function
-- what it needs to send: one pending email coordination record per student
-- (the submitter, then each involved student), as Express did.
create function public.start_parent_notice(
  p_concern_id bigint, p_reason text, p_information_disclosed text, p_authority_or_consent_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.concerns;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_info text := btrim(coalesce(p_information_disclosed, ''));
  v_authority text := btrim(coalesce(p_authority_or_consent_note, ''));
  v_category text;
  v_list jsonb := '[]'::jsonb;
  v_record_id bigint;
  r record;
begin
  perform public._require_case_manager();
  c := public._require_mutable_concern(p_concern_id);
  if v_reason = '' or v_info = '' or v_authority = '' then
    raise exception 'Document the coordination reason, information to disclose, and authority or consent before sending.';
  end if;
  select coalesce(cc.label, c.category::text) into v_category
    from (select 1) one left join public.concern_categories cc on cc.id = c.category_id;

  for r in
    select s.*, nullif(btrim(coalesce(p.parent_email, '')), '') as to_email, p.parent_name as to_name,
           p.first_name || ' ' || p.last_name as student_name
      from (select c.user_id as student_id, 0 as pos, 0::bigint as link_id
            union all
            select cis.user_id, 1, cis.id from public.concern_involved_students cis where cis.concern_id = c.id) s
      join public.profiles p on p.id = s.student_id
     order by s.pos, s.link_id
  loop
    insert into public.concern_coordination
      (concern_id, coordination_type, person_contacted, contact_method, reason, information_disclosed,
       authority_or_consent_note, authorized_by, coordinated_by, delivery_status)
    values (c.id, 'parent', coalesce(r.to_name, 'Parent/Guardian') || coalesce(' <' || r.to_email || '>', ''),
            'email', v_reason, v_info, v_authority, auth.uid(), auth.uid(), 'pending')
    returning id into v_record_id;
    v_list := v_list || jsonb_build_array(jsonb_build_object(
      'coordinationId', v_record_id, 'studentId', r.student_id, 'studentName', r.student_name,
      'parentName', coalesce(r.to_name, 'Parent/Guardian'), 'parentEmail', r.to_email));
  end loop;

  perform public._audit_concern(c.id, 'parent_disclosure', 'coordination', null,
    jsonb_build_object('recipients', jsonb_array_length(v_list)));
  return jsonb_build_object(
    'concernTitle', c.title, 'categoryLabel', v_category,
    'counselorName', public._person_name(auth.uid()), 'recipients', v_list);
end;
$$;

-- Records how one parent email went. Only a pending email record from
-- start_parent_notice can be finished, and only once. A sent email tells the
-- student, with Express's wording.
create function public.finish_parent_notice(
  p_coordination_id bigint, p_student_id uuid, p_sent boolean, p_error text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  x public.concern_coordination;
  v_title text;
begin
  update public.concern_coordination
     set delivery_status = case when p_sent then 'sent' else 'failed' end::public.delivery_status,
         coordinated_at = now(),
         delivery_error = case when p_sent then null else coalesce(nullif(btrim(coalesce(p_error, '')), ''), 'Email was not sent.') end,
         updated_at = now()
   where id = p_coordination_id and delivery_status = 'pending'
     and coordination_type = 'parent' and contact_method = 'email'
  returning * into x;
  if x.id is null then
    raise exception 'Coordination record not found.' using errcode = 'P0002';
  end if;
  if p_sent then
    select title into v_title from public.concerns where id = x.concern_id;
    perform public._notify_concern(p_student_id, x.concern_id,
      'Your parent/guardian has been contacted by the Guidance Office about: ' || v_title, 'info');
  end if;
  return jsonb_build_object('coordination', public._coordination_json(x));
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function public._queue_counselor_alert() from public, anon, authenticated, service_role;

revoke execute on function public.start_parent_notice(bigint, text, text, text) from public, anon;
grant execute on function public.start_parent_notice(bigint, text, text, text) to authenticated;

revoke execute on function public.counselor_alert_context(bigint, text) from public, anon, authenticated;
revoke execute on function public.record_counselor_alert(bigint, boolean, boolean, text) from public, anon, authenticated;
revoke execute on function public.finish_parent_notice(bigint, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.counselor_alert_context(bigint, text) to service_role;
grant execute on function public.record_counselor_alert(bigint, boolean, boolean, text) to service_role;
grant execute on function public.finish_parent_notice(bigint, uuid, boolean, text) to service_role;
