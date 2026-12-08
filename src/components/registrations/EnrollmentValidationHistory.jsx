import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { openStoredFile } from '../../lib/storage'

const formatGradeSection = (gradeLevel, section) => {
  if (gradeLevel && section) return `Grade ${gradeLevel} - ${section}`
  if (gradeLevel) return `Grade ${gradeLevel}`
  return section || 'N/A'
}

const EnrollmentValidationHistory = ({ studentId }) => {
  const [history, setHistory] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!studentId) return

    setLoading(true)
    setError('')
    supabase
      .from('enrollment_validation_history')
      .select('id, school_year_id, school_year_label, grade_level, section, school_id_proof_original_name, school_id_proof_stored_name, validated_at, approver:profiles!approved_by_id(id, first_name, last_name)')
      .eq('student_id', studentId)
      .order('validated_at', { ascending: false })
      .order('id', { ascending: false })
      .then(({ data, error: loadError }) => {
        if (loadError) throw loadError
        setHistory(data.map((row) => ({
          id: row.id,
          schoolYear: row.school_year_id ? { id: row.school_year_id, label: row.school_year_label } : null,
          gradeLevel: row.grade_level,
          section: row.section,
          schoolIdProofName: row.school_id_proof_original_name,
          schoolIdProofPath: row.school_id_proof_stored_name,
          validatedAt: row.validated_at,
          approvedBy: {
            id: row.approver?.id,
            firstName: row.approver?.first_name || '',
            lastName: row.approver?.last_name || '',
          },
        })))
      })
      .catch(() => setError('Unable to load enrollment validation history.'))
      .finally(() => setLoading(false))
  }, [studentId])

  if (loading) {
    return (
      <div className="empty-state">Loading enrollment history...</div>
    )
  }

  if (error) {
    return (
      <div className="text-center py-8 text-red-600">{error}</div>
    )
  }

  if (history.length === 0) {
    return (
      <div className="empty-state">No approved enrollment validations on record.</div>
    )
  }

  const proofLink = (record) => record.schoolIdProofPath ? (
    <button
      type="button"
      onClick={() => openStoredFile('school-id-proofs', record.schoolIdProofPath, record.schoolIdProofName || 'enrollment-document')
        .catch((openError) => setError(openError.message))}
      className="text-primary-700 font-medium hover:underline break-all text-left"
    >
      {record.schoolIdProofName || 'View School ID'}
    </button>
  ) : (
    <span className="text-gray-500">{record.schoolIdProofName || 'N/A'}</span>
  )

  return (
    <>
    {/* Phones: one card per record instead of a sideways-scrolling table. */}
    <ul className="space-y-3 sm:hidden">
      {history.map((record) => (
        <li key={record.id} className="rounded-xl border border-gray-200 p-3 text-sm">
          <div className="flex items-start justify-between gap-2">
            <p className="font-bold text-gray-900">{record.schoolYear?.label || 'N/A'}</p>
            <p className="text-right text-gray-700">{formatGradeSection(record.gradeLevel, record.section)}</p>
          </div>
          <dl className="mt-2 space-y-1 text-gray-700">
            <div className="flex gap-2"><dt className="shrink-0 text-gray-500">School ID:</dt><dd className="min-w-0">{proofLink(record)}</dd></div>
            <div className="flex gap-2"><dt className="shrink-0 text-gray-500">Validated:</dt><dd>{new Date(record.validatedAt).toLocaleString()}</dd></div>
            <div className="flex gap-2"><dt className="shrink-0 text-gray-500">Approved by:</dt><dd>{record.approvedBy.firstName} {record.approvedBy.lastName}</dd></div>
          </dl>
        </li>
      ))}
    </ul>
    <div className="hidden overflow-x-auto sm:block">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-gray-200 text-left text-gray-600">
            <th className="py-3 pr-4 font-semibold">School Year</th>
            <th className="py-3 pr-4 font-semibold">Grade & Section</th>
            <th className="py-3 pr-4 font-semibold">School ID</th>
            <th className="py-3 pr-4 font-semibold">Validation Date</th>
            <th className="py-3 font-semibold">Approved By</th>
          </tr>
        </thead>
        <tbody>
          {history.map((record) => (
            <tr key={record.id} className="border-b border-gray-100 align-top">
              <td className="py-4 pr-4 text-gray-800">
                {record.schoolYear?.label || 'N/A'}
              </td>
              <td className="py-4 pr-4 text-gray-800">
                {formatGradeSection(record.gradeLevel, record.section)}
              </td>
              <td className="py-4 pr-4">
                {proofLink(record)}
              </td>
              <td className="py-4 pr-4 text-gray-700 whitespace-nowrap">
                {new Date(record.validatedAt).toLocaleString()}
              </td>
              <td className="py-4 text-gray-700">
                {record.approvedBy.firstName} {record.approvedBy.lastName}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  )
}

export default EnrollmentValidationHistory
