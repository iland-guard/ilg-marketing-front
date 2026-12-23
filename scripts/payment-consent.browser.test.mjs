// Real Chrome against the local dev server, with every backend answer and the card script mocked: the consent
// box, a change of package, stopping and resuming the renewal, an old version of the terms, the withdrawal form.
// Only the mock payment provider is used; nothing is charged and nothing leaves the machine.
import assert from 'node:assert/strict'
import { describe } from 'node:test'
import { ctx, pkg, scenario, sleep } from './browser-harness.mjs'

const VERSION = '2026-12-20'
const bigger = { ...pkg, id: 'pkg-2', name: 'Cameras 8', maxCameras: 8, priceCents: 5200 }
const current = (over = {}) => ({
  package: pkg,
  status: 'ACTIVE',
  currentPeriodEnd: '2027-02-01T00:00:00.000Z',
  nextBillingDate: '2027-02-01T00:00:00.000Z',
  canRenew: false,
  scheduledPackage: null,
  ...over,
})
const required = { recurringConsentRequired: true, legalDocumentsVersion: VERSION }
const withConsent = (page, over = {}) => {
  page.server.packageList = { packages: [pkg, bigger], countryCurrencies: {}, singleMarketCurrency: 'EUR', ...required, ...over }
}
const openPackage = async (page, id = 'pkg-1', lang = 'en') => {
  await page.goto(`${ctx.site}/${lang}/packages?package=${id}`)
  await sleep(900)
}
const bodyOf = (page, route) => page.server.bodies.filter((entry) => entry.route === route).at(-1)?.body

describe('the consent to the recurring charge (real Chrome, mocked backend and mocked card)', () => {
  scenario('a paid package asks for an unticked consent, and the pay form waits for it', async (page) => {
    withConsent(page)
    await openPackage(page)
    assert.ok(await page.waitText('Cameras 4'))
    assert.equal(await page.checkbox(), false, 'the box was ticked in advance')
    assert.equal(await page.run(`document.querySelectorAll('input[type=checkbox]').length`), 1)
    assert.equal(await page.buttonDisabled('Continue to payment'), true, 'the form can be sent without the consent')
    const text = await page.text()
    assert.ok(/recurring charge/i.test(text) && /€32/.test(text), 'the box does not name the amount')
    for (const label of ['Terms of Use', 'Recurring billing terms', 'Cancellation and refunds', 'Privacy Policy']) {
      assert.ok(await page.clickLink(label), `no link to ${label}`)
    }
    await page.tick()
    assert.equal(await page.buttonDisabled('Continue to payment'), false)
  })

  scenario('the consent and the version of the documents are sent with the payment', async (page) => {
    withConsent(page)
    await openPackage(page)
    assert.ok(await page.waitText('Cameras 4'))
    await page.tick()
    await page.run(`document.querySelector('form button[type=submit]')?.click()`)
    assert.ok(await page.waitFor(`/Pay /.test(document.body.innerText)`))
    const body = bodyOf(page, '/billing/me/checkout')
    assert.equal(body.recurringConsent, true)
    assert.equal(body.documentsVersion, VERSION)
  })

  scenario('no box and no demand while automatic charging is not connected', async (page) => {
    await openPackage(page)
    assert.ok(await page.waitText('Cameras 4'))
    assert.equal(await page.run(`document.querySelectorAll('input[type=checkbox]').length`), 0)
    assert.equal(await page.buttonDisabled('Continue to payment'), false)
    assert.ok(!(await page.text()).includes('Stop automatic renewal'))
  })

  scenario('an old version of the terms: the page loads the new one and asks again', async (page) => {
    withConsent(page)
    let refused = false
    page.server.extra = (route, request, answer) => {
      if (route === '/billing/me/checkout' && !refused) {
        refused = true
        withConsent(page, { legalDocumentsVersion: '2027-03-01' })
        answer(400, { errorCode: 'BILLING_LEGAL_DOCUMENTS_OUTDATED' })
        return true
      }
      return false
    }
    await openPackage(page)
    assert.ok(await page.waitText('Cameras 4'))
    await page.tick()
    await page.run(`document.querySelector('form button[type=submit]')?.click()`)
    await sleep(1500)
    assert.equal(page.server.opened, 0, 'a payment was opened on the old version')
    assert.equal(await page.checkbox(), false, 'the consent was kept for the new documents')
    await page.tick()
    await page.run(`document.querySelector('form button[type=submit]')?.click()`)
    assert.ok(await page.waitFor(`/Pay /.test(document.body.innerText)`))
    assert.equal(bodyOf(page, '/billing/me/checkout').documentsVersion, '2027-03-01')
  })

  scenario('a paid upgrade needs the consent; a change of the same price needs none', async (page) => {
    withConsent(page)
    page.server.me = { suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: current() }
    page.server.extra = (route, request, answer) => {
      if (route === '/billing/me/plan-change-preview') {
        const id = new URL(request.url).searchParams.get('packageId')
        answer(200, {
          kind: id === 'pkg-2' ? 'UPGRADE' : 'CAPACITY_INCREASE',
          currency: 'EUR', immediateAmountCents: 2000, newMonthlyPriceCents: 5200, newBillingCycle: 'MONTHLY',
          newMaxCameras: 8, effectiveAt: '2027-01-10T00:00:00.000Z', nextBillingDate: '2027-02-01T00:00:00.000Z',
          camerasUsed: 2, camerasOverNewLimit: 0,
        })
        return true
      }
      if (route === '/billing/me/upgrade') {
        page.server.opened += 1
        answer(200, { mode: 'IN_PAGE', transactionId: 'txn-up', sessionToken: 's', merchantId: 'm', merchantSiteId: 's', env: 'int', amountCents: 2000, currency: 'EUR', cardHolderName: 'T', email: 't@e.com' })
        return true
      }
      return false
    }
    await openPackage(page, 'pkg-2')
    assert.ok(await page.waitText('Cameras 8'))
    assert.ok(await page.waitFor(`document.querySelectorAll('input[type=checkbox]').length === 1`), 'no consent box on a paid upgrade')
    assert.equal(await page.checkbox(), false)
    assert.equal(await page.buttonDisabled('Confirm and pay'), true)
    await page.tick()
    await page.click('Confirm and pay')
    await sleep(1000)
    const body = bodyOf(page, '/billing/me/upgrade')
    assert.equal(body.changeConsent, true)
    assert.equal(body.documentsVersion, VERSION)
  })

  scenario('a change that keeps the price asks for no consent', async (page) => {
    withConsent(page)
    page.server.me = { suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: current() }
    page.server.extra = (route, request, answer) => {
      if (route === '/billing/me/plan-change-preview') {
        answer(200, {
          kind: 'CAPACITY_INCREASE', currency: 'EUR', immediateAmountCents: 0, newMonthlyPriceCents: 3200, newBillingCycle: 'MONTHLY',
          newMaxCameras: 8, effectiveAt: '2027-01-10T00:00:00.000Z', nextBillingDate: '2027-02-01T00:00:00.000Z',
          camerasUsed: 2, camerasOverNewLimit: 0,
        })
        return true
      }
      if (route === '/billing/me/plan-change') return answer(200, { success: true }), true
      return false
    }
    await openPackage(page, 'pkg-2')
    assert.ok(await page.waitText('Cameras 8'))
    await sleep(800)
    assert.equal(await page.run(`document.querySelectorAll('input[type=checkbox]').length`), 0)
  })

  scenario('stop the renewal, then resume it only with a new consent', async (page) => {
    withConsent(page)
    page.server.me = { suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: current() }
    page.server.extra = (route, request, answer) => {
      if (route === '/billing/me/cancel-renewal') {
        page.server.me = { ...page.server.me, current: current({ cancelAtPeriodEnd: true }) }
        return answer(200, { success: true }), true
      }
      if (route === '/billing/me/resume-renewal') {
        page.server.me = { ...page.server.me, current: current() }
        return answer(200, { success: true }), true
      }
      return false
    }
    await page.goto(`${ctx.site}/en/packages`)
    assert.ok(await page.waitText('Stop automatic renewal'))
    await page.click('Stop automatic renewal')
    assert.ok(await page.waitText('Resume automatic renewal'), 'the page did not show the renewal as stopped')
    assert.ok(page.server.calls.includes('POST /billing/me/cancel-renewal'))
    assert.ok(!page.server.calls.includes('POST /billing/me/resume-renewal'))
    await page.click('Resume automatic renewal')
    assert.ok(await page.waitFor(`document.querySelectorAll('input[type=checkbox]').length === 1`))
    assert.equal(await page.checkbox(), false)
    assert.equal(await page.buttonDisabled('Resume renewal'), true, 'the renewal can be resumed without the consent')
    await page.tick()
    await page.click('Resume renewal')
    assert.ok(await page.waitText('Stop automatic renewal'))
    const body = bodyOf(page, '/billing/me/resume-renewal')
    assert.deepEqual({ ...body }, { recurringConsent: true, language: 'en', documentsVersion: VERSION })
  })

  scenario('resuming a stopped renewal shows and sends what the next renewal will charge, not the running package', async (page) => {
    withConsent(page)
    const yearly = { ...pkg, id: 'pkg-3', name: 'Cameras 8 yearly', maxCameras: 8, priceCents: 30000, billingCycle: 'YEARLY' }
    page.server.me = {
      suspendedByStaff: false, billingCountry: 'IL', needsEmail: false,
      current: current({
        cancelAtPeriodEnd: true, extraCameras: 0, maxCameras: 4, priceCents: 3200, scheduledPackage: yearly, scheduledExtraCameras: 2,
        nextRenewal: { package: yearly, extraCameras: 2, maxCameras: 10, priceCents: 34000 },
      }),
    }
    await page.goto(`${ctx.site}/en/packages`)
    assert.ok(await page.waitText('Resume automatic renewal'))
    await page.click('Resume automatic renewal')
    assert.ok(await page.waitFor(`document.querySelectorAll('input[type=checkbox]').length === 1`))
    const text = await page.text()
    assert.ok(text.includes('€340 every year'), 'the consent does not show the yearly price with the extra cameras')
    assert.ok(text.includes('Cameras 8 yearly') && text.includes('up to 10 cameras'), 'the package and quota due are not shown')
    assert.ok(!text.includes('€32 every month'), 'the consent shows the running monthly price')
    assert.ok(await page.run(`[...document.querySelectorAll('button')].some((b) => b.innerText.includes('€340'))`), 'the button does not name the amount')
  })

  scenario('another person signing in on the same page never sees the previous person\'s name in the form', async (page) => {
    const names = { 'Bearer test-token': 'Alice', 'Bearer other-token': 'Bob' }
    page.server.extra = (route, request, answer) => {
      if (route !== '/billing/me/billing-details') return false
      return answer(200, { firstName: names[request.headers.Authorization], lastName: 'Stone', country: 'IL' }), true
    }
    await page.goto(`${ctx.site}/en/packages?package=pkg-1`)
    const first = `document.querySelector('input[aria-label="First name"]')?.value`
    assert.ok(await page.waitFor(`${first} === 'Alice'`), 'the form did not start with the signed-in person')
    // Signed out in the header and another person signed in, with no refresh.
    await page.run(`localStorage.setItem('sentra_billing_auth', 'Bearer other-token'); window.dispatchEvent(new Event('sentra-billing-auth'))`)
    assert.ok(await page.waitFor(`${first} === 'Bob'`), 'the form kept the previous person or never refilled')
    assert.ok(!(await page.run(`document.body.innerText + [...document.querySelectorAll('input')].map((x) => x.value).join(' ')`)).includes('Alice'))
  })

  scenario('a failed stop, resume or keep-my-plan says so and leaves the page as the server holds it', async (page) => {
    withConsent(page)
    const yearly = { ...pkg, id: 'pkg-3', name: 'Cameras 8 yearly', maxCameras: 8, priceCents: 30000, billingCycle: 'YEARLY' }
    page.server.me = { suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: current({ scheduledPackage: yearly }) }
    page.server.extra = (route, request, answer) => {
      if (['/billing/me/cancel-renewal', '/billing/me/resume-renewal', '/billing/me/plan-change/cancel'].includes(route)) return answer(500, {}), true
      return false
    }
    const alertText = () => page.run(`[...document.querySelectorAll('[role=alert]')].map((x) => x.innerText).join(' ')`)
    await page.goto(`${ctx.site}/en/packages`)
    assert.ok(await page.waitText('Stop automatic renewal'))
    await page.click('Stop automatic renewal')
    assert.ok(await page.waitFor(`document.body.innerText.includes('We could not complete this')`), 'a failed stop was silent')
    assert.ok((await page.text()).includes('Stop automatic renewal'), 'the page claims the renewal was stopped')
    await page.click('Keep my current plan')
    assert.ok(await page.waitFor(`document.body.innerText.includes('We could not complete this')`), 'a failed keep-my-plan was silent')
    assert.ok((await page.text()).includes('Keep my current plan'), 'the page claims the scheduled change was cancelled')
    // Resume: the renewal is stopped on the server, the sheet stays open with the message.
    page.server.me = { suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: current({ cancelAtPeriodEnd: true }) }
    await page.reload()
    assert.ok(await page.waitText('Resume automatic renewal'))
    await page.click('Resume automatic renewal')
    assert.ok(await page.waitFor(`document.querySelectorAll('input[type=checkbox]').length === 1`))
    await page.tick()
    await page.click('Resume renewal')
    assert.ok(await page.waitFor(`document.body.innerText.includes('We could not complete this')`), 'a failed resume was silent')
    assert.ok(await page.run(`document.querySelectorAll('input[type=checkbox]').length === 1`), 'the resume sheet closed as if it worked')
    assert.ok((await alertText()).includes('Nothing was changed'))
  })

  scenario('a change of quantity only is shown with the renewal price including the extra cameras, and can be cancelled', async (page) => {
    withConsent(page)
    page.server.me = {
      suspendedByStaff: false, billingCountry: 'IL', needsEmail: false,
      current: current({
        extraCameras: 0, maxCameras: 4, priceCents: 3200, scheduledExtraCameras: 3,
        nextRenewal: { package: pkg, extraCameras: 3, maxCameras: 7, priceCents: 4700 },
      }),
    }
    page.server.extra = (route, request, answer) => {
      if (route === '/billing/me/plan-change/cancel') {
        page.server.me = { ...page.server.me, current: current({ extraCameras: 0, maxCameras: 4, priceCents: 3200, scheduledExtraCameras: null }) }
        return answer(200, { success: true }), true
      }
      return false
    }
    await page.goto(`${ctx.site}/en/packages`)
    assert.ok(await page.waitText('Keep my current plan'), 'a scheduled change of quantity cannot be cancelled')
    const text = await page.text()
    assert.ok(/Scheduled: Cameras 4 from .*€47/.test(text), 'the scheduled price omits the extra cameras')
    await page.click('Keep my current plan')
    assert.ok(await page.waitFor(`!document.body.innerText.includes('Keep my current plan')`))
    assert.ok(page.server.calls.includes('POST /billing/me/plan-change/cancel'))
  })

  scenario('the consent tick is cleared when the quantity, and so the amount, changes', async (page) => {
    const withExtras = { ...pkg, extraCameraPriceCents: 500, maxExtraCameras: 5 }
    withConsent(page, { packages: [withExtras, bigger] })
    const more = `document.querySelector('button[aria-label="One more extra camera"]')?.click()`
    await openPackage(page)
    assert.ok(await page.waitText('Extra cameras'))
    await page.tick()
    assert.equal(await page.checkbox(), true)
    await page.run(more)
    assert.ok(await page.waitText('€37'), 'the amount did not follow the quantity')
    assert.equal(await page.checkbox(), false, 'the tick given for €32 stayed for €37')
    assert.equal(await page.buttonDisabled('Continue to payment'), true)

    // The same on a change of the running plan: the preview is read again and the box is clear.
    page.server.me = { suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: current({ package: withExtras, extraCameras: 0, maxCameras: 4, priceCents: 3200 }) }
    page.server.extra = (route, request, answer) => {
      if (route !== '/billing/me/plan-change-preview') return false
      const extra = Number(new URL(request.url).searchParams.get('extraCameras') ?? 0)
      return answer(200, {
        kind: 'DOWNGRADE', currency: 'EUR', immediateAmountCents: 0, newMonthlyPriceCents: 3200 + extra * 500, newBillingCycle: 'MONTHLY',
        newMaxCameras: 4 + extra, effectiveAt: '2027-01-10T00:00:00.000Z', nextBillingDate: '2027-02-01T00:00:00.000Z', camerasUsed: 2, camerasOverNewLimit: 0,
      }), true
    }
    await openPackage(page)
    assert.ok(await page.waitFor(`!!document.querySelector('button[aria-label="One more extra camera"]')`))
    await page.run(more)
    assert.ok(await page.waitFor(`document.querySelectorAll('input[type=checkbox]').length === 1`))
    await page.tick()
    assert.equal(await page.checkbox(), true)
    await page.run(more)
    assert.ok(await page.waitText('€42'))
    assert.equal(await page.checkbox(), false, 'the tick stayed after the quantity changed')
  })

  scenario('the quantity of a purchase waiting for its payment survives a refresh and is the one a retry buys', async (page) => {
    const withExtras = { ...pkg, extraCameraPriceCents: 500, maxExtraCameras: 5 }
    page.server.packageList = { packages: [withExtras], countryCurrencies: {}, singleMarketCurrency: 'EUR' }
    page.server.me = {
      suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: null,
      pending: { package: withExtras, extraCameras: 3, priceCents: 4700, paymentStatus: 'FAILED' },
    }
    await openPackage(page)
    assert.ok(await page.waitText('Extra cameras'))
    assert.ok(await page.waitText('€47'), 'the sheet did not start from the waiting purchase quantity')
    await page.reload()
    assert.ok(await page.waitText('€47'), 'the quantity was lost after a refresh')
    await page.run(`document.querySelector('form button[type=submit]')?.click()`)
    assert.ok(await page.waitFor(`/Pay /.test(document.body.innerText)`))
    assert.equal(bodyOf(page, '/billing/me/checkout').extraCameras, 3, 'the retry bought a different number of cameras')
    // A quantity the customer sets by hand is not overridden by the server's.
    await page.run(`localStorage.removeItem('sentra_open_payment')`)
    await openPackage(page)
    assert.ok(await page.waitText('€47'))
    await page.run(`document.querySelector('button[aria-label="One fewer extra camera"]')?.click()`)
    assert.ok(await page.waitText('€42'))
    await sleep(500)
    assert.ok((await page.text()).includes('€42'))
  })

  scenario('paying an upgrade: the sheet shows the new plan price with its extra cameras, and what is due now apart', async (page) => {
    const withExtras = { ...bigger, extraCameraPriceCents: 500, maxExtraCameras: 5 }
    withConsent(page, { packages: [pkg, withExtras] })
    page.server.me = { suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: current() }
    page.server.extra = (route, request, answer) => {
      if (route === '/billing/me/plan-change-preview') {
        const extra = Number(new URL(request.url).searchParams.get('extraCameras') ?? 0)
        return answer(200, {
          kind: 'UPGRADE', currency: 'EUR', immediateAmountCents: 2500, newMonthlyPriceCents: 5200 + extra * 500, newBillingCycle: 'MONTHLY',
          newMaxCameras: 8 + extra, effectiveAt: '2027-01-10T00:00:00.000Z', nextBillingDate: '2027-02-01T00:00:00.000Z', camerasUsed: 2, camerasOverNewLimit: 0,
        }), true
      }
      if (route === '/billing/me/upgrade') {
        return answer(200, { mode: 'IN_PAGE', transactionId: 'txn-up', sessionToken: 's', merchantId: 'm', merchantSiteId: 's', env: 'int', amountCents: 2500, currency: 'EUR', cardHolderName: 'T', email: 't@e.com' }), true
      }
      return false
    }
    await openPackage(page, 'pkg-2')
    assert.ok(await page.waitFor(`!!document.querySelector('button[aria-label="One more extra camera"]')`))
    await page.run(`document.querySelector('button[aria-label="One more extra camera"]')?.click()`)
    assert.ok(await page.waitText('€57'))
    await page.tick()
    await page.click('Confirm and pay')
    assert.ok(await page.waitFor(`/Pay €25/.test(document.body.innerText)`), 'the card form did not open')
    // The packages behind the sheet still list their own base prices: only the sheet is read.
    const sheet = (await page.text()).split('×').at(-1)
    assert.ok(sheet.includes('€57') && /up to 9 cameras/i.test(sheet), 'the header does not show the new plan with its extra camera')
    assert.ok(sheet.includes('Pay now: €25'), 'the amount due now is not shown apart')
    assert.ok(!sheet.includes('€52'), 'the base price is shown above the prorated button')
  })

  scenario('a plan change refused for outdated terms says so, clears the tick and offers a reload', async (page) => {
    withConsent(page)
    page.server.me = { suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: current() }
    page.server.extra = (route, request, answer) => {
      if (route === '/billing/me/plan-change-preview') {
        return answer(200, {
          kind: 'DOWNGRADE', currency: 'EUR', immediateAmountCents: 0, newMonthlyPriceCents: 1900, newBillingCycle: 'MONTHLY',
          newMaxCameras: 2, effectiveAt: '2027-02-01T00:00:00.000Z', nextBillingDate: '2027-02-01T00:00:00.000Z', camerasUsed: 1, camerasOverNewLimit: 0,
        }), true
      }
      if (route === '/billing/me/plan-change') return answer(400, { errorCode: 'BILLING_LEGAL_DOCUMENTS_OUTDATED' }), true
      return false
    }
    await openPackage(page, 'pkg-2')
    assert.ok(await page.waitFor(`document.querySelectorAll('input[type=checkbox]').length === 1`))
    await page.tick()
    await page.click('Confirm the change')
    assert.ok(await page.waitText('The terms were updated while this page was open'), 'no clear message')
    assert.ok(await page.waitText('Reload the page'), 'no reload action')
    assert.equal(await page.checkbox(), false, 'the old consent was kept')
    assert.equal(await page.buttonDisabled('Confirm the change'), true, 'the same refused request can be sent again')
  })

  scenario('a link to the free package opens it but chooses nothing until the button is pressed, and says what it replaces', async (page) => {
    const free = { ...pkg, id: 'pkg-free', name: 'Free', maxCameras: 1, priceCents: 0 }
    page.server.packageList = { packages: [free, pkg], countryCurrencies: {}, singleMarketCurrency: 'EUR' }
    page.server.me = {
      suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: null,
      pending: { package: pkg, extraCameras: 0, priceCents: 3200, paymentStatus: 'FAILED' },
    }
    page.server.extra = (route, request, answer) => (route === '/billing/me/choose-free-package' ? (answer(200, { success: true }), true) : false)
    await openPackage(page, 'pkg-free')
    assert.ok(await page.waitText('cancels your purchase of Cameras 4'), 'the sheet does not say that the unpaid purchase is replaced')
    await sleep(1500)
    assert.ok(!page.server.calls.includes('POST /billing/me/choose-free-package'), 'the free package was chosen by the link alone')
    assert.equal(await page.run(`[...document.querySelectorAll('button.sentra-btn-primary')].some((b) => b.innerText === 'Choose')`), true)
    await page.run(`[...document.querySelectorAll('button.sentra-btn-primary')].find((b) => b.innerText === 'Choose').click()`)
    assert.ok(await page.waitText('The free package is chosen'))
    assert.equal(page.server.calls.filter((call) => call === 'POST /billing/me/choose-free-package').length, 1)
  })

  scenario('a sign-in link from the app never replaces an existing session without a confirmation', async (page) => {
    page.server.extra = (route, request, answer) =>
      route === '/billing/handoff/exchange' ? (answer(200, { sessionToken: 'from-app' }), true) : false
    const exchanged = () => page.server.calls.filter((call) => call === 'POST /billing/handoff/exchange').length
    await page.goto(`${ctx.site}/en/packages#handoff=code-1`)
    assert.ok(await page.waitText('You are already signed in'), 'no question before replacing the session')
    await sleep(800)
    assert.equal(exchanged(), 0, 'the code was used before the answer')
    assert.equal(await page.run(`localStorage.getItem('sentra_billing_auth')`), 'Bearer test-token')
    await page.click('Stay signed in as I am')
    await sleep(800)
    assert.equal(exchanged(), 0)
    assert.equal(await page.run(`localStorage.getItem('sentra_billing_auth')`), 'Bearer test-token', 'the session was replaced')
    assert.ok(!(await page.run(`location.hash`)), 'the code stays in the address')
    // Opened again, and this time the customer switches.
    await page.goto('about:blank')
    await page.goto(`${ctx.site}/en/packages#handoff=code-2`)
    assert.ok(await page.waitText('You are already signed in'))
    await page.click("Switch to the app's account")
    assert.ok(await page.waitFor(`localStorage.getItem('sentra_billing_auth') === 'BillingSession from-app'`), 'the account was not switched')
    assert.equal(exchanged(), 1)
    assert.equal(bodyOf(page, '/billing/handoff/exchange').code, 'code-2')
  })

  scenario('in Hebrew on a phone: right to left, the box and its links in Hebrew, nothing wider than the screen', async (page) => {
    withConsent(page)
    await page.phone()
    await openPackage(page, 'pkg-1', 'he')
    assert.ok(await page.waitFor(`document.querySelectorAll('input[type=checkbox]').length === 1`))
    assert.equal(await page.run(`getComputedStyle(document.documentElement).direction`), 'rtl')
    assert.equal(await page.run(`document.documentElement.lang`), 'he')
    assert.ok(/[\u0590-\u05ff]/.test(await page.run(`document.querySelector('input[type=checkbox]').closest('label').innerText`)))
    assert.equal(await page.overflows(), false, 'the page scrolls sideways on a phone')
    assert.equal(await page.run(`document.querySelector('input[type=checkbox]').getBoundingClientRect().width >= 16`), true)
    await page.tick()
    assert.equal(await page.checkbox(), true)
  })
})

describe('the withdrawal form (real Chrome, mocked backend)', () => {
  const fill = async (page) => {
    await page.goto(`${ctx.site}/en/cancel-transaction`)
    await sleep(900)
    assert.ok(await page.type('Full name', 'Test User'))
    assert.ok(await page.type('Email', 'test@example.com'))
    await page.run(`(() => { const el = document.querySelector('input[name=phone]'); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(el, '+972 50-123-4567'); el.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    assert.ok(await page.run(`(() => { const el = document.querySelector('textarea[name=details]'); const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; setter.call(el, 'Cameras 4, 2027-01-02, 32 EUR'); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`))
  }

  scenario('two steps: the request first, nothing is sent until the separate confirmation', async (page) => {
    page.server.extra = (route, request, answer) => {
      if (route === '/wa-support-desk/leads') return answer(201, { ok: true, inquiryId: 'i-1' }), true
      return false
    }
    await fill(page)
    await page.click('Withdraw from the contract here')
    assert.ok(await page.waitText('Confirm withdrawal'), 'no confirmation step')
    assert.ok(!page.server.calls.includes('POST /wa-support-desk/leads'), 'the request was sent before it was confirmed')
    await page.click('Edit details')
    assert.ok(await page.waitText('Withdraw from the contract here'))
    await page.click('Withdraw from the contract here')
    await page.click('Confirm withdrawal')
    assert.ok(await page.waitText('received and recorded'), 'no acknowledgement with the time')
    assert.equal(page.server.calls.filter((call) => call === 'POST /wa-support-desk/leads').length, 1)
    const lead = bodyOf(page, '/wa-support-desk/leads')
    assert.equal(lead.guestName, 'Test User')
    assert.equal(lead.guestEmail, 'test@example.com')
    assert.ok(lead.message.startsWith('[Cancellation request]') && lead.message.includes('Cameras 4, 2027-01-02, 32 EUR'), 'the request does not carry what the customer wrote')
    assert.equal(lead.notifyStaff, true)
  })

  scenario('a failed send keeps the confirmation open, with a message, and a new try works', async (page) => {
    let fail = true
    page.server.extra = (route, request, answer) => {
      if (route === '/wa-support-desk/leads') return answer(fail ? 500 : 201, fail ? {} : { ok: true }), true
      return false
    }
    await fill(page)
    await page.click('Withdraw from the contract here')
    await page.click('Confirm withdrawal')
    assert.ok(await page.waitText('Something went wrong'))
    assert.ok((await page.text()).includes('Confirm withdrawal'))
    fail = false
    await page.click('Confirm withdrawal')
    assert.ok(await page.waitText('received and recorded'))
  })

  scenario('in Hebrew on a phone: right to left, and nothing wider than the screen', async (page) => {
    await page.phone()
    await page.goto(`${ctx.site}/he/cancel-transaction`)
    assert.ok(await page.waitFor(`getComputedStyle(document.documentElement).direction === 'rtl'`), 'the page is not right to left')
    assert.ok(/ביטול ההתקשרות כאן/.test(await page.text()))
    assert.equal(await page.overflows(), false)
  })
})
