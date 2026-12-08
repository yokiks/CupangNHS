// The account & enrollment module, wired to the real Supabase client.
// Screens import from here; tests use createAccounts() with fakes instead.
import { supabase } from '../supabase'
import { signedUrl, uploadSchoolIdProof } from '../storage'
import { createAccounts } from './createAccounts'

export const accounts = createAccounts({
  db: supabase,
  storage: { signedUrl, uploadSchoolIdProof },
})

export { AccountValidationError, createAccounts } from './createAccounts'
export * from './rules'
