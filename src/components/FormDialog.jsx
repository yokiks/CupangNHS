import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

/*
 * In-app replacement for window.prompt / window.confirm.
 *
 *   const openDialog = useFormDialog()   // DialogProvider wraps the app in main.jsx
 *   ...
 *   const done = await openDialog({
 *     title: 'Reopen case',
 *     fields: [{ name: 'reason', label: 'Reason', type: 'textarea', required: true }],
 *     submitLabel: 'Reopen',
 *     onSubmit: values => axios.post(url, values),   // optional
 *   })
 *
 * openDialog resolves to the submitted values, or null when cancelled. When
 * onSubmit is given, the dialog stays open and shows the server's error message
 * if the request fails, so nothing the counselor typed is lost.
 */

const inputClass = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200'

const initialValues = fields => Object.fromEntries(fields.map(field => [field.name, field.defaultValue ?? (field.type === 'checkbox' ? false : '')]))

const FormDialog = ({ title, description, fields = [], submitLabel = 'Save', cancelLabel = 'Cancel', tone = 'primary', validate, onSubmit, onDone }) => {
  const [values, setValues] = useState(() => initialValues(fields))
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const formRef = useRef(null)

  useEffect(() => {
    const first = formRef.current?.querySelector('input, textarea, select, button[type="submit"]')
    first?.focus()
    const onKey = event => { if (event.key === 'Escape' && !submitting) { event.stopPropagation(); onDone(null) } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onDone, submitting])

  const set = (name, value) => { setValues(current => ({ ...current, [name]: value })); setError('') }

  const submit = async event => {
    event.preventDefault()
    const trimmed = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value]))
    const missing = fields.find(field => field.required && !trimmed[field.name])
    if (missing) { setError(`${missing.label} is required.`); return }
    const problem = validate?.(trimmed)
    if (problem) { setError(problem); return }
    if (onSubmit) {
      setSubmitting(true)
      try {
        await onSubmit(trimmed)
      } catch (err) {
        setError(err?.response?.data?.message || err?.message || 'Something went wrong. Please try again.')
        setSubmitting(false)
        return
      }
    }
    onDone(trimmed)
  }

  const submitColor = tone === 'danger' ? 'bg-red-600 hover:bg-red-700' : 'bg-primary-600 hover:bg-primary-700'

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" onMouseDown={event => { if (event.target === event.currentTarget && !submitting) onDone(null) }}>
      <form ref={formRef} onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="form-dialog-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
        <h3 id="form-dialog-title" className="text-lg font-bold text-gray-900">{title}</h3>
        {description && <p className="mt-1 text-sm text-gray-600">{description}</p>}

        <div className="mt-4 space-y-3">
          {fields.map(field => {
            const id = `form-dialog-${field.name}`
            if (field.type === 'checkbox') {
              return (
                <label key={field.name} htmlFor={id} className="flex items-center gap-2 text-sm text-gray-800">
                  <input id={id} type="checkbox" checked={Boolean(values[field.name])} onChange={event => set(field.name, event.target.checked)} />
                  {field.label}
                </label>
              )
            }
            return (
              <div key={field.name}>
                <label htmlFor={id} className="mb-1 block text-sm font-semibold text-gray-700">
                  {field.label}{field.required ? <span className="text-red-600"> *</span> : <span className="font-normal text-gray-400"> (optional)</span>}
                </label>
                {field.type === 'textarea' ? (
                  <textarea id={id} rows={field.rows || 3} value={values[field.name]} placeholder={field.placeholder} maxLength={field.maxLength} onChange={event => set(field.name, event.target.value)} className={inputClass} />
                ) : field.type === 'select' ? (
                  <select id={id} value={values[field.name]} onChange={event => set(field.name, event.target.value)} className={inputClass}>
                    {field.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                ) : (
                  <input id={id} type={field.type || 'text'} value={values[field.name]} placeholder={field.placeholder} maxLength={field.maxLength} onChange={event => set(field.name, event.target.value)} className={inputClass} />
                )}
                {field.help && <p className="mt-1 text-xs text-gray-500">{field.help}</p>}
              </div>
            )
          })}
        </div>

        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" disabled={submitting} onClick={() => onDone(null)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">{cancelLabel}</button>
          <button type="submit" disabled={submitting} className={`rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-50 ${submitColor}`}>{submitting ? 'Saving...' : submitLabel}</button>
        </div>
      </form>
    </div>
  )
}

const DialogContext = createContext(null)

export const DialogProvider = ({ children }) => {
  const [config, setConfig] = useState(null)
  const open = useCallback(next => new Promise(resolve => setConfig({ ...next, resolve })), [])
  const done = useCallback(result => {
    setConfig(current => { current?.resolve(result); return null })
  }, [])
  return (
    <DialogContext.Provider value={open}>
      {children}
      {config && <FormDialog key={config.title} {...config} onDone={done} />}
    </DialogContext.Provider>
  )
}

export const useFormDialog = () => {
  const open = useContext(DialogContext)
  if (!open) throw new Error('useFormDialog must be used within DialogProvider')
  return open
}

// "YYYY-MM-DDTHH:mm" in local time, for <input type="datetime-local">.
export const toLocalInputValue = value => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const offset = date.getTimezoneOffset() * 60000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

export default FormDialog
