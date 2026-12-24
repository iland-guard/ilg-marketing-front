/**
 * A first suggestion for the billing country, from the browser's time zone. Only the two markets of the
 * product are recognised; any other zone gives no suggestion and the customer chooses. The suggestion is
 * shown to the customer, who can change it, and it never overrides a country the account already holds.
 */
const ISRAEL_ZONES = new Set(['Asia/Jerusalem', 'Asia/Tel_Aviv', 'Israel'])

const US_ZONES = new Set([
  'America/New_York',
  'America/Detroit',
  'America/Chicago',
  'America/Denver',
  'America/Boise',
  'America/Phoenix',
  'America/Los_Angeles',
  'America/Anchorage',
  'America/Juneau',
  'America/Sitka',
  'America/Nome',
  'America/Adak',
  'America/Menominee',
  'Pacific/Honolulu',
])

const US_ZONE_PREFIXES = ['America/Indiana/', 'America/Kentucky/', 'America/North_Dakota/', 'US/']

export function countryFromTimeZone(timeZone?: string): string | undefined {
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  if (!zone) return undefined
  if (ISRAEL_ZONES.has(zone)) return 'IL'
  if (US_ZONES.has(zone) || US_ZONE_PREFIXES.some((prefix) => zone.startsWith(prefix))) return 'US'
  return undefined
}
