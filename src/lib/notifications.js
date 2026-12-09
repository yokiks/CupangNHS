import { rpc } from './supabase'

// In-app notifications (slice 5). The database functions live in
// supabase/migrations/20261208000900_notifications.sql. Live updates (a new
// notification, a changed concern, a new message) come from the live-updates
// module: see src/context/LiveUpdatesContext.jsx.

// { notifications: [{ id, concernId, urgentAlertId, urgent, message, type, read, createdAt }], unreadCount }
export const getMyNotifications = () => rpc('get_my_notifications')

export const markNotificationRead = id => rpc('mark_notification_read', { p_id: id })

export const markAllNotificationsRead = () => rpc('mark_all_notifications_read')
