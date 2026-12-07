import { getRegionName, provinces, type UserLocation } from '../location.js'
import type { Locale } from '../settings.js'
import { formatDate } from '../../utils/format.js'
import { translate } from '../../i18n/index.js'

const locationName = (location: UserLocation | null, locale: Locale): string => {
  if (!location) {
    return ''
  }
  if (location.region === 'CN' && locale === 'zh-CN') {
    const province = provinces.find((item) => item.code === location.province)
    const city = province?.cities.find((item) => item.code === location.city)
    return city?.name ?? province?.name ?? getRegionName('CN', locale)
  }
  return getRegionName(location.region, locale)
}

/** 模型约定的五项信息；日期与星期使用浏览器本地时区，避免 UTC 日期跨日。 */
export const createLatestReminder = (
  { locale, location }: { locale: Locale; location: UserLocation | null },
  now = new Date()
): string => {
  return [
    formatDate(now),
    new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(now),
    locationName(location, locale),
    'Web',
    translate('latestReminderLanguage'),
  ].join(',')
}

/** Current runtime context for standard API system messages; no live location lookup. */
export const createGenericSystemContext = (
  { locale, location, provider }: { locale: Locale; location: UserLocation | null; provider: { model: string } },
  now = new Date()
): string => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown'
  const offset = -now.getTimezoneOffset()
  const pad = (n: number) => String(n).padStart(2, '0')
  const time = pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds())
  const offsetText = (offset >= 0 ? '+' : '-') + pad(Math.floor(Math.abs(offset) / 60)) + ':' + pad(Math.abs(offset) % 60)
  const place = location?.region === 'CN'
    ? [...new Set([getRegionName('CN', locale), locationName(location, 'zh-CN')].filter(Boolean))].join(', ')
    : locationName(location, locale)
  return [
    'You are a helpful assistant.',
    'Application context, supplied by the client and not independently verified:',
    'Device local date and time: ' + formatDate(now) + ' ' + time + ' (UTC' + offsetText + ', ' + zone + ').',
    'Day of week: ' + new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(now) + '.',
    'Preferred interface language: ' + (locale === 'zh-CN' ? 'Simplified Chinese' : 'English') + '. Follow explicit user language requests.',
    'Selected API model ID (routing label, not verified model identity): ' + JSON.stringify(provider.model) + '.',
    place
      ? 'User-configured location: ' + place + '. This is a manually selected place, not live GPS or verified physical location. Make that distinction when asked where the user is.'
      : 'No user-configured location is available. Do not infer physical location from device time zone.',
  ].join('\n')
}
