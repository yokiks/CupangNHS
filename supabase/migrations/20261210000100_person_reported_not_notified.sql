-- A student listed as the person reported (alleged_respondent) is no longer
-- told about the case automatically:
--
-- * update_concern_status no longer sends them a status-update notification.
-- * start_parent_notice no longer emails their parent/guardian. That email
--   names the concern's title, which is in the reporter's own words. The
--   counselor can still contact that family through a documented
--   coordination record (add_coordination).
--
-- The role used is the one the counselor confirmed, or else the one the
-- reporter chose. Affected students, witnesses and "other / unsure" are
-- unchanged. Both functions are otherwise as in 20261208000800 and
-- 20261208001100; their grants carry over.

create or replace function public.update_concern_status(p_concern_id bigint, p_status text) returns jsonb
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
  for person in select user_id from public.concern_involved_students
                 where concern_id = c.id
                   and coalesce(confirmed_role, submitted_role) <> 'alleged_respondent' loop
    perform public._notify_concern(person, c.id,
      'A concern in which you are listed has a status update: ' || status_message);
  end loop;
  return public._concern_json(c);
end;
$$;

create or replace function public.start_parent_notice(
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
            select cis.user_id, 1, cis.id from public.concern_involved_students cis
             where cis.concern_id = c.id
               and coalesce(cis.confirmed_role, cis.submitted_role) <> 'alleged_respondent') s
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
