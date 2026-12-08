import { createClient } from '@supabase/supabase-js'

// Project URL and anon (public) key from the frontend .env. The anon key is
// meant to be public; row-level security decides what it can reach.
const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isSupabaseConfigured = Boolean(url && anonKey)

// Read before the client consumes the URL: did the visitor arrive from a
// password-reset email, and did Supabase report a problem with the link?
const linkParams = new URLSearchParams(
  `${window.location.search.slice(1)}&${window.location.hash.slice(1)}`
)
export const openedFromRecoveryLink = linkParams.get('type') === 'recovery'
export const authLinkError = linkParams.get('error_description') || linkParams.get('error') || ''

if (!isSupabaseConfigured) {
  console.error('Supabase is not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env')
}

export const supabase = createClient(url || 'http://localhost:54321', anonKey || 'missing-anon-key', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    // Password-reset links land on /reset-password with the session in the URL.
    detectSessionInUrl: true,
  },
})

// Error text from a Postgres function, an Edge Function or Storage, for toasts.
export const errorMessage = (error, fallback) => {
  if (!error) return fallback
  return error.message || fallback
}

// Calls a Postgres function and throws its message on failure.
export const rpc = async (name, params) => {
  const { data, error } = await supabase.rpc(name, params)
  if (error) throw error
  return data
}
