/**
 * Where a language-less address (the app's and the stores' links) is sent: the same page in the visitor's language,
 * keeping the query and the anchor (e.g. /terms#cancellation lands on the cancellation section).
 */
export function langRedirectTarget(lang: string, path: string, search = '', hash = ''): string {
  return `/${lang}${path}${search}${hash}`
}
