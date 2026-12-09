// Links that open one concern on the dashboard, used by the notification
// bell: /dashboard?concern=<id>. The student and counselor dashboards read the
// parameter, open that concern, then remove it from the address.

const ROLES_WITH_CONCERN_VIEW = new Set(['student', 'guidance_counselor'])

export const CONCERN_PARAM = 'concern'

// The link for a role and concern, or null when that role's dashboard can't
// open one or there is no concern.
export const concernLink = (role, concernId) => {
  const id = Number(concernId)
  if (!ROLES_WITH_CONCERN_VIEW.has(role) || !Number.isInteger(id) || id <= 0) return null
  return `/dashboard?${CONCERN_PARAM}=${id}`
}

// The concern id in a link's search parameters, or null.
export const concernIdFrom = (searchParams) => {
  const raw = searchParams.get(CONCERN_PARAM)
  if (!raw || !/^\d+$/.test(raw)) return null
  const id = Number(raw)
  return id > 0 ? id : null
}
