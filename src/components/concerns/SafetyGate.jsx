const SAFETY_QUESTIONS = [
  { key: 'immediateDanger', label: 'Are you or someone else in immediate danger right now?' },
  { key: 'selfHarm', label: 'Is anyone thinking about self-harm or suicide, or has anyone recently attempted to hurt themselves?' },
  { key: 'violenceThreat', label: 'Has there been violence, a serious threat, or access to something that could cause serious harm?' },
  { key: 'suspectedAbuse', label: 'Do you suspect that a student is being abused, neglected, exploited, or seriously harmed?' },
  { key: 'urgentHelp', label: 'Does this concern require urgent help before the next school day?' },
  { key: 'otherUrgentSafety', label: 'Is there another urgent safety issue that authorized school personnel need to know immediately?' },
]

const RESPONSE_OPTIONS = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unsure', label: 'I am not sure' },
  { value: 'prefer_to_explain', label: 'Prefer to explain in the description' },
]

const SafetyGate = ({ responses, onChange }) => {
  const showEmergencyGuidance = responses.immediateDanger === 'yes'

  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 sm:p-5" data-testid="safety-gate">
      <div>
        <h3 className="text-base font-bold text-gray-900">Immediate safety check *</h3>
        <p className="mt-1 text-sm leading-relaxed text-gray-700">
          Answer each question so authorized school personnel can prioritize the concern. These answers do not determine a diagnosis or final risk classification.
        </p>
      </div>

      {showEmergencyGuidance && (
        <div className="mt-4 rounded-xl border-2 border-red-400 bg-red-50 p-4 text-red-900" role="alert" data-testid="emergency-guidance">
          <p className="font-bold">Get immediate help now</p>
          <p className="mt-1 text-sm leading-relaxed">
            If anyone is in immediate danger, contact the school&apos;s approved emergency contact or local emergency services now. Submitting this form does not guarantee an immediate response. You may continue submitting so authorized school personnel can review the concern.
          </p>
        </div>
      )}

      <div className="mt-4 space-y-4">
        {SAFETY_QUESTIONS.map((question, index) => (
          <fieldset key={question.key} className="rounded-lg border border-amber-200 bg-white p-3">
            <legend className="px-1 text-sm font-semibold text-gray-800">
              {index + 1}. {question.label}
            </legend>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {RESPONSE_OPTIONS.map(option => (
                <label key={option.value} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-gray-700 hover:bg-amber-50">
                  <input
                    type="radio"
                    name={`safety-${question.key}`}
                    value={option.value}
                    checked={responses[question.key] === option.value}
                    onChange={() => onChange(question.key, option.value)}
                    className="h-4 w-4 border-gray-300 text-amber-600 focus:ring-amber-500"
                    required
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
    </section>
  )
}

export default SafetyGate
