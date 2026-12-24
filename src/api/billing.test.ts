// Run with: node --test src/api/billing.test.ts
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { ACCOUNT_CHOICE_REQUIRED, BillingError, endBillingSession, exchangeHandoff, forgetBillingProfile, readBillingProfile, signInWithPassword, verifyPhoneCode } from './billing.ts'

const realFetch = globalThis.fetch

/** Answers each backend path with a canned body and remembers the calls. */
function fakeBackend(answers: Record<string, unknown>) {
  const calls: { path: string; auth?: string }[] = []
  globalThis.fetch = (async (url: string, init: { headers?: Record<string, string> }) => {
    const path = new URL(url).pathname
    calls.push({ path, auth: init.headers?.Authorization })
    return { ok: true, status: 200, json: async () => answers[path] ?? {} }
  }) as never
  return calls
}

afterEach(() => {
  globalThis.fetch = realFetch
})

describe('the name shown after a sign-in', () => {
  it('comes with the session, holds no token, and is forgotten on sign-out', async () => {
    const stored = new Map<string, string>()
    ;(globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    }
    fakeBackend({
      '/billing/handoff/exchange': { sessionToken: 'limited-session', account: { name: 'Dana', email: null, phone: '+15551234' } },
    })

    await exchangeHandoff('one-time')

    assert.deepEqual(readBillingProfile(), { displayName: 'Dana', phone: '+15551234' })
    assert.ok(![...stored.values()].some((value) => value.includes('limited-session')))
    forgetBillingProfile()
    assert.equal(readBillingProfile(), null)
    delete (globalThis as { localStorage?: unknown }).localStorage
  })
})

describe('signing in on the website', () => {
  it('turns the full sign-in token into a billing session and never returns it', async () => {
    const calls = fakeBackend({
      '/mobile-auth/login': { tokens: { accessToken: 'full-cognito-token' } },
      '/billing/me/web-handoff': { code: 'one-time' },
      '/billing/handoff/exchange': { sessionToken: 'limited-session' },
    })

    const auth = await signInWithPassword('a@example.com', 'secret')

    assert.equal(auth, 'BillingSession limited-session')
    assert.deepEqual(calls.map((call) => call.path), ['/mobile-auth/login', '/billing/me/web-handoff', '/billing/handoff/exchange'])
    assert.equal(calls[1].auth, 'Bearer full-cognito-token') // used once, to ask for the code
    assert.equal(calls[2].auth, undefined)
  })

  it('signing out asks the server to end the session, and a failure does not stop the sign-out', async () => {
    const calls = fakeBackend({})
    await endBillingSession('BillingSession limited-session')
    assert.deepEqual(calls, [{ path: '/billing/handoff/end', auth: 'BillingSession limited-session' }])

    globalThis.fetch = (async () => {
      throw new Error('offline')
    }) as never
    await assert.doesNotReject(endBillingSession('BillingSession limited-session'))
  })
})

describe('signing in on the website by phone', () => {
  it('asks the server to offer the account choice, and opens no second account when it is needed', async () => {
    let sent: Record<string, unknown> = {}
    globalThis.fetch = (async (_url: string, init: { body?: string }) => {
      sent = JSON.parse(init.body ?? '{}')
      return { ok: true, status: 200, json: async () => ({ accountChoiceRequired: true, tokens: { accessToken: 'x' } }) }
    }) as never

    await assert.rejects(
      () => verifyPhoneCode('+972501234567', '123456', 'session'),
      (error: unknown) => error instanceof BillingError && error.code === ACCOUNT_CHOICE_REQUIRED,
    )
    assert.equal(sent.supportsAccountChoice, true)
  })
})
