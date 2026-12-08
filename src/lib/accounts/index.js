// The account & enrollment module, wired to the real Supabase client.
// Screens import from here; tests use createAccounts() with fakes instead.
import { supabase } from '../supabase'
import { removeStoredFile, signedUrl, uploadProfilePhoto, uploadSchoolIdProof } from '../storage'
import { createAccounts } from './createAccounts'

export const accounts = createAccounts({
  db: supabase,
  storage: { signedUrl, uploadSchoolIdProof, uploadProfilePhoto, removeFile: removeStoredFile },
})

export { AccountValidationError, createAccounts } from './createAccounts'
export * from './rules'
