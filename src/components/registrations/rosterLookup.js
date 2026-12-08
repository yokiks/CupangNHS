import { supabase } from '../../lib/supabase'

// Grade and section for a list of LRNs, as { [lrn]: { grade_level, section } }.
// profiles.lrn has no foreign key to student_records, so the app joins them.
export const loadRosterByLrn = async (lrns) => {
  const wanted = [...new Set(lrns.filter(Boolean))]
  if (!wanted.length) return {}
  const { data, error } = await supabase
    .from('student_records')
    .select('lrn, grade_level, section')
    .in('lrn', wanted)
  if (error) throw error
  return Object.fromEntries(data.map((row) => [row.lrn, row]))
}
