import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { langRedirectTarget } from './langRedirect.ts'

test('a language-less address keeps its anchor and query', () => {
  assert.equal(langRedirectTarget('en', '/terms', '', '#cancellation'), '/en/terms#cancellation')
  assert.equal(langRedirectTarget('he', '/packages', '?x=1', ''), '/he/packages?x=1')
})

// The app links to these without a language (mobile_app src/constants/appLinks.ts). Without a language-less
// route the address is read as an invalid language and ends on the home page.
test('every legal page the app links to has a language-less route', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
  for (const page of ['/terms', '/privacy-policy', '/recurring-terms']) {
    assert.ok(app.includes(`path="${page}"`), `${page} has no language-less route`)
  }
})
