import { emergencyHotlines, guidanceOffice } from '../config/urgentHelp'

const telHref = number => `tel:${number.replace(/[^\d+]/g, '')}`

// Shown when a student cannot log in yet, so someone who needs help now is
// never stuck waiting for account approval.
const UrgentHelpNotice = ({ reason }) => (
  <section role="note" aria-label="Urgent help" className="mb-6 rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-sm text-gray-800">
    {reason && <p className="mb-2">{reason}</p>}
    <h3 className="font-bold text-amber-900">Need help right now? You don't have to wait.</h3>
    <ul className="mt-2 list-disc space-y-1 pl-5">
      <li>Go directly to the <strong>Guidance Office</strong> or tell any teacher ({guidanceOffice.hours}).</li>
      {guidanceOffice.phone && <li>Call the Guidance Office: <a className="font-bold text-primary-700 underline" href={telHref(guidanceOffice.phone)}>{guidanceOffice.phone}</a></li>}
      {guidanceOffice.email && <li>Email: <a className="font-bold text-primary-700 underline" href={`mailto:${guidanceOffice.email}`}>{guidanceOffice.email}</a></li>}
    </ul>
    <p className="mt-3 font-semibold text-red-800">If you or someone else is in danger, call now:</p>
    <ul className="mt-1 space-y-1">
      {emergencyHotlines.map(line => (
        <li key={line.number}>
          <a className="font-bold text-red-700 underline" href={telHref(line.number)}>{line.number}</a> — {line.label}
        </li>
      ))}
    </ul>
  </section>
)

export default UrgentHelpNotice
