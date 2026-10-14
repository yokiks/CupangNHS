import { useEffect, useMemo, useState } from 'react'
import axios from 'axios'

const PROCEDURE_TYPES = new Set(['school_procedure', 'referral_procedure'])
const REFERENCE_TYPES = new Set(['law', 'deped_policy'])

const PolicySupportCard = ({ categoryKey, globalPolicyReferences = [] }) => {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!categoryKey) {
      setData(null)
      setError('')
      return undefined
    }

    const controller = new AbortController()
    setLoading(true)
    setError('')
    axios.get(`/api/concern-metadata/categories/${encodeURIComponent(categoryKey)}/procedures`, {
      signal: controller.signal,
    })
      .then(({ data: responseData }) => setData(responseData))
      .catch((requestError) => {
        if (requestError.code !== 'ERR_CANCELED') {
          setData(null)
          setError('Support information is temporarily unavailable. You can still complete the concern form.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [categoryKey])

  const supportItems = useMemo(() => (data?.policiesAndProcedures || [])
    .filter(item => item.mappingType === 'suggested' && PROCEDURE_TYPES.has(item.type)), [data])

  const references = useMemo(() => {
    const categoryReferences = (data?.policiesAndProcedures || []).filter(item => REFERENCE_TYPES.has(item.type))
    const combined = [...categoryReferences, ...globalPolicyReferences]
    return [...new Map(combined.map(item => [item.key, item])).values()]
  }, [data, globalPolicyReferences])

  if (!categoryKey) return null

  if (loading) {
    return (
      <div className="rounded-xl border border-blue-200 bg-blue-50 p-4" role="status">
        <div className="h-4 w-44 animate-pulse rounded bg-blue-200" />
        <div className="mt-2 h-3 w-full animate-pulse rounded bg-blue-100" />
        <span className="sr-only">Loading support information</span>
      </div>
    )
  }

  if (error) {
    return <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800" role="status">{error}</div>
  }

  if (!data) return null

  return (
    <aside className="rounded-xl border border-blue-200 bg-blue-50 p-4" aria-live="polite" data-testid="policy-support-card">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white" aria-hidden="true">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h8m-8 4h5m-6 5h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
          </svg>
        </div>
        <div className="min-w-0">
          <h3 className="font-bold text-blue-900">How the school may support you</h3>
          <p className="mt-1 text-sm leading-relaxed text-blue-900">{data.category.studentDescription}</p>

          {supportItems.length > 0 && (
            <ul className="mt-3 space-y-2 text-sm text-blue-900">
              {supportItems.map(item => (
                <li key={item.key} className="flex gap-2">
                  <span aria-hidden="true">&bull;</span>
                  <span>{item.studentShortText || item.name}</span>
                </li>
              ))}
            </ul>
          )}

          {references.length > 0 && (
            <details className="mt-3 text-sm text-blue-900">
              <summary className="cursor-pointer font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500">
                Why might these protections or procedures apply?
              </summary>
              <ul className="mt-2 space-y-1 border-l-2 border-blue-200 pl-3 text-xs leading-relaxed">
                {references.map(reference => (
                  <li key={reference.key}>
                    <span className="font-semibold">{reference.referenceCode || reference.name}:</span>{' '}
                    {reference.studentShortText}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <p className="mt-3 text-xs leading-relaxed text-blue-800">
            Guidance personnel will assess the concern. This selection does not determine severity, a diagnosis, or a final legal classification.
          </p>
        </div>
      </div>
    </aside>
  )
}

export default PolicySupportCard
