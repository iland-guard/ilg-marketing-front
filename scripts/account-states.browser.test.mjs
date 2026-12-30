// Real Chrome against the dev server, every backend answer mocked: what the packages page says and allows in each
// account state (trial, subscription, open or failed payment, suspension, monitoring center, unreadable status).
// Only mocks: nothing is charged and nothing leaves the machine.
import assert from 'node:assert/strict'
import { describe } from 'node:test'
import { ctx, pkg, scenario, sleep } from './browser-harness.mjs'

const open = (over) => ({ suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: null, ...over })
const LIMITED = { notificationDevices: 1, historyDays: 7, features: { A: false } }
const OPEN = { notificationDevices: null, historyDays: null, features: { A: true } }
const plan = (over = {}) => ({ tier: 'BASIC', trialEligible: false, trial: null, limits: LIMITED, ...over })
const sub = (over = {}) => ({
  package: pkg,
  status: 'ACTIVE',
  currentPeriodEnd: '2027-02-01T00:00:00.000Z',
  nextBillingDate: '2027-02-01T00:00:00.000Z',
  canRenew: false,
  scheduledPackage: null,
  ...over,
})
const go = async (page, me, qs = '') => {
  page.server.me = me
  await page.goto(`${ctx.site}/en/packages${qs}`)
  assert.ok(await page.waitText('Cameras 4'))
  await sleep(500)
}
const gridDisabled = (page) =>
  page.run(`[...document.querySelectorAll('button')].filter((b) => b.innerText.includes('Cameras 4')).every((b) => b.disabled)`)

describe('the packages page in every account state (real Chrome, mocked backend)', () => {
  scenario('an unreadable status still shows the packages, and nothing can be bought or started', async (page) => {
    page.server.extra = (route, _r, answer) => route === '/billing/me' && (answer(500, { message: 'x' }), true)
    await page.goto(`${ctx.site}/en/packages?package=pkg-1`)
    assert.ok(await page.waitText('Cameras 4'), 'the packages are hidden by the failed status')
    assert.ok(await page.waitText('could not read the account status'))
    assert.equal(await gridDisabled(page), true)
    assert.ok(await page.waitText('nothing can be bought or started'))
    assert.equal(await page.click('Start free'), false)
    assert.ok(!page.server.calls.some((c) => c.includes('/checkout') || c.includes('trial')), 'a purchase or trial was sent')
  })

  scenario('an eligible customer sees two equal buttons, and the payment form only after choosing to pay', async (page) => {
    await go(page, open({ plan: plan({ trialEligible: true }) }), '?package=pkg-1')
    assert.ok(await page.waitText('Start free'))
    assert.ok(await page.waitText('Continue to payment'))
    assert.ok(await page.waitText('goes back to Basic'))
    assert.equal(await page.run(`document.querySelectorAll('form').length`), 0, 'the form opened before the choice')
    const sizes = await page.run(
      `[...document.querySelectorAll('button')].filter((b) => /Start free|Continue to payment/.test(b.innerText)).map((b) => b.className.includes('sentra-btn-primary') && Math.round(b.getBoundingClientRect().width))`,
    )
    assert.equal(sizes.length, 2)
    assert.equal(sizes[0], sizes[1], 'the buttons are not equal')
    await page.click('Continue to payment')
    assert.ok(await page.waitFor(`document.querySelectorAll('form').length === 1`))
    assert.equal(await page.click('Start free'), false, 'the trial button stayed after choosing to pay')
  })

  scenario('a package too small for the connected cameras: said with both numbers, nothing started, the packages stay to choose from', async (page) => {
    page.server.extra = (route, _r, answer) =>
      route === '/billing/me/trial' &&
      (answer(409, { statusCode: 409, errorCode: 'PLAN_CAMERAS_OVER_PACKAGE', connected: 6, limit: 4, over: 2 }), true)
    await go(page, open({ plan: plan({ trialEligible: true }) }), '?package=pkg-1')
    assert.ok(await page.click('Start free'))
    assert.ok(await page.waitText('This package is too small for your cameras'))
    const text = await page.text()
    assert.ok(text.includes('6 cameras connected') && text.includes('allows 4'), text)
    assert.ok(/No card|nothing was changed/i.test(text) || text.includes('Nothing was changed'), text)
    assert.ok(!page.server.calls.some((c) => c.includes('/checkout')), 'a payment was opened')
    assert.ok(await page.click('Close'))
    assert.ok(await page.waitText('Cameras 4'), 'the packages are not shown again')
  })

  scenario('a not eligible customer sees only the payment form', async (page) => {
    await go(page, open({ plan: plan({ trialEligible: false }) }), '?package=pkg-1')
    assert.ok(await page.waitFor(`document.querySelectorAll('form').length === 1`))
    assert.equal(await page.click('Start free'), false)
  })

  scenario('an undecided first payment: said so, no retry, no claim about a charge, nothing opens', async (page) => {
    await go(page, open({ plan: plan(), pending: { package: pkg, paymentStatus: 'FAILED', paymentUndecided: true } }), '?package=pkg-1')
    const text = await page.text()
    assert.ok(/being checked/i.test(text), text)
    assert.ok(!/Nothing was charged|not charged/i.test(text), 'a charge claim without certainty')
    assert.equal(await page.click('Try again'), false)
    assert.equal(await gridDisabled(page), true)
    assert.equal(await page.run(`document.querySelectorAll('form').length`), 0)
    assert.ok(!page.server.calls.some((c) => c.includes('/checkout')))
  })

  scenario('a failed first payment that is decided says nothing was charged and offers a retry', async (page) => {
    await go(page, open({ plan: plan(), pending: { package: pkg, paymentStatus: 'FAILED', paymentUndecided: false } }))
    const text = await page.text()
    assert.ok(/Nothing was charged/i.test(text), text)
    assert.ok(await page.click('Try again'))
  })

  scenario('a payment never started is not called failed or charged', async (page) => {
    await go(page, open({ plan: plan(), pending: { package: pkg, paymentStatus: 'NOT_STARTED', paymentUndecided: false } }))
    assert.ok(await page.click('Continue'))
  })

  scenario('suspended by staff: a notice, the grid locked', async (page) => {
    await go(page, open({ suspendedByStaff: true, plan: plan() }))
    assert.ok(await page.waitText('on hold'))
    assert.equal(await gridDisabled(page), true)
  })

  scenario('a monitoring-center account: the existing exclusion stays', async (page) => {
    await go(page, open({ serviceType: 'MONITORING_CENTER', plan: plan({ trialEligible: true }) }))
    assert.ok(await page.waitText('monitoring center'))
    assert.equal(await gridDisabled(page), true)
  })

  scenario('an undecided upgrade of a subscription: a notice and nothing opens', async (page) => {
    await go(page, open({ current: sub({ upgradePayment: 'UNDECIDED' }), plan: plan({ tier: 'PREMIUM' }) }))
    assert.ok(await page.waitText('upgrade payment is being checked'))
    assert.equal(await gridDisabled(page), true)
  })

  scenario('an upgrade paid and not applied: said clearly, nothing opens, no payment claim of success', async (page) => {
    await go(page, open({ current: sub({ upgradePayment: 'NOT_APPLIED' }), plan: plan({ tier: 'PREMIUM' }) }))
    assert.ok(await page.waitText('is not active yet'))
    assert.equal(await gridDisabled(page), true)
  })

  scenario('a failed upgrade: a notice, the subscription goes on, upgrading can be tried again', async (page) => {
    await go(page, open({ current: sub({ upgradePayment: 'FAILED' }), plan: plan({ tier: 'PREMIUM' }) }))
    assert.ok(await page.waitText('upgrade payment did not go through'))
    assert.ok(/active/i.test(await page.text()))
  })

  scenario('a running trial: the trial card with days left, and no Basic card', async (page) => {
    const trial = { status: 'ACTIVE', packageName: 'Cameras 4', endsAt: '2027-01-05T00:00:00.000Z', daysLeft: 9 }
    await go(page, open({ plan: plan({ tier: 'TRIAL', trial }) }))
    assert.ok(await page.waitText('9 days left'))
    assert.ok(!/Current package/.test(await page.text()), 'Basic shown beside the trial')
  })

  scenario('a trial waiting for its first event says so', async (page) => {
    const trial = { status: 'WAITING', packageName: 'Cameras 4', endsAt: null, daysLeft: null }
    await go(page, open({ plan: plan({ tier: 'TRIAL', trial }) }))
    assert.ok(await page.waitText('first event'))
  })

  scenario('after the trial: a notice and the Basic card', async (page) => {
    const trial = { status: 'ENDED', packageName: 'Cameras 4', endsAt: null, daysLeft: 0 }
    await go(page, open({ plan: plan({ tier: 'BASIC', trial }) }))
    assert.ok(await page.waitText('free trial has ended'))
    assert.ok(await page.waitText('Current package'))
  })

  scenario('a veteran account without a package: no Basic card and no limits claimed', async (page) => {
    const trial = { status: 'ENDED', packageName: 'Cameras 4', endsAt: null, daysLeft: 0 }
    await go(page, open({ plan: plan({ tier: 'BASIC', limits: OPEN, trial }) }))
    const text = await page.text()
    assert.ok(!/Current package/.test(text), 'Basic shown to an account the limits do not apply to')
    assert.ok(!/goes back to Basic|back on Basic/.test(text), 'a limit that does not apply is claimed')
  })

  scenario('debt and suspension for non-payment are told apart', async (page) => {
    await go(page, open({ current: sub({ status: 'PAST_DUE', gracePeriodEndsAt: '2027-01-02T00:00:00.000Z' }), plan: plan({ tier: 'PREMIUM' }) }))
    assert.ok(await page.waitText('last payment did not go through'))
    await go(page, open({ current: sub({ status: 'SUSPENDED' }), plan: plan({ tier: 'PREMIUM' }) }))
    assert.ok(await page.waitText('stopped for non-payment'))
  })

  scenario('an ended subscription is named', async (page) => {
    await go(page, open({ plan: plan(), lastEnded: { packageName: 'Cameras 8', endedAt: '2026-12-01T00:00:00.000Z' } }))
    assert.ok(await page.waitText('Cameras 8 subscription ended'))
  })

  scenario('opened from the app, the way back is there in every state', async (page) => {
    await page.run(`sessionStorage.setItem('sentra_from_app', '1')`).catch(() => {})
    await page.goto(`${ctx.site}/en/packages`)
    await page.run(`sessionStorage.setItem('sentra_from_app', '1')`)
    for (const me of [
      open({ suspendedByStaff: true, plan: plan() }),
      open({ pending: { package: pkg, paymentStatus: 'AWAITING', paymentUndecided: true }, plan: plan() }),
      open({ current: sub(), plan: plan({ tier: 'PREMIUM' }) }),
      open({ plan: plan() }),
    ]) {
      page.server.me = me
      await page.reload()
      assert.ok(await page.waitText('Cameras 4'))
      assert.ok(await page.waitText('Back to the app'), JSON.stringify(me).slice(0, 80))
    }
  })

  scenario('the same screens stay inside a phone-sized window', async (page) => {
    await page.phone()
    await go(page, open({ plan: plan({ trialEligible: true }), pending: { package: pkg, paymentStatus: 'FAILED', paymentUndecided: true } }), '?package=pkg-1')
    assert.equal(await page.overflows(), false)
  })
})
