import type { TFunction } from 'i18next'

const translatedCodes = [
  'weather_not_configured', 'weather_unreachable', 'weather_bad_response',
  'discord_not_configured', 'discord_not_connected', 'discord_channel_not_owned', 'discord_invalid_channel',
  'discord_unreachable', 'discord_bad_response',
  'github_not_connected', 'github_invalid_repo', 'github_rate_limited', 'github_unreachable', 'github_bad_response',
  'service_timeout', 'credentials_not_configured', 'credentials_unreadable', 'invalid_config', 'unknown_node',
]

export function triggerErrorReason(code: string, t: TFunction) {
  if (translatedCodes.includes(code)) return t(`dashboard.triggerErrors.${code}`)
  return t('dashboard.triggerErrors.unknown', { code })
}
