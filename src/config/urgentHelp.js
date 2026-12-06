// Contact details shown to students who cannot use the system yet (account
// pending, rejected, or archived) but may need help right away.
// Set the school's own numbers in the frontend .env before deployment:
//   VITE_GUIDANCE_PHONE=0912 345 6789
//   VITE_GUIDANCE_EMAIL=guidance@example.edu.ph
//   VITE_GUIDANCE_OFFICE_HOURS=Monday to Friday, 7:00 AM to 5:00 PM
// The national hotlines below must be re-checked by the school before launch.
const env = import.meta.env

export const guidanceOffice = {
  phone: String(env.VITE_GUIDANCE_PHONE || '').trim(),
  email: String(env.VITE_GUIDANCE_EMAIL || '301420@deped.gov.ph').trim(),
  hours: String(env.VITE_GUIDANCE_OFFICE_HOURS || 'Monday to Friday during school hours').trim(),
}

export const emergencyHotlines = [
  { label: 'Emergency (police, fire, ambulance)', number: '911' },
  { label: 'NCMH Crisis Hotline (mental health, 24/7)', number: '1553' },
  { label: 'Bantay Bata (child abuse and protection)', number: '163' },
]
