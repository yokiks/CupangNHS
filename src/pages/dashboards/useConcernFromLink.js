import { useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CONCERN_PARAM, concernIdFrom } from '../../lib/concernLink'

// Opens the concern named in /dashboard?concern=<id> (a notification link),
// then removes the parameter, so a reload or the back button doesn't open it
// again and the same notification can be followed a second time.
export const useConcernFromLink = (open) => {
  const [searchParams, setSearchParams] = useSearchParams()
  const openRef = useRef(open)
  useEffect(() => { openRef.current = open }, [open])

  const concernId = concernIdFrom(searchParams)
  const hasParam = searchParams.has(CONCERN_PARAM)

  useEffect(() => {
    if (!hasParam) return
    if (concernId) openRef.current(concernId)
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      next.delete(CONCERN_PARAM)
      return next
    }, { replace: true })
  }, [concernId, hasParam, setSearchParams])
}
