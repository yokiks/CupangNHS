import { describe, expect, it, vi } from 'vitest'
import { fakeClock, fakeSupabase } from '../../test/fakeSupabase'
import { createLiveUpdates, MERGE_MS } from './createLiveUpdates'

// A fake tab: wake() fires every callback registered with onWake.
const fakeTab = () => {
  const callbacks = new Set()
  return {
    onWake: (callback) => {
      callbacks.add(callback)
      return () => callbacks.delete(callback)
    },
    wake: () => callbacks.forEach((callback) => callback()),
    listeners: () => callbacks.size,
  }
}

const setup = () => {
  const db = fakeSupabase()
  const clock = fakeClock()
  const tab = fakeTab()
  const live = createLiveUpdates({ db, clock, onWake: tab.onWake })
  return { db, clock, tab, live }
}

describe('announce', () => {
  it('calls the topic’s handlers once the merge window is up, with no payload', () => {
    const { live, clock } = setup()
    const handler = vi.fn()
    live.subscribe('followups', handler)

    live.announce('followups')
    expect(handler).not.toHaveBeenCalled()
    clock.advance(MERGE_MS)
    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledWith()
  })

  it('merges announcements of a topic within the window into one call', () => {
    const { live, clock } = setup()
    const handler = vi.fn()
    live.subscribe('concerns', handler)

    live.announce('concerns')
    clock.advance(100)
    live.announce('concerns')
    live.announce('concerns')
    clock.advance(MERGE_MS)
    expect(handler).toHaveBeenCalledTimes(1)

    live.announce('concerns')
    clock.advance(MERGE_MS)
    expect(handler).toHaveBeenCalledTimes(2)
  })

  it('keeps topics apart', () => {
    const { live, clock } = setup()
    const concerns = vi.fn()
    const followups = vi.fn()
    live.subscribe('concerns', concerns)
    live.subscribe('followups', followups)

    live.announce('concerns')
    clock.advance(MERGE_MS)
    expect(concerns).toHaveBeenCalledTimes(1)
    expect(followups).not.toHaveBeenCalled()
  })

  it('calls every handler of a topic, and stops calling one after it unsubscribes', () => {
    const { live, clock } = setup()
    const first = vi.fn()
    const second = vi.fn()
    const stopFirst = live.subscribe('concerns', first)
    live.subscribe('concerns', second)

    live.announce('concerns')
    clock.advance(MERGE_MS)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)

    stopFirst()
    live.announce('concerns')
    clock.advance(MERGE_MS)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(2)
  })

  it('does nothing for a topic nobody listens to', () => {
    const { live, clock } = setup()
    live.announce('concerns')
    expect(clock.pending()).toBe(0)
  })

  it('keeps calling the other handlers when one throws', () => {
    const { live, clock } = setup()
    const after = vi.fn()
    live.subscribe('concerns', () => { throw new Error('boom') })
    live.subscribe('concerns', after)

    live.announce('concerns')
    clock.advance(MERGE_MS)
    expect(after).toHaveBeenCalledTimes(1)
  })
})

describe('connect', () => {
  it('opens one channel for the user with the three changes', () => {
    const { live, db } = setup()
    live.connect('u1')

    expect(db.channels).toHaveLength(1)
    expect(db.channels[0].bindings.map((binding) => binding.filter)).toEqual([
      { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.u1' },
      { event: 'INSERT', schema: 'public', table: 'concerns' },
      { event: 'UPDATE', schema: 'public', table: 'concerns' },
      { event: 'INSERT', schema: 'public', table: 'concern_messages' },
    ])
  })

  it('closes the open channel before opening another', () => {
    const { live, db } = setup()
    live.connect('u1')
    const first = db.channels[0]
    live.connect('u1')
    expect(db.channels).toHaveLength(1)
    expect(db.channels[0]).not.toBe(first)
    expect(first.status).toBe('CLOSED')
  })

  it('routes a notification for me to notifications and concerns', () => {
    const { live, db, clock } = setup()
    const notifications = vi.fn()
    const concerns = vi.fn()
    live.subscribe('notifications', notifications)
    live.subscribe('concerns', concerns)
    live.connect('u1')

    db.realtime.change({ table: 'notifications', eventType: 'INSERT', new: { user_id: 'u1' } })
    clock.advance(MERGE_MS)
    expect(notifications).toHaveBeenCalledTimes(1)
    expect(concerns).toHaveBeenCalledTimes(1)
  })

  it('ignores another user’s notification', () => {
    const { live, db, clock } = setup()
    const notifications = vi.fn()
    live.subscribe('notifications', notifications)
    live.connect('u1')

    db.realtime.change({ table: 'notifications', eventType: 'INSERT', new: { user_id: 'u2' } })
    clock.advance(MERGE_MS)
    expect(notifications).not.toHaveBeenCalled()
  })

  it('routes a concern insert or update to concerns only', () => {
    const { live, db, clock } = setup()
    const concerns = vi.fn()
    const notifications = vi.fn()
    live.subscribe('concerns', concerns)
    live.subscribe('notifications', notifications)
    live.connect('u1')

    db.realtime.change({ table: 'concerns', eventType: 'INSERT', new: { id: 1 } })
    clock.advance(MERGE_MS)
    db.realtime.change({ table: 'concerns', eventType: 'UPDATE', new: { id: 1 } })
    clock.advance(MERGE_MS)
    expect(concerns).toHaveBeenCalledTimes(2)
    expect(notifications).not.toHaveBeenCalled()
  })

  it('routes a new message to its own thread and to concerns', () => {
    const { live, db, clock } = setup()
    const thread7 = vi.fn()
    const thread8 = vi.fn()
    const concerns = vi.fn()
    live.subscribe('messages:7', thread7)
    live.subscribe('messages:8', thread8)
    live.subscribe('concerns', concerns)
    live.connect('u1')

    db.realtime.change({ table: 'concern_messages', eventType: 'INSERT', new: { concern_id: 7 } })
    clock.advance(MERGE_MS)
    expect(thread7).toHaveBeenCalledTimes(1)
    expect(thread8).not.toHaveBeenCalled()
    expect(concerns).toHaveBeenCalledTimes(1)
  })

  it('merges a Realtime change with an announcement of the same topic', () => {
    const { live, db, clock } = setup()
    const concerns = vi.fn()
    live.subscribe('concerns', concerns)
    live.connect('u1')

    live.announce('concerns')
    db.realtime.change({ table: 'concerns', eventType: 'UPDATE', new: { id: 1 } })
    clock.advance(MERGE_MS)
    expect(concerns).toHaveBeenCalledTimes(1)
  })
})

describe('catching up', () => {
  it('does not announce on the first SUBSCRIBED', () => {
    const { live, clock } = setup()
    const concerns = vi.fn()
    live.subscribe('concerns', concerns)
    live.connect('u1')
    clock.advance(MERGE_MS)
    expect(concerns).not.toHaveBeenCalled()
  })

  it('announces every subscribed topic when the channel reconnects', () => {
    const { live, db, clock } = setup()
    const handlers = { notifications: vi.fn(), concerns: vi.fn(), 'messages:7': vi.fn(), followups: vi.fn() }
    Object.entries(handlers).forEach(([topic, handler]) => live.subscribe(topic, handler))
    live.connect('u1')

    db.realtime.reconnect()
    clock.advance(MERGE_MS)
    Object.values(handlers).forEach((handler) => expect(handler).toHaveBeenCalledTimes(1))
  })

  it('announces every subscribed topic when the tab wakes up', () => {
    const { live, tab, clock } = setup()
    const notifications = vi.fn()
    const thread = vi.fn()
    live.subscribe('notifications', notifications)
    live.subscribe('messages:7', thread)
    live.connect('u1')

    tab.wake()
    clock.advance(MERGE_MS)
    expect(notifications).toHaveBeenCalledTimes(1)
    expect(thread).toHaveBeenCalledTimes(1)
  })
})

describe('disconnect', () => {
  it('closes the channel, stops listening for wake-ups and drops pending calls', () => {
    const { live, db, tab, clock } = setup()
    const concerns = vi.fn()
    live.subscribe('concerns', concerns)
    live.connect('u1')
    const channel = db.channels[0]
    live.announce('concerns')

    live.disconnect()
    expect(db.channels).toHaveLength(0)
    expect(channel.status).toBe('CLOSED')
    expect(tab.listeners()).toBe(0)
    clock.advance(MERGE_MS)
    expect(concerns).not.toHaveBeenCalled()
  })

  it('ignores changes and status reports from a closed channel', () => {
    const { live, db, clock } = setup()
    const concerns = vi.fn()
    live.subscribe('concerns', concerns)
    live.connect('u1')
    const channel = db.channels[0]
    live.disconnect()

    channel.bindings.forEach(({ callback }) => callback({ table: 'concerns', eventType: 'UPDATE', new: {} }))
    channel.report('SUBSCRIBED')
    clock.advance(MERGE_MS)
    expect(concerns).not.toHaveBeenCalled()
  })

  it('can connect again afterwards', () => {
    const { live, db, clock } = setup()
    const concerns = vi.fn()
    live.subscribe('concerns', concerns)
    live.connect('u1')
    live.disconnect()
    live.connect('u1')

    db.realtime.change({ table: 'concerns', eventType: 'INSERT', new: { id: 2 } })
    clock.advance(MERGE_MS)
    expect(concerns).toHaveBeenCalledTimes(1)
  })
})
