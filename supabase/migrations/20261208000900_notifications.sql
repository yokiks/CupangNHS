-- Slice 5: in-app notifications and live updates.
--
-- Ports server/controllers/notificationController.js. The rows themselves are
-- written by the slice 3 and 4 functions through _notify_concern().
--
-- Live updates: Supabase Realtime replaces the Express SSE stream
-- (/api/concerns/events). The app listens for:
--   * inserts into notifications for the signed-in user (was notification:new)
--   * inserts into concern_messages (was concern:message)
--   * inserts and updates on concerns (was concern:new, concern:statusUpdate
--     and concern:archived)
-- Realtime only delivers a row to a subscriber whose select policies allow
-- it, so students never receive internal notes or other students' concerns.
-- notifications and concern_messages were published in 20261208000300.

alter publication supabase_realtime add table public.concerns;

-- ---------------------------------------------------------------------------
-- get_my_notifications: GET /api/notifications and GET /unread/count in one
-- call. The 50 newest, newest first, in the Express shape. Users who may not
-- use the system get nothing, as the "read own notifications" policy gives.
-- ---------------------------------------------------------------------------
create function public.get_my_notifications() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  note_list jsonb;
  unread_total integer;
begin
  if me is null or not public.can_use_system() then
    return jsonb_build_object('notifications', '[]'::jsonb, 'unreadCount', 0);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id,
           'concernId', x.concern_id,
           'urgentAlertId', x.urgent_alert_id,
           'urgent', x.urgent_alert_id is not null,
           'message', x.message,
           'type', x.type,
           'read', x.read_flag,
           'createdAt', x.created_at
         ) order by x.created_at desc, x.id desc), '[]'::jsonb)
    into note_list
    from (select * from public.notifications n
           where n.user_id = me
           order by n.created_at desc, n.id desc
           limit 50) x;

  select count(*) into unread_total
    from public.notifications n where n.user_id = me and not n.read_flag;

  return jsonb_build_object('notifications', note_list, 'unreadCount', unread_total);
end;
$$;

-- PATCH /api/notifications/:id/read. Like Express, an id that isn't yours
-- changes nothing and still answers with the success message.
create function public.mark_notification_read(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications n set read_flag = true
   where n.id = p_id and n.user_id = auth.uid() and not n.read_flag;
  return jsonb_build_object('message', 'Notification marked as read.');
end;
$$;

-- PATCH /api/notifications/read-all
create function public.mark_all_notifications_read() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications n set read_flag = true
   where n.user_id = auth.uid() and not n.read_flag;
  return jsonb_build_object('message', 'All notifications marked as read.');
end;
$$;

revoke execute on function
  public.get_my_notifications(),
  public.mark_notification_read(bigint),
  public.mark_all_notifications_read()
from public, anon;
grant execute on function
  public.get_my_notifications(),
  public.mark_notification_read(bigint),
  public.mark_all_notifications_read()
to authenticated;
