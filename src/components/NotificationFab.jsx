import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import {
  getMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../lib/notifications'
import { useLiveTopic } from '../context/LiveUpdatesContext'
import { useAuth } from '../context/AuthContext'
import { concernLink } from '../lib/concernLink'

const STATUS_TEXT_COLORS = {
  pending: 'text-gray-800',
  read: 'text-blue-800',
  in_review: 'text-yellow-800',
  resolved: 'text-green-800',
}

const getNotificationStatus = (notification) => {
  const explicitStatus = notification.status || notification.concernStatus || notification.newStatus
  if (STATUS_TEXT_COLORS[explicitStatus]) return explicitStatus

  const message = String(notification.message || '').toLowerCase()
  if (message.includes('resolved') || message.includes('restored to resolved')) return 'resolved'
  if (message.includes('in progress') || message.includes('in review') || message.includes('restored to in progress')) return 'in_review'
  if (message.includes('read by the guidance counselor') || message.includes('restored to read')) return 'read'
  return 'pending'
}

// Rendered once, in the root layout (App.jsx). visible is false on pages
// without PageBackground; the bell stays mounted there, so its list isn't
// reloaded on every page change.
const NotificationFab = ({ visible = true }) => {
  const [unreadCount, setUnreadCount] = useState(0)
  const [notifications, setNotifications] = useState([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const { user } = useAuth()
  // Students and the guidance counselor have a dashboard that opens a concern.
  const linkFor = (notification) => concernLink(user?.role, notification.concernId)

  // A new notification, an announcement from another screen, a reconnect or
  // the tab waking up reloads the list.
  useLiveTopic('notifications', () => refresh(false))

  useEffect(() => {
    if (!visible) setOpen(false)
  }, [visible])

  useEffect(() => {
    refresh()
  }, [])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  const refresh = async (withPanel = false) => {
    try {
      setLoading(withPanel)
      const result = await getMyNotifications()
      setUnreadCount(result?.unreadCount || 0)
      setNotifications(result?.notifications || [])
    } catch (e) {
      // Silent fail; UI should not break
      // console.error(e)
    } finally {
      setLoading(false)
    }
  }

  const markAsRead = async (id) => {
    try {
      await markNotificationRead(id)
      refresh()
    } catch (e) {
      // ignore
    }
  }

  const markAllAsRead = async () => {
    try {
      await markAllNotificationsRead()
      refresh()
    } catch (e) {
      // ignore
    }
  }

  if (!visible) return null

  return (
    <>
      {open && (
        <>
          <div
            className="fixed inset-0 z-30 bg-black/0"
            onClick={() => setOpen(false)}
          />
          <div className="fixed bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4rem)] right-4 z-40 w-[22rem] max-w-[calc(100vw-2rem)] sm:bottom-24 sm:right-6">
            <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden">
              <div className="p-4 flex items-center justify-between bg-gradient-to-r from-primary-50 to-white">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-full bg-primary-600 flex items-center justify-center shadow-md">
                    <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                    </svg>
                  </div>
                  <h3 className="font-bold text-gray-800">Notifications</h3>
                </div>
                <div className="flex items-center gap-2">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllAsRead}
                      className="min-h-[40px] rounded-lg px-3 text-xs font-semibold text-primary-600 transition hover:bg-primary-50 hover:text-primary-700"
                    >
                      Mark all read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => refresh(true)}
                    className="min-h-[40px] rounded-lg px-3 text-xs text-gray-500 transition hover:bg-gray-100 hover:text-gray-700"
                    aria-label="Refresh notifications"
                  >
                    {loading ? 'Refreshing…' : 'Refresh'}
                  </button>
                </div>
              </div>
              <div className="max-h-[min(24rem,60dvh)] overflow-y-auto">
                {notifications.length === 0 ? (
                  <p className="p-6 text-center text-gray-500 text-sm">You have no notifications yet.</p>
                ) : (
                  notifications.map((n) => (
                    <button
                      type="button"
                      key={n.id}
                      onClick={() => {
                        if (!n.read) markAsRead(n.id)
                        const link = linkFor(n)
                        if (link) {
                          setOpen(false)
                          navigate(link)
                        }
                      }}
                      className={`block w-full text-left px-4 py-3 border-b cursor-pointer transition ${n.urgent
                        ? 'border-red-200 bg-red-50 hover:bg-red-100'
                        : !n.read ? 'border-gray-100 bg-primary-50/60 hover:bg-primary-50' : 'border-gray-100 hover:bg-gray-50'
                        }`}
                    >
                      {/* Spans, not divs/ps: a button may only hold phrasing content. */}
                      <span className="flex items-start gap-3">
                        <span aria-hidden="true" className={`mt-1 block shrink-0 w-2.5 h-2.5 rounded-full ${n.urgent ? 'bg-red-600' : n.read ? 'bg-gray-300' : 'bg-primary-500'}`} />
                        <span className="block flex-1">
                          {n.urgent && <span className="mb-1 inline-flex rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">URGENT</span>}
                          <span className={`block text-sm ${STATUS_TEXT_COLORS[getNotificationStatus(n)]}`}>{n.message}</span>
                          <span className="block text-[11px] text-gray-500 mt-1">
                            {new Date(n.createdAt).toLocaleString()}
                          </span>
                          {linkFor(n)
                            ? <span className="sr-only">{n.read ? 'Select to open the concern.' : 'Unread. Select to open the concern.'}</span>
                            : !n.read && <span className="sr-only">Unread. Select to mark as read.</span>}
                        </span>
                        {linkFor(n) && <ChevronRight aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}

      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-40 w-14 h-14 sm:bottom-6 sm:right-6 rounded-full shadow-2xl bg-gradient-to-br from-primary-600 to-primary-700 hover:from-primary-700 hover:to-primary-800 active:scale-95 transition transform"
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-expanded={open}
      >
        <div className="relative w-full h-full flex items-center justify-center">
          <svg className="w-7 h-7 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
          </svg>
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-red-500 text-white text-[11px] leading-5 text-center font-bold">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </div>
      </button>
    </>
  )
}

export default NotificationFab

