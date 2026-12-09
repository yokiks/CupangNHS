import { useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '../../context/ToastContext'
import { errorMessage } from '../../lib/supabase'
import { checkConcernFiles, openConcernAttachment } from '../../lib/concerns'
import { getConcernMessages, postConcernMessage } from '../../lib/caseWork'
import { useAnnounce, useLiveTopic } from '../../context/LiveUpdatesContext'

const ACCEPTED_FILES = '.jpg,.jpeg,.png,.pdf,.doc,.docx'
const MAX_FILES = 5
const MAX_LENGTH = 5000

const formatTime = value => new Date(value).toLocaleString()

// Conversation between the reporting student and the Guidance Office.
// Counselors can also leave internal notes that students never see.
const MessageThread = ({ concernId, isCounselor = false }) => {
  const { showToast } = useToast()
  const announce = useAnnounce()
  const [messages, setMessages] = useState([])
  const [canReply, setCanReply] = useState(false)
  const [loading, setLoading] = useState(true)
  const [body, setBody] = useState('')
  const [files, setFiles] = useState([])
  const [internal, setInternal] = useState(false)
  const [sending, setSending] = useState(false)
  const fileInputRef = useRef(null)
  const listEndRef = useRef(null)

  const load = useCallback(async () => {
    try {
      const result = await getConcernMessages(concernId)
      setMessages(result.messages || [])
      setCanReply(Boolean(result.canReply))
      // Loading the thread marks it read on the server, so the concern list
      // reloads its unread counts.
      announce('concerns')
    } catch {
      showToast('Unable to load messages.', 'error')
    } finally {
      setLoading(false)
    }
  }, [concernId, showToast, announce])

  useEffect(() => {
    setLoading(true)
    load()
  }, [concernId, load])

  // A new message in this thread. Realtime only delivers messages the user
  // may read.
  useLiveTopic(concernId ? `messages:${concernId}` : null, () => load())

  useEffect(() => { listEndRef.current?.scrollIntoView?.({ block: 'nearest' }) }, [messages.length])

  const chooseFiles = event => {
    const selected = Array.from(event.target.files || [])
    if (selected.length > MAX_FILES) {
      showToast(`You can attach up to ${MAX_FILES} files per message.`, 'error')
      event.target.value = ''
      return
    }
    setFiles(selected)
  }

  const send = async event => {
    event.preventDefault()
    if (!body.trim()) return
    // Checked before uploading, so a refused file isn't left in storage.
    const fileProblem = checkConcernFiles(files)
    if (fileProblem) { showToast(fileProblem, 'error'); return }
    setSending(true)
    try {
      await postConcernMessage(concernId, { body: body.trim(), internal: isCounselor && internal, files })
      setBody('')
      setFiles([])
      setInternal(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
      await load()
      showToast(internal ? 'Internal note saved.' : 'Message sent.', 'success')
    } catch (error) {
      showToast(errorMessage(error, 'Unable to send message.'), 'error')
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="rounded-xl border border-primary-100 bg-white p-4" aria-label="Messages">
      <h4 className="font-bold text-primary-900">{isCounselor ? 'Messages with the student' : 'Messages with the Guidance Office'}</h4>
      <p className="mt-1 text-xs text-gray-600">
        {isCounselor
          ? 'Replies are visible to the student. Internal notes are visible to the Guidance Office only.'
          : 'Add more details, answer questions, or send additional files about this concern. For emergencies, go to the Guidance Office or call for help right away.'}
      </p>

      <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
        {loading && <p className="text-sm text-gray-500">Loading messages...</p>}
        {!loading && messages.length === 0 && <p className="text-sm text-gray-500">No messages yet.</p>}
        {messages.map(item => (
          <article
            key={item.id}
            className={`rounded-lg border p-3 text-sm ${item.internal ? 'border-amber-300 bg-amber-50' : item.mine ? 'ml-6 border-primary-200 bg-primary-50' : 'mr-6 border-gray-200 bg-gray-50'}`}
          >
            <div className="flex flex-wrap justify-between gap-2 text-xs">
              <span className="font-bold text-gray-800">{item.mine ? 'You' : item.senderName}{item.internal && ' · Internal note'}</span>
              <span className="text-gray-500">{formatTime(item.createdAt)}</span>
            </div>
            <p className="mt-1 whitespace-pre-wrap break-words">{item.body}</p>
            {item.attachments.length > 0 && (
              <div className="mt-2 space-y-1">
                {item.attachments.map(file => (
                  <button key={file.id} type="button" onClick={() => openConcernAttachment(file.id).catch(error => showToast(errorMessage(error, 'Unable to open the file.'), 'error'))} className="block text-left text-xs text-blue-600 hover:underline">
                    📎 {file.name} ({(file.size / 1024).toFixed(1)} KB)
                  </button>
                ))}
              </div>
            )}
          </article>
        ))}
        <div ref={listEndRef} />
      </div>

      {canReply ? (
        <form onSubmit={send} className="mt-3 space-y-2">
          <label htmlFor={`message-${concernId}`} className="sr-only">Message</label>
          <textarea
            id={`message-${concernId}`}
            value={body}
            onChange={event => setBody(event.target.value)}
            maxLength={MAX_LENGTH}
            rows={3}
            placeholder={internal ? 'Internal note (not visible to the student)' : 'Write a message...'}
            className="w-full rounded-lg border px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap items-center gap-3">
            {!internal && <input ref={fileInputRef} type="file" multiple accept={ACCEPTED_FILES} onChange={chooseFiles} className="w-full text-xs text-gray-600 file:mr-3 file:rounded-lg file:border file:border-gray-300 file:bg-white file:px-3 file:py-2 file:text-sm file:font-semibold file:text-gray-700 hover:file:bg-gray-50" />}
            {isCounselor && (
              <label className="flex items-center gap-2 text-xs font-semibold text-amber-800">
                <input type="checkbox" checked={internal} onChange={event => { setInternal(event.target.checked); setFiles([]) }} />
                Internal note only
              </label>
            )}
            <button type="submit" disabled={sending || !body.trim()} className="ml-auto rounded-lg bg-primary-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
              {sending ? 'Sending...' : internal ? 'Save note' : 'Send'}
            </button>
          </div>
        </form>
      ) : (
        !loading && <p className="mt-3 rounded-lg bg-gray-50 p-2 text-xs text-gray-600">This concern is closed or archived, so new messages are turned off.</p>
      )}
    </section>
  )
}

export default MessageThread
