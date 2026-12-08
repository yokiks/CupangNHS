import { supabase, rpc } from './supabase'

// School years on Supabase (slice 7a). The functions live in
// supabase/migrations/20261208001200_school_years.sql and return the JSON
// the Express routes did. The list is a direct read: every signed-in user
// may read school_years.

const toSchoolYear = row => ({
  id: row.id,
  label: row.label,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

// GET /api/school-years and /api/school-years/active in one read.
export const listSchoolYears = async () => {
  const { data, error } = await supabase
    .from('school_years')
    .select('id, label, status, created_at, updated_at')
    .order('label', { ascending: false })
  if (error) throw error
  const schoolYears = data.map(toSchoolYear)
  return { schoolYears, activeSchoolYear: schoolYears.find(year => year.status === 'active') || null }
}

export const createSchoolYear = label => rpc('create_school_year', { p_label: label })
export const activateSchoolYear = id => rpc('activate_school_year', { p_id: id })
export const archiveSchoolYear = id => rpc('archive_school_year', { p_id: id })
export const getSchoolYearReport = id => rpc('get_school_year_report', { p_id: id })
