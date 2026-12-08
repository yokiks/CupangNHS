import { supabase, rpc } from './supabase'

// In-app notifications and live updates on Supabase (slice 5). The database
// functions live in supabase/migrations/20261208000900_notifications.sql.
// Supabase Realtime replaces the Express SSE stream (/api/concerns/events).

// { notifications: [{ id, concernId, urgentAlertId, urgent, message, type, read, createdAt }], unreadCount }
export const getMyNotifications = () => rpc('get_my_notifications')

export const markNotificationRead = id => rpc('mark_notification_read', { p_id: id })

export const markAllNotificationsRead = () => rpc('mark_all_notifications_read')

let channelCount = 0

// Opens one Realtime channel for the signed-in user. changesFor(userId)
// returns [{ table, event, filter? }]; onChange gets each payload. Realtime
// only delivers rows the user's select policies allow. Returns a function
// that closes the channel.
const listen = (changesFor, onChange) => {
  let channel = null
  let closed = false
  supabase.auth.getSession().then(({ data }) => {
    const userId = data.session?.user?.id
    if (closed || !userId) return
    channel = supabase.channel(`live-${userId}-${++channelCount}`)
    for (const { table, event, filter } of changesFor(userId)) {
      channel.on('postgres_changes', { event, schema: 'public', table, ...(filter ? { filter } : {}) }, onChange)
    }
    channel.subscribe()
  }).catch(() => {})
  return () => {
    closed = true
    if (channel) supabase.removeChannel(channel)
  }
}

// A new notification for me (was the notification:new event).
export const onMyNotifications = onChange => listen(
  userId => [{ table: 'notifications', event: 'INSERT', filter: `user_id=eq.${userId}` }],
  onChange,
)

// A new message in one concern's thread (was concern:message).
export const onConcernMessages = (concernId, onChange) => listen(
  () => [{ table: 'concern_messages', event: 'INSERT', filter: `concern_id=eq.${Number(concernId)}` }],
  onChange,
)

// Anything that can change a concern list: a concern created or updated, a
// new message, or a notification for me (was concern:new, concern:statusUpdate,
// concern:archived and concern:message). Urgent-alert acknowledgements touch
// only urgent_alerts, which isn't published, so they don't arrive live.
export const onConcernActivity = onChange => listen(
  userId => [
    // Not DELETE: Realtime doesn't apply row-level security to deletes.
    { table: 'concerns', event: 'INSERT' },
    { table: 'concerns', event: 'UPDATE' },
    { table: 'concern_messages', event: 'INSERT' },
    { table: 'notifications', event: 'INSERT', filter: `user_id=eq.${userId}` },
  ],
  onChange,
)
