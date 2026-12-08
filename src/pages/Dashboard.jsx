import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useFormDialog } from '../components/FormDialog'
import { BadgeCheck, BookOpen, CalendarDays, Eye, Mail, UploadCloud, UserRound } from 'lucide-react'
import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import PageBackground from '../components/PageBackground'
import ConcernForm from '../components/concerns/ConcernForm'
import ConcernList from '../components/concerns/ConcernList'
import CounselorReviewPanel from '../components/concerns/CounselorReviewPanel'
import StudentConcernDetail from '../components/concerns/StudentConcernDetail'
import PendingRegistrations from '../components/registrations/PendingRegistrations'
import RevalidationReview from '../components/registrations/RevalidationReview'
import StudentAccountManager from '../components/registrations/StudentAccountManager'
import { openPrintableReport, openOverallReport } from '../components/concerns/ConcernReport'
import { generateConcernReport, updateConcernStatus } from '../lib/caseWork'
import { recordCaseClientEvent } from '../lib/governance'
import { supabase, errorMessage } from '../lib/supabase'
import { uploadToOwnFolder } from '../lib/storage'
import SpecializedOperationsDashboard from '../components/concerns/SpecializedOperationsDashboard'

const STATUS_LABELS = {
  active: 'Active',
  pending_revalidation: 'Pending Revalidation',
  inactive: 'Inactive',
  graduated: 'Graduated',
  pending_approval: 'Pending Approval',
  transferred: 'Transferred',
}

const formatGradeSection = (gradeLevel, section) => {
  if (gradeLevel && section) return `Grade ${gradeLevel} - ${section}`
  if (gradeLevel) return `Grade ${gradeLevel}`
  return section || 'N/A'
}

const StudentInfoItem = ({ icon: Icon, label, value }) => (
  <div className="flex items-start gap-2.5 border-t border-gray-100 py-2 first:border-t-0">
    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700">
      <Icon className="h-4 w-4" aria-hidden="true" />
    </span>
    <div className="min-w-0">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-0.5 break-words text-sm font-semibold text-gray-900">{value || 'N/A'}</p>
    </div>
  </div>
)

const Dashboard = () => {
  const { user, refreshUser } = useAuth()
  const { showToast } = useToast()
  const openDialog = useFormDialog()
  const [showForm, setShowForm] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [pendingRegistrationRefreshKey, setPendingRegistrationRefreshKey] = useState(0)
  const [revalidationRefreshKey, setRevalidationRefreshKey] = useState(0)
  const [reviewConcernId, setReviewConcernId] = useState(null)
  const [reviewConcernDeleted, setReviewConcernDeleted] = useState(false)
  const [reviewUnreadMessages, setReviewUnreadMessages] = useState(0)
  const [generatingReport, setGeneratingReport] = useState(false)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [removingPhoto, setRemovingPhoto] = useState(false)
  const [showPhotoModal, setShowPhotoModal] = useState(false)
  const [cropImageUrl, setCropImageUrl] = useState('')
  const [cropScale, setCropScale] = useState(1)
  const [cropRotation, setCropRotation] = useState(0)
  const [draggingPhoto, setDraggingPhoto] = useState(false)

  const isCounselor = user?.role === 'guidance_counselor'
  const isSpecializedProfessional = user?.role && !['student', 'guidance_counselor'].includes(user.role)

  useEffect(() => {
    if (user?.role !== 'student') return

    refreshUser().catch(() => {})
  }, [user?.role, refreshUser])

  const triggerRefresh = useCallback(() => {
    setRefreshKey(k => k + 1)
    setShowForm(false)
  }, [])

  const handleViewReport = useCallback((concern, isDeletedView = false) => {
    setReviewConcernId(concern.id)
    setReviewUnreadMessages(concern.unreadMessages || 0)
    // Opening a new concern tells the student it has been seen, replacing the
    // old manual "Mark as Read" button.
    if (isCounselor && concern.status === 'pending') {
      updateConcernStatus(concern.id, 'read')
        .then(() => window.dispatchEvent(new CustomEvent('concerns:refresh')))
        .catch(() => {})
    }
    setReviewConcernDeleted(!isCounselor && (concern.status === 'deleted' || concern.recordState === 'archived' || isDeletedView))
  }, [isCounselor])

  // Stable, so a Dashboard re-render never looks like a new panel to the
  // review panel's effects.
  const handleCloseCounselorReview = useCallback(() => {
    setReviewConcernId(null)
    setRefreshKey((key) => key + 1)
  }, [])

  const handleGenerateOverallReport = useCallback(async () => {
    setGeneratingReport(true)
    try {
      const report = await generateConcernReport()
      if (!openOverallReport(report)) {
        showToast('The report window was blocked. Allow pop-ups for this site and try again.', 'error')
      }
    } catch {
      showToast('Failed to generate report. Please try again.', 'error')
    } finally {
      setGeneratingReport(false)
    }
  }, [showToast])

  const handlePrintReport = useCallback(async (data) => {
    try {
      await recordCaseClientEvent(data.concern.id, 'case_print')
    } catch {
      showToast('The report could not be opened because its audit event was not recorded.', 'error')
      return
    }
    if (!openPrintableReport(data, `${user?.firstName || ''} ${user?.lastName || ''}`)) {
      showToast('The report window was blocked. Allow pop-ups for this site and try again.', 'error')
    }
  }, [showToast, user])

  const prepareProfilePhoto = (file) => {
    if (!file) return

    if (!file.type.startsWith('image/')) {
      showToast('Please upload an image file.', 'error')
      return
    }

    if (cropImageUrl) {
      URL.revokeObjectURL(cropImageUrl)
    }
    setCropScale(1)
    setCropRotation(0)
    setCropImageUrl(URL.createObjectURL(file))
    setShowPhotoModal(false)
  }

  const handleProfilePhotoChange = async (event) => {
    prepareProfilePhoto(event.target.files?.[0])
    event.target.value = ''
  }

  const handleProfilePhotoDrop = (event) => {
    event.preventDefault()
    setDraggingPhoto(false)
    prepareProfilePhoto(event.dataTransfer.files?.[0])
  }

  const handleCropAndUpload = async () => {
    if (!cropImageUrl) return

    setUploadingPhoto(true)
    try {
      const image = new Image()
      image.src = cropImageUrl
      await new Promise((resolve, reject) => {
        image.onload = resolve
        image.onerror = reject
      })

      const size = 512
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')
      const naturalMin = Math.min(image.naturalWidth, image.naturalHeight)
      const cropSize = naturalMin / cropScale
      const sx = (image.naturalWidth - cropSize) / 2
      const sy = (image.naturalHeight - cropSize) / 2
      const rotation = ((cropRotation % 360) + 360) % 360

      ctx.save()
      ctx.translate(size / 2, size / 2)
      ctx.rotate((rotation * Math.PI) / 180)
      ctx.drawImage(image, sx, sy, cropSize, cropSize, -size / 2, -size / 2, size, size)
      ctx.restore()

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
      if (!blob) {
        throw new Error('Unable to crop profile photo.')
      }

      // The crop above already makes a 512px JPEG, well under the size target.
      const photo = await uploadToOwnFolder({
        bucket: 'profile-photos', userId: user.id, prefix: 'profile',
        blob, type: 'image/jpeg', name: 'profile-photo.jpg',
      })
      const { error: updateError } = await supabase.from('profiles').update({
        profile_photo_original_name: photo.originalName,
        profile_photo_stored_name: photo.path,
        profile_photo_mime: photo.mime,
        profile_photo_size: photo.size,
      }).eq('id', user.id)
      if (updateError) throw updateError
      // Like Express, the previous photo file is deleted.
      if (user.profilePhotoPath && user.profilePhotoPath !== photo.path) {
        await supabase.storage.from('profile-photos').remove([user.profilePhotoPath])
      }
      await refreshUser()
      URL.revokeObjectURL(cropImageUrl)
      setCropImageUrl('')
      showToast('Profile photo updated.', 'success')
    } catch (error) {
      showToast(errorMessage(error, 'Unable to upload profile photo.'), 'error')
    } finally {
      setUploadingPhoto(false)
    }
  }

  const handleCancelCrop = () => {
    if (cropImageUrl) {
      URL.revokeObjectURL(cropImageUrl)
    }
    setCropImageUrl('')
    setCropScale(1)
    setCropRotation(0)
  }

  const handleRemoveProfilePhoto = async () => {
    if (!user?.profilePhotoUrl) return
    const confirmed = await openDialog({ title: 'Remove your profile picture?', submitLabel: 'Remove', tone: 'danger' })
    if (!confirmed) return

    setRemovingPhoto(true)
    try {
      const { error: updateError } = await supabase.from('profiles').update({
        profile_photo_original_name: null,
        profile_photo_stored_name: null,
        profile_photo_mime: null,
        profile_photo_size: null,
      }).eq('id', user.id)
      if (updateError) throw updateError
      if (user.profilePhotoPath) {
        await supabase.storage.from('profile-photos').remove([user.profilePhotoPath])
      }
      await refreshUser()
      setShowPhotoModal(false)
      showToast('Profile photo removed.', 'success')
    } catch (error) {
      showToast(errorMessage(error, 'Unable to remove profile photo.'), 'error')
    } finally {
      setRemovingPhoto(false)
    }
  }

  return (
    <PageBackground>
      <Navbar />

      <main className="flex-grow container mx-auto px-4 py-6 md:py-12">
        <div className="mb-6 md:mb-8">
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-primary-600 mb-2">
            {user?.role !== 'student' ? `Welcome, ${user?.firstName} ${user?.lastName}!` : 'Submit and track your concerns'}
          </h1>
          <p className="text-gray-600">
            {isCounselor ? 'Manage student concerns' : isSpecializedProfessional ? 'Work within your assigned role and case access' : 'Manage your student profile and concern submissions'}
          </p>
        </div>

        {user?.role === 'student' && (
          <div className="mb-8">
            <div className="mb-5 overflow-hidden rounded-2xl border border-primary-100 bg-white shadow-lg">
              <div className="grid gap-0 lg:grid-cols-[minmax(220px,270px)_1fr]">
                <div className="flex flex-row items-center gap-4 bg-gradient-to-b from-primary-50 to-white px-4 py-4 text-left sm:flex-col sm:justify-center sm:gap-0 sm:px-5 sm:py-5 sm:text-center">
                  <label
                    onDragOver={(event) => {
                      event.preventDefault()
                      setDraggingPhoto(true)
                    }}
                    onDragLeave={() => setDraggingPhoto(false)}
                    onDrop={handleProfilePhotoDrop}
                    className={`relative h-20 w-20 shrink-0 cursor-pointer overflow-hidden rounded-full bg-primary-100 flex items-center justify-center text-2xl font-bold text-primary-700 ring-4 transition focus-within:ring-primary-400 sm:h-28 sm:w-28 ${
                      draggingPhoto ? 'ring-primary-400' : 'ring-white hover:ring-primary-200'
                    }`}
                    aria-label="Upload profile picture"
                  >
                    {user.profilePhotoUrl ? (
                      <img
                        src={user.profilePhotoUrl}
                        alt={`${user.firstName} ${user.lastName}`}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span>{user.firstName?.[0]}{user.lastName?.[0]}</span>
                    )}
                    <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-black bg-opacity-55 py-1 text-[11px] font-semibold text-white sm:py-2 sm:text-xs">
                      <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
                      Upload
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleProfilePhotoChange}
                      disabled={uploadingPhoto}
                      className="sr-only"
                    />
                  </label>

                  <div className="min-w-0 sm:flex sm:flex-col sm:items-center">
                  <h2 className="max-w-full sm:mt-3 break-words text-lg font-bold text-gray-900 sm:text-xl">
                    {user?.firstName} {user?.lastName}
                  </h2>
                  <span className="mt-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-semibold text-primary-700 shadow-sm ring-1 ring-primary-100">
                    <BadgeCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {STATUS_LABELS[user?.accountStatus] || user?.accountStatus || 'N/A'}
                    </span>
                  </span>

                  <p className="mt-3 hidden max-w-xs text-sm leading-5 text-gray-600 sm:block">
                    Tap the circle to upload, crop, zoom, rotate, and preview your student photo.
                  </p>

                  {user.profilePhotoUrl && (
                    <button
                      type="button"
                      onClick={() => setShowPhotoModal(true)}
                      className="mt-2 inline-flex items-center gap-2 rounded-lg border border-primary-200 bg-white px-3 py-1.5 text-sm sm:mt-3 font-semibold text-primary-700 transition hover:bg-primary-50"
                    >
                      <Eye className="h-4 w-4" aria-hidden="true" />
                      View Picture
                    </button>
                  )}
                  </div>
                </div>

                <div className="px-4 py-4 sm:px-5 lg:px-6">
                  <div className="mb-3">
                    <p className="text-sm font-semibold text-primary-700">Student Profile</p>
                    <p className="mt-0.5 text-sm text-gray-600">
                      These details help guidance counselors verify your account and current enrollment.
                    </p>
                  </div>

                  <div className="grid gap-x-6 sm:grid-cols-2">
                    <StudentInfoItem icon={UserRound} label="LRN" value={user?.lrn} />
                    <StudentInfoItem
                      icon={BookOpen}
                      label="Grade / Section"
                      value={formatGradeSection(user?.gradeLevel, user?.section)}
                    />
                    <StudentInfoItem
                      icon={CalendarDays}
                      label="School Year"
                      value={user?.lastValidatedSchoolYear?.label}
                    />
                    <StudentInfoItem
                      icon={Mail}
                      label="Email"
                      value={user?.email}
                    />
                  </div>
                </div>
              </div>
            </div>

            {(user.accountStatus === 'active') ? (
              <>
                <button
                  onClick={() => setShowForm(!showForm)}
                  className="w-full sm:w-auto px-6 py-3 bg-gradient-to-r from-primary-600 to-primary-700 text-white font-bold rounded-lg shadow-lg hover:shadow-xl transform hover:-translate-y-0.5 transition-all duration-300 focus:outline-none focus-visible:ring-4 focus-visible:ring-primary-300"
                >
                  {showForm ? 'Cancel' : '+ Submit New Concern'}
                </button>

                {showForm && (
                  <div className="mt-6">
                    <ConcernForm onSubmitted={triggerRefresh} />
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-3xl border border-yellow-200 bg-yellow-50 p-6 text-yellow-800">
                {user.accountStatus === 'pending_revalidation' && (
                  <p>Your account requires enrollment revalidation before you can submit concerns. Please update your school ID or enrollment information.</p>
                )}
                {user.accountStatus === 'inactive' && (
                  <p>Your account is inactive. You cannot submit concerns at this time.</p>
                )}
                {user.accountStatus === 'graduated' && (
                  <p>Your account is graduated. You cannot submit new concerns.</p>
                )}
                {user.accountStatus === 'pending_approval' && (
                  <p>Your account is pending guidance counselor approval and cannot submit concerns yet.</p>
                )}
                {user.accountStatus === 'transferred' && (
                  <p>Your account is transferred and cannot access the system.</p>
                )}
              </div>
            )}
          </div>
        )}

        {isCounselor && (
          <>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-gray-200 pb-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary-700">Administration</p>
                <h2 className="mt-1 text-xl font-bold text-gray-900">Account and enrollment review</h2>
              </div>
              <p className="hidden max-w-sm text-right text-xs text-gray-500 md:block">Review access requests here before working through the concern queue.</p>
              <a href="#concern-queue" className="shrink-0 rounded-full bg-primary-50 px-3 py-1.5 text-xs font-semibold text-primary-700 ring-1 ring-primary-100 md:hidden">Jump to concern queue ↓</a>
            </div>
            <div className="mb-5 sm:mb-8">
              <PendingRegistrations refreshKey={pendingRegistrationRefreshKey} />
            </div>
            <div className="mb-5 sm:mb-8">
              <RevalidationReview
                refreshKey={revalidationRefreshKey}
                onReviewed={() => {
                  setRevalidationRefreshKey((key) => key + 1)
                  setPendingRegistrationRefreshKey((key) => key + 1)
                }}
              />
            </div>
            <div className="mb-5 sm:mb-8">
              <StudentAccountManager
                onStatusUpdated={() => {
                  setPendingRegistrationRefreshKey((key) => key + 1)
                  setRevalidationRefreshKey((key) => key + 1)
                }}
              />
            </div>
          </>
        )}

        {isSpecializedProfessional ? (
          <SpecializedOperationsDashboard />
        ) : (
          <div id="concern-queue" className="scroll-mt-20">
          <ConcernList
            isCounselor={isCounselor}
            onViewReport={handleViewReport}
            onGenerateOverallReport={handleGenerateOverallReport}
            generatingReport={generatingReport}
            refreshKey={refreshKey}
          />
          </div>
        )}
      </main>

      {reviewConcernId && (
        reviewConcernDeleted ? (
          <StudentConcernDetail
            concernId={reviewConcernId}
            onClose={() => {
              setReviewConcernId(null)
              setReviewConcernDeleted(false)
            }}
          />
        ) : isCounselor ? (
          <CounselorReviewPanel
            concernId={reviewConcernId}
            unreadMessages={reviewUnreadMessages}
            onClose={handleCloseCounselorReview}
            onPrint={handlePrintReport}
          />
        ) : (
          <StudentConcernDetail
            concernId={reviewConcernId}
            onClose={() => setReviewConcernId(null)}
          />
        )
      )}

      {showPhotoModal && user?.role === 'student' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-60 px-4">
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-6">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-xl font-bold text-gray-900">Profile Picture</h2>
              <button
                type="button"
                onClick={() => setShowPhotoModal(false)}
                className="rounded-full p-2 text-gray-500 hover:bg-gray-100"
                aria-label="Close profile picture"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="mt-5 flex justify-center">
              <div className="aspect-square w-full max-w-64 overflow-hidden rounded-3xl bg-primary-100 flex items-center justify-center text-6xl font-bold text-primary-700">
                {user.profilePhotoUrl ? (
                  <img
                    src={user.profilePhotoUrl}
                    alt={`${user.firstName} ${user.lastName}`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span>{user.firstName?.[0]}{user.lastName?.[0]}</span>
                )}
              </div>
            </div>

            <div className="mt-6 flex flex-col sm:flex-row gap-3 sm:justify-end">
              {user.profilePhotoUrl && (
                <button
                  type="button"
                  onClick={handleRemoveProfilePhoto}
                  disabled={removingPhoto}
                  className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {removingPhoto ? 'Removing...' : 'Remove Picture'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {cropImageUrl && user?.role === 'student' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-60 px-4">
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-6">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-xl font-bold text-gray-900">Crop Picture</h2>
              <button
                type="button"
                onClick={handleCancelCrop}
                className="rounded-full p-2 text-gray-500 hover:bg-gray-100"
                aria-label="Close crop picture"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="mt-5 flex justify-center">
              <div className="aspect-square w-full max-w-72 overflow-hidden rounded-3xl bg-primary-100 sm:max-w-80">
                <img
                  src={cropImageUrl}
                  alt="Profile crop preview"
                  className="h-full w-full object-cover"
                  style={{ transform: `scale(${cropScale}) rotate(${cropRotation}deg)` }}
                />
              </div>
            </div>

            <div className="mt-5 rounded-2xl border border-gray-200 bg-gray-50 p-4">
              <label htmlFor="profileCropScale" className="block text-sm font-semibold text-gray-700">
                Zoom
              </label>
              <input
                id="profileCropScale"
                type="range"
                min="1"
                max="3"
                step="0.05"
                value={cropScale}
                onChange={(e) => setCropScale(Number(e.target.value))}
                className="mt-2 w-full"
              />
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setCropRotation((rotation) => rotation - 90)}
                  className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Rotate Left
                </button>
                <button
                  type="button"
                  onClick={() => setCropRotation((rotation) => rotation + 90)}
                  className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Rotate Right
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCropScale(1)
                    setCropRotation(0)
                  }}
                  className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Reset
                </button>
              </div>
            </div>

            <div className="mt-6 flex flex-col sm:flex-row gap-3 sm:justify-end">
              <button
                type="button"
                onClick={handleCropAndUpload}
                disabled={uploadingPhoto}
                className="rounded-xl bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700 disabled:opacity-50"
              >
                {uploadingPhoto ? 'Uploading...' : 'Save Picture'}
              </button>
            </div>
          </div>
        </div>
      )}

      <Footer />
    </PageBackground>
  )
}

export default Dashboard
