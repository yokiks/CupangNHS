const ConcernCategorySelector = ({
  groups,
  selectedGroupKey,
  selectedCategoryKey,
  onGroupChange,
  onCategoryChange,
  loading = false,
  error = '',
}) => {
  if (loading) {
    return (
      <div className="rounded-xl border border-gray-200 bg-gray-50 p-5" role="status">
        <div className="h-5 w-48 animate-pulse rounded-lg bg-gray-200" />
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[1, 2, 3, 4].map(item => <div key={item} className="h-16 animate-pulse rounded-xl bg-gray-200" />)}
        </div>
        <span className="sr-only">Loading concern categories</span>
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700" role="alert">
        {error}
      </div>
    )
  }

  const selectedGroup = groups.find(group => group.key === selectedGroupKey)

  return (
    <div className="space-y-5" data-testid="concern-category-selector">
      <fieldset>
        <legend className="text-base font-bold text-gray-800">1. What area best matches your concern? *</legend>
        <p className="mt-1 text-sm text-gray-600">Choose a general area first. You will select the specific concern next.</p>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Concern group">
          {groups.map(group => {
            const selected = group.key === selectedGroupKey
            return (
              <button
                key={group.key}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onGroupChange(group.key)}
                className={`rounded-xl border-2 p-4 text-left transition focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 ${
                  selected
                    ? 'border-primary-600 bg-primary-50 text-primary-900 shadow-sm'
                    : 'border-gray-200 bg-white text-gray-700 hover:border-primary-300 hover:bg-primary-50/40'
                }`}
              >
                <span className="block font-semibold">{group.label}</span>
                <span className="mt-1 block text-xs text-gray-500">
                  {group.categories.length} {group.categories.length === 1 ? 'category' : 'categories'}
                </span>
              </button>
            )
          })}
        </div>
      </fieldset>

      {selectedGroup && (
        <fieldset className="rounded-xl border border-primary-100 bg-primary-50/40 p-4">
          <legend className="px-1 text-base font-bold text-gray-800">2. Select the specific concern *</legend>
          <p className="mb-3 mt-1 text-sm text-gray-600">Only categories under {selectedGroup.label} are shown.</p>
          <div className="space-y-2" role="radiogroup" aria-label="Specific concern category">
            {selectedGroup.categories.map(category => {
              const selected = category.key === selectedCategoryKey
              return (
                <label
                  key={category.key}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                    selected
                      ? 'border-primary-600 bg-white shadow-sm'
                      : 'border-gray-200 bg-white/80 hover:border-primary-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="concernCategory"
                    value={category.key}
                    checked={selected}
                    onChange={() => onCategoryChange(category.key)}
                    className="mt-1 h-4 w-4 border-gray-300 text-primary-600 focus:ring-primary-500"
                    required
                  />
                  <span>
                    <span className="block text-sm font-semibold text-gray-800">{category.label}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-gray-600">{category.studentDescription}</span>
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>
      )}
    </div>
  )
}

export default ConcernCategorySelector
