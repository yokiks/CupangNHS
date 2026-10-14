import axios from 'axios'

export const downloadProtectedFile = async (url, filename = 'download') => {
  const response = await axios.get(url, { responseType: 'blob' })
  const blobUrl = URL.createObjectURL(response.data)
  const link = document.createElement('a')
  link.href = blobUrl
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
}

export const subscribeToAuthenticatedEvents = ({ handlers = {}, onError } = {}) => {
  const token = localStorage.getItem('token')
  if (!token) return () => {}

  const controller = new AbortController()
  const baseUrl = import.meta.env.VITE_API_BASE_URL || window.location.origin
  let retryTimer = null
  let retryDelay = 1000

  const scheduleReconnect = () => {
    if (controller.signal.aborted || retryTimer) return
    retryTimer = window.setTimeout(() => {
      retryTimer = null
      connect()
    }, retryDelay)
    retryDelay = Math.min(retryDelay * 2, 30000)
  }

  const connect = async () => {
    try {
      const response = await fetch(`${baseUrl}/api/concerns/events`, {
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      })
      if (!response.ok || !response.body) throw new Error('Unable to connect to event stream.')
      retryDelay = 1000

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (!controller.signal.aborted) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')

        let boundary = buffer.indexOf('\n\n')
        while (boundary >= 0) {
          const block = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          const eventLine = block.split('\n').find(line => line.startsWith('event:'))
          const dataLines = block.split('\n').filter(line => line.startsWith('data:'))
          const eventName = eventLine?.slice(6).trim()
          if (eventName && handlers[eventName] && dataLines.length) {
            try {
              handlers[eventName](JSON.parse(dataLines.map(line => line.slice(5).trimStart()).join('\n')))
            } catch { /* ignore malformed or partial events */ }
          }
          boundary = buffer.indexOf('\n\n')
        }
      }
      if (!controller.signal.aborted) scheduleReconnect()
    } catch (error) {
      if (!controller.signal.aborted) {
        onError?.(error)
        scheduleReconnect()
      }
    }
  }

  connect()
  return () => {
    controller.abort()
    if (retryTimer) {
      window.clearTimeout(retryTimer)
      retryTimer = null
    }
  }
}
