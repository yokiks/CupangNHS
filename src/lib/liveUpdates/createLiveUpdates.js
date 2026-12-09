// Live updates: tells screens that the data they show changed. See
// docs/architecture/2026-12-09-live-updates-module.md.
//
// createLiveUpdates({ db, clock, onWake }) takes its dependencies so tests can
// pass fakes; LiveUpdatesProvider (src/context/LiveUpdatesContext.jsx) builds
// the real one.
//   db      a Supabase client (channel, removeChannel)
//   clock   { setTimeout, clearTimeout }
//   onWake  (callback) => stop: calls callback when the tab regains focus or
//           becomes visible
//
// Topics are named after the data: notifications, concerns, followups and
// messages:<concernId>. Handlers get no payload: a call means "reload".

// Announcements of one topic within this many milliseconds become one call.
export const MERGE_MS = 250

// What each Realtime change announces. Not DELETE: Realtime doesn't apply
// row-level security to deletes.
const changesFor = (userId) => [
  { event: 'INSERT', table: 'notifications', filter: `user_id=eq.${userId}`, topics: () => ['notifications', 'concerns'] },
  { event: 'INSERT', table: 'concerns', topics: () => ['concerns'] },
  { event: 'UPDATE', table: 'concerns', topics: () => ['concerns'] },
  {
    event: 'INSERT',
    table: 'concern_messages',
    topics: (row) => (row?.concern_id == null ? ['concerns'] : [`messages:${row.concern_id}`, 'concerns']),
  },
]

const browserWake = (callback) => {
  if (typeof window === 'undefined') return () => {}
  const onVisible = () => {
    if (document.visibilityState === 'visible') callback()
  }
  window.addEventListener('focus', callback)
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    window.removeEventListener('focus', callback)
    document.removeEventListener('visibilitychange', onVisible)
  }
}

const realClock = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id),
}

let channelCount = 0

export const createLiveUpdates = ({ db, clock = realClock, onWake = browserWake }) => {
  const handlers = new Map() // topic -> Set of handlers
  const pending = new Map() // topic -> timer id
  let connection = null // { channel, stopWake }

  const deliver = (topic) => {
    pending.delete(topic)
    for (const handler of [...(handlers.get(topic) || [])]) {
      try {
        handler()
      } catch (error) {
        console.error(`Live update handler for ${topic} failed:`, error)
      }
    }
  }

  const announce = (topic) => {
    if (!handlers.get(topic)?.size || pending.has(topic)) return
    pending.set(topic, clock.setTimeout(() => deliver(topic), MERGE_MS))
  }

  const announceAll = () => [...handlers.keys()].forEach(announce)

  const subscribe = (topic, handler) => {
    if (!handlers.has(topic)) handlers.set(topic, new Set())
    handlers.get(topic).add(handler)
    return () => {
      const set = handlers.get(topic)
      if (!set) return
      set.delete(handler)
      if (set.size === 0) handlers.delete(topic)
    }
  }

  const disconnect = () => {
    if (connection) {
      const { channel, stopWake } = connection
      connection = null
      stopWake()
      Promise.resolve(db.removeChannel(channel)).catch(() => {})
    }
    pending.forEach((id) => clock.clearTimeout(id))
    pending.clear()
  }

  const connect = (userId) => {
    disconnect()
    const current = {}
    const isCurrent = () => connection === current
    const channel = db.channel(`live-${userId}-${++channelCount}`)
    for (const { event, table, filter, topics } of changesFor(userId)) {
      channel.on(
        'postgres_changes',
        { event, schema: 'public', table, ...(filter ? { filter } : {}) },
        (payload) => {
          if (isCurrent()) topics(payload?.new).forEach(announce)
        }
      )
    }
    current.channel = channel
    current.stopWake = onWake(() => {
      if (isCurrent()) announceAll()
    })
    connection = current

    // The first SUBSCRIBED is the initial join: screens load their data on
    // mount. A later one is a rejoin after a drop, which may have missed
    // changes, so every topic reloads.
    let joined = false
    channel.subscribe((status) => {
      if (!isCurrent() || status !== 'SUBSCRIBED') return
      if (joined) announceAll()
      joined = true
    })
  }

  return { connect, disconnect, subscribe, announce }
}
