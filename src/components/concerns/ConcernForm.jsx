import { useState, useEffect, useRef } from 'react'
import { errorMessage } from '../../lib/supabase'
import { checkConcernFiles, fetchCategoryCatalog, searchStudents, submitConcern } from '../../lib/concerns'
import { useToast } from '../../context/ToastContext'
import Spinner from '../Spinner'
import ConcernCategorySelector from './ConcernCategorySelector'
import PolicySupportCard from './PolicySupportCard'
import SafetyGate from './SafetyGate'

const EMPTY_SAFETY_RESPONSES = {
  immediateDanger: '',
  selfHarm: '',
  violenceThreat: '',
  suspectedAbuse: '',
  urgentHelp: '',
  otherUrgentSafety: '',
}

const ConcernForm = ({ onSubmitted }) => {
  const { showToast } = useToast()
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    category: '',
    otherCategoryDetail: '',
    incidentOccurredAt: '',
    incidentLocation: '',
    additionalInformation: '',
    safetyResponses: { ...EMPTY_SAFETY_RESPONSES },
    files: []
  })
  const [submitting, setSubmitting] = useState(false)
  const [categoryGroups, setCategoryGroups] = useState([])
  const [categoryLoading, setCategoryLoading] = useState(true)
  const [categoryError, setCategoryError] = useState('')
  const [selectedGroupKey, setSelectedGroupKey] = useState('')
  const [globalPolicyReferences, setGlobalPolicyReferences] = useState([])

  const [involvedStudents, setInvolvedStudents] = useState([])
  const [studentQuery, setStudentQuery] = useState('')
  const [studentResults, setStudentResults] = useState([])
  const [showStudentDropdown, setShowStudentDropdown] = useState(false)
  const searchRef = useRef(null)
  const debounceRef = useRef(null)

  useEffect(() => {
    fetchCategoryCatalog()
      .then((data) => {
        setCategoryGroups(data.groups || [])
        setGlobalPolicyReferences(data.globalPolicyReferences || [])
      })
      .catch(() => {
        setCategoryError('Unable to load concern categories. Please refresh the page.')
        showToast('Unable to load concern categories. Please refresh the page.', 'error')
      })
      .finally(() => setCategoryLoading(false))
  }, [showToast])

  useEffect(() => {
    if (studentQuery.trim().length < 2) {
      setStudentResults([])
      return
    }
    clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(async () => {
      try {
        const results = await searchStudents(studentQuery.trim())
        const filtered = results.filter(s => !involvedStudents.some(i => i.id === s.id))
        setStudentResults(filtered)
        setShowStudentDropdown(true)
      } catch {
        setStudentResults([])
      }
    }, 300)
    return () => clearTimeout(debounceRef.current)
  }, [studentQuery, involvedStudents])

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setShowStudentDropdown(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const addStudent = (student) => {
    setInvolvedStudents(prev => [...prev, { ...student, submittedRole: 'other' }])
    setStudentQuery('')
    setStudentResults([])
    setShowStudentDropdown(false)
  }

  const removeStudent = (studentId) => {
    setInvolvedStudents(prev => prev.filter(s => s.id !== studentId))
  }

  const updateStudentRole = (studentId, submittedRole) => {
    setInvolvedStudents(prev => prev.map(student => (
      student.id === studentId ? { ...student, submittedRole } : student
    )))
  }

  const handleFileChange = (e) => {
    setFormData({ ...formData, files: Array.from(e.target.files) })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!selectedGroupKey || !formData.category) {
      showToast('Select a concern group and a specific category.', 'error')
      return
    }
    const fileError = checkConcernFiles(formData.files)
    if (fileError) {
      showToast(fileError, 'error')
      return
    }
    setSubmitting(true)
    try {
      const { failedFiles } = await submitConcern({
        title: formData.title,
        description: formData.description,
        category: formData.category,
        otherCategoryDetail: formData.category === 'other' ? formData.otherCategoryDetail : '',
        incidentOccurredAt: formData.incidentOccurredAt,
        incidentLocation: formData.incidentLocation,
        additionalInformation: formData.additionalInformation,
        safetyResponses: formData.safetyResponses,
        involvedPersons: involvedStudents.map(s => ({
          userId: s.id,
          role: s.submittedRole || 'other',
        })),
        files: formData.files,
      })

      setFormData({
        title: '',
        description: '',
        category: '',
        otherCategoryDetail: '',
        incidentOccurredAt: '',
        incidentLocation: '',
        additionalInformation: '',
        safetyResponses: { ...EMPTY_SAFETY_RESPONSES },
        files: [],
      })
      setSelectedGroupKey('')
      setInvolvedStudents([])
      window.dispatchEvent(new CustomEvent('notifications:push', {
        detail: { message: `Concern submitted: ${formData.title}` }
      }))
      onSubmitted?.()
      if (failedFiles.length > 0) {
        showToast(`Concern submitted, but these attachments could not be uploaded: ${failedFiles.join(', ')}. Please bring them to the Guidance Office.`, 'error')
      } else {
        showToast('Concern submitted successfully!', 'success')
      }
    } catch (error) {
      showToast(errorMessage(error, 'Failed to submit concern. Please try again.'), 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="bg-white rounded-xl shadow-lg p-6">
      <h2 className="text-2xl font-bold text-primary-600 mb-4">Submit a Concern</h2>
      <form onSubmit={handleSubmit} className="space-y-4">
        <ConcernCategorySelector
          groups={categoryGroups}
          selectedGroupKey={selectedGroupKey}
          selectedCategoryKey={formData.category}
          onGroupChange={(groupKey) => {
            setSelectedGroupKey(groupKey)
            setFormData(current => ({ ...current, category: '', otherCategoryDetail: '' }))
          }}
          onCategoryChange={(category) => setFormData(current => ({
            ...current,
            category,
            otherCategoryDetail: category === 'other' ? current.otherCategoryDetail : '',
          }))}
          loading={categoryLoading}
          error={categoryError}
        />

        <PolicySupportCard
          categoryKey={formData.category}
          globalPolicyReferences={globalPolicyReferences}
        />

        {formData.category === 'other' && (
          <div>
            <label htmlFor="otherCategoryDetail" className="block text-sm font-semibold text-gray-700 mb-2">
              Please specify the concern *
            </label>
            <input
              id="otherCategoryDetail"
              type="text"
              value={formData.otherCategoryDetail || ''}
              onChange={(e) => setFormData({ ...formData, otherCategoryDetail: e.target.value })}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              maxLength="500"
              required
            />
          </div>
        )}

        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">Title *</label>
          <input
            type="text"
            value={formData.title}
            onChange={(e) => setFormData({ ...formData, title: e.target.value })}
            className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
            required
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">Description *</label>
          <textarea
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
            rows="4"
            required
          />
        </div>

        <section className="rounded-xl border border-gray-200 bg-gray-50 p-4">
          <h3 className="text-base font-bold text-gray-800">Incident details</h3>
          <p className="mt-1 text-sm text-gray-600">Add what you know. You may leave a field blank if it does not apply or you are unsure.</p>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="incidentOccurredAt" className="block text-sm font-semibold text-gray-700 mb-2">When did it happen?</label>
              <input
                id="incidentOccurredAt"
                type="datetime-local"
                value={formData.incidentOccurredAt}
                onChange={(e) => setFormData({ ...formData, incidentOccurredAt: e.target.value })}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              />
            </div>
            <div>
              <label htmlFor="incidentLocation" className="block text-sm font-semibold text-gray-700 mb-2">Where did it happen?</label>
              <input
                id="incidentLocation"
                type="text"
                value={formData.incidentLocation}
                onChange={(e) => setFormData({ ...formData, incidentLocation: e.target.value })}
                maxLength="255"
                placeholder="For example: classroom, hallway, online"
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              />
            </div>
          </div>
          <div className="mt-4">
            <label htmlFor="additionalInformation" className="block text-sm font-semibold text-gray-700 mb-2">Additional information</label>
            <textarea
              id="additionalInformation"
              value={formData.additionalInformation}
              onChange={(e) => setFormData({ ...formData, additionalInformation: e.target.value })}
              maxLength="5000"
              rows="3"
              placeholder="Share any other detail that may help authorized personnel understand what happened."
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
            />
          </div>
        </section>

        <SafetyGate
          responses={formData.safetyResponses}
          onChange={(key, value) => setFormData(current => ({
            ...current,
            safetyResponses: { ...current.safetyResponses, [key]: value },
          }))}
        />

        {/* Involved Students */}
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Involved Students <span className="text-gray-400 font-normal">(optional)</span>
          </label>

          {involvedStudents.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2">
              {involvedStudents.map(s => (
                <span
                  key={s.id}
                  className="inline-flex flex-wrap items-center gap-2 px-3 py-2 bg-primary-100 text-primary-800 rounded-lg text-sm font-medium"
                >
                  <span>{s.firstName} {s.lastName}</span>
                  {s.lrn && <span className="text-primary-500 text-xs">({s.lrn})</span>}
                  <label className="flex items-center gap-1 text-xs">
                    <span>Role:</span>
                    <select
                      value={s.submittedRole || 'other'}
                      onChange={(e) => updateStudentRole(s.id, e.target.value)}
                      className="rounded border border-primary-200 bg-white px-2 py-1 text-xs text-gray-800 focus:ring-2 focus:ring-primary-500"
                      aria-label={`Role of ${s.firstName} ${s.lastName}`}
                    >
                      <option value="affected_student">Affected student</option>
                      <option value="alleged_respondent">Person reported</option>
                      <option value="witness">Witness</option>
                      <option value="other">Other / unsure</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => removeStudent(s.id)}
                    className="ml-1 text-primary-500 hover:text-red-600 font-bold"
                  >
                    &times;
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="relative" ref={searchRef}>
            <input
              type="text"
              value={studentQuery}
              onChange={(e) => setStudentQuery(e.target.value)}
              onFocus={() => studentResults.length > 0 && setShowStudentDropdown(true)}
              placeholder="Search by name or LRN..."
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
            />
            {showStudentDropdown && studentResults.length > 0 && (
              <ul className="absolute z-20 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto">
                {studentResults.map(s => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => addStudent(s)}
                      className="w-full text-left px-4 py-2 hover:bg-primary-50 text-sm flex justify-between items-center"
                    >
                      <span className="font-medium">{s.firstName} {s.lastName}</span>
                      {s.lrn && <span className="text-gray-400 text-xs">{s.lrn}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Attach Files (Photos, PDFs, Documents)
          </label>
          <input
            type="file"
            multiple
            onChange={handleFileChange}
            className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
            accept="image/*,.pdf,.doc,.docx"
          />
          {formData.files.length > 0 && (
            <div className="mt-2 text-sm text-gray-600">
              {formData.files.length} file(s) selected
            </div>
          )}
        </div>
        <button
          type="submit"
          disabled={submitting || categoryLoading || Boolean(categoryError) || !formData.category}
          className="px-6 py-3 bg-gradient-to-r from-primary-600 to-primary-700 text-white font-bold rounded-lg hover:shadow-lg transition disabled:opacity-50 flex items-center gap-2"
        >
          {submitting && <Spinner />}
          {submitting ? 'Submitting...' : 'Submit Concern'}
        </button>
      </form>
    </div>
  )
}

export default ConcernForm
