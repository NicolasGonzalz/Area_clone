export function formatDate(value: string, language: string) {
  return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

export function formatDuration(startedAt: string, finishedAt: string | null, language: string) {
  if (!finishedAt) return '-'
  const seconds = (Date.parse(finishedAt) - Date.parse(startedAt)) / 1000
  const [value, unit] = seconds < 60 ? [seconds, 'second'] : [seconds / 60, 'minute']
  return new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: 1 }).format(value)
}
