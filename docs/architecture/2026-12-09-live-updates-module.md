# ADR: Live-updates module

- **Date:** 2026-12-09
- **Status:** Accepted. Built in two PRs (see Delivery).
- **Source:** candidate 3 of [the architecture review](2026-12-08-architecture-review.html). The review says this module would fix "a stale channel after a user switch". That didn't hold up: each caller already reads the session when it opens its channel. So it isn't a reason for this work.

## Context

Screens learn that their data changed in three overlapping ways:

1. **Realtime channels.** `lib/notifications.js` has `listen()`, wrapped by `onMyNotifications`, `onConcernActivity` and `onConcernMessages`. Each caller opens its own channel: the bell (`NotificationFab`), `ConcernList`, and `MessageThread` (one per open thread).
2. **Polling.** The bell also reloads every 30 seconds.
3. **Five window events:**

   | Event | Sent by | Heard by |
   |---|---|---|
   | `notifications:refresh` | ConcernList (2 places), the case workspace (`emit` in `CaseContext`) | the bell |
   | `notifications:push` | ConcernForm: a local "Concern submitted" bell item | the bell |
   | `concerns:refresh` | Dashboard | ConcernList |
   | `followups:refresh` | the case workspace | FollowUpQueue |
   | `concern:messages-read` | MessageThread | ConcernList (unread badge) |

Problems:

- The bell is rendered inside `PageBackground`, and every page renders its own `PageBackground`. So every page change opens a new channel, starts a new timer and reloads the notifications.
- `submit_concern` only notifies counselors. The student's "Concern submitted" bell item exists only in the browser, so it disappears on the bell's next reload.
- A counselor with the dashboard and a thread open holds three channels. The free Supabase plan limits Realtime connections.

## Decision

1. **Scope:** Realtime, polling and the five window events. Dashboard's `refreshKey` props (ConcernList, PendingRegistrations, RevalidationReview) stay as they are.
2. **Topics are named after the data:** `notifications`, `concerns`, `messages:<concernId>`, `followups`. A screen subscribes to the data it shows. Realtime changes and in-app announcements both feed the same topics.
3. **One Realtime channel per signed-in user:**

   | Realtime change | Topics announced |
   |---|---|
   | `notifications` INSERT, `user_id=eq.<me>` | `notifications`, `concerns` |
   | `concerns` INSERT and UPDATE | `concerns` |
   | `concern_messages` INSERT | `messages:<row.concern_id>`, `concerns` |

   Message threads don't get their own channel: their topic comes from the payload's `concern_id`. `followups` is local only. DELETE events aren't subscribed to, because Realtime doesn't apply row-level security to them.
4. **Polling goes.** Every topic that has a subscriber is announced when the channel reconnects after a drop (it reaches `SUBSCRIBED` again), and when the browser tab regains focus or becomes visible.
5. **Placement:** `LiveUpdatesProvider` sits inside `AuthProvider`, keyed on the user's id, so each signed-in user gets exactly one channel. The bell moves out of `PageBackground` into the root layout (`App.jsx`), where it stays mounted across page changes. It still shows only for a signed-in user, on pages that render `PageBackground`. `PageBackground` now only asks the root layout to show it.
6. **The local "Concern submitted" bell item is removed.** The toast already confirms the submission. No migration.
7. **Urgent-alert acknowledgements arriving live are out of scope.** `urgent_alerts` isn't added to the Realtime publication.
8. **Handlers get no payload.** A handler call just means "your data changed, reload it".
9. **Merging:** announcements of the same topic within 250 ms become one handler call, made when the 250 ms are up.
10. **`concern:messages-read` is removed.** MessageThread announces `concerns` after it marks a thread read, and ConcernList reloads its unread counts from the server. That reload is quiet: the list stays on screen instead of turning into the spinner, and a failed background reload leaves it as it was.
11. **Construction:** `createLiveUpdates({ db, clock?, onWake? })` is plain JS that can be tested without React. The provider exposes `useLiveTopic(topic, handler)` and `useAnnounce()`. `src/test/fakeSupabase.js` gets a fake Realtime channel, so tests can fire changes and simulate a reconnect, plus a fake clock.

### Interface

| Member | What it does |
|---|---|
| `createLiveUpdates({ db, clock, onWake })` | `db`: a Supabase client (`channel`, `removeChannel`). `clock`: `{ setTimeout, clearTimeout }`, the real timers by default. `onWake(callback)`: calls `callback` when the tab regains focus or becomes visible, and returns a function that stops it. The default listens on `window` and `document`. |
| `connect(userId)` | Opens the user's one channel and starts listening for wake-ups. Calling it again first closes what is open. |
| `disconnect()` | Closes the channel and stops listening for wake-ups. Pending handler calls are dropped. |
| `subscribe(topic, handler)` | Calls `handler()` whenever `topic` changes. Returns a function that unsubscribes. |
| `announce(topic)` | Tells every subscriber of `topic` that its data changed. Works whether or not a channel is open. |
| `useLiveTopic(topic, handler)` | React hook around `subscribe`. Always calls the latest `handler`. A falsy `topic` subscribes to nothing. |
| `useAnnounce()` | React hook that returns `announce`. |

## Delivery

1. **PR 1:** this ADR, the module, the provider, the fake channel and clock, and tests. The bell moves to the root layout, switches to `useLiveTopic('notifications')`, and the 30-second poll goes. This PR alone stops the bell restarting on every page change. The window events still reach the bell until PR 2.
2. **PR 2:** every remaining window event and every `onMyNotifications`, `onConcernActivity` and `onConcernMessages` call is replaced. That leaves only the RPC helpers in `lib/notifications.js`. CaseContext's `emit: emitWindowEvent` becomes `announce`. The local `notifications:push` item and `concern:messages-read` are removed.

## Rejected alternatives

- **Topics named after events** (`concern:submitted`, `message:new`, …). Every screen would have to know every event that can change its data. Topics named after the data put that knowledge in one routing table.
- **A channel per message thread.** It costs a Realtime connection per open thread on a plan that limits them. The thread's topic can be routed from the payload instead.
- **Keeping polling as a safety net.** A reconnect or tab wake-up already catches what a dropped connection missed. A poll adds a request every 30 seconds per open tab, for nothing.
- **A hook-only module.** The merging, routing and reconnect rules would need React to test. It also breaks the factory and fake-client pattern of the account and case workspace modules.
- **Making the student's bell item real with a migration.** The toast already confirms the submission. A stored notification would add a migration and a row per concern for nothing new.
- **Publishing `urgent_alerts`.** Only the counselor acknowledges alerts, on the screen that already reloads after doing so. Live delivery to other screens isn't needed yet.
