// Real Chrome against the local dev server, with every backend answer mocked: the page keeps working when the browser
// keeps nothing, a payment is not lost with the sign-in, success needs the purchase to be applied (also a renewal of the
// same package), a closed window is never "not charged", and a phone number is never guessed.
// Only mocks: nothing is charged and nothing leaves the machine.
import assert from 'node:assert/strict'
import { describe } from 'node:test'
import { ctx, pkg, scenario, sleep, startPayment } from './browser-harness.mjs'

const lapsed = (over = {}) => ({
  package: pkg,
  status: 'PAST_DUE',
  currentPeriodEnd: '2026-12-01T00:00:00.000Z',
  canRenew: true,
  maxCameras: pkg.maxCameras,
  scheduledPackage: null,
  ...over,
})
const remember = (page, over = {}) =>
  page.run(
    `localStorage.setItem('sentra_open_payment', JSON.stringify(${JSON.stringify({ transactionId: 'txn-9', packageId: 'pkg-1', upgrading: false, maxCameras: null, ...over })}))`,
  )

describe('the packages page when things go wrong (real Chrome, mocked backend)', () => {
  scenario('the browser keeps nothing: the whole site, the terms and the packages still open', async (page) => {
    await page.blockStorage()
    for (const route of ['/en', '/en/terms', '/en/packages?package=pkg-1']) {
      await page.goto(`${ctx.site}${route}`)
      assert.ok(
        await page.waitFor(`(document.getElementById('root')?.innerText.length ?? 0) > 100`),
        `${route} did not render (the page crashed)`,
      )
    }
  })

  scenario('a payment id survives the sign-in running out: it is asked about again after signing in', async (page) => {
    await startPayment(page)
    assert.ok((await page.storage()).includes('sentra_open_payment'))
    await page.run(`localStorage.removeItem('sentra_billing_auth'); window.dispatchEvent(new Event('sentra-billing-auth'))`)
    await sleep(600)
    assert.ok((await page.storage()).includes('sentra_open_payment'), 'the payment id was wiped with the sign-in')
  })

  scenario('a renewal of the same package is not "active" until the subscription is renewed', async (page) => {
    page.server.me = { suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: lapsed() }
    await page.goto(`${ctx.site}/en/packages`)
    assert.ok(await page.waitText('Cameras 4'))
    await remember(page)
    page.server.status = 'PAID'
    await page.reload()
    await sleep(1500)
    const shown = await page.text()
    assert.ok(!shown.includes('Your subscription is active'), 'success shown while the subscription still needs its renewal')
    page.server.me = { ...page.server.me, current: lapsed({ status: 'ACTIVE', canRenew: false, currentPeriodEnd: '2027-01-01T00:00:00.000Z' }) }
    await page.visibility('hidden')
    await page.visibility('visible')
    assert.ok(await page.waitText('Your subscription is active'))
  })

  scenario('a renewal is "active" only when the period moved on: a renewed-looking account with the same period end is not enough', async (page) => {
    page.server.me = { suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: lapsed() }
    await page.goto(`${ctx.site}/en/packages`)
    assert.ok(await page.waitText('Cameras 4'))
    await remember(page, { renewsAfter: '2026-12-01T00:00:00.000Z' })
    page.server.status = 'PAID'
    // The subscription looks in force, but its period is still the old one: the paid period is not applied.
    page.server.me = { ...page.server.me, current: lapsed({ status: 'ACTIVE', canRenew: false, currentPeriodEnd: '2026-12-01T00:00:00.000Z' }) }
    await page.reload()
    await sleep(1500)
    assert.ok(!(await page.text()).includes('Your subscription is active'), 'success shown without the paid period')
    page.server.me = { ...page.server.me, current: lapsed({ status: 'ACTIVE', canRenew: false, currentPeriodEnd: '2027-01-01T00:00:00.000Z' }) }
    await page.visibility('hidden')
    await page.visibility('visible')
    assert.ok(await page.waitText('Your subscription is active'))
  })

  scenario('more cameras paid for on the same package: success only with the new quota', async (page) => {
    page.server.me = {
      suspendedByStaff: false,
      billingCountry: 'IL',
      needsEmail: false,
      current: lapsed({ status: 'ACTIVE', canRenew: false, currentPeriodEnd: '2027-01-01T00:00:00.000Z' }),
    }
    await page.goto(`${ctx.site}/en/packages`)
    assert.ok(await page.waitText('Cameras 4'))
    await remember(page, { upgrading: true, maxCameras: 6 })
    page.server.status = 'PAID'
    await page.reload()
    await sleep(1500)
    assert.ok(!(await page.text()).includes('Your subscription is active'), 'success shown with the old quota')
    page.server.me = {
      ...page.server.me,
      current: lapsed({ status: 'ACTIVE', canRenew: false, maxCameras: 6, currentPeriodEnd: '2027-01-01T00:00:00.000Z' }),
    }
    await page.visibility('hidden')
    await page.visibility('visible')
    assert.ok(await page.waitText('Your subscription is active'))
  })

  scenario('an upgrade paid and not applied is never success, even with the right package', async (page) => {
    page.server.me = {
      suspendedByStaff: false,
      billingCountry: 'IL',
      needsEmail: false,
      current: lapsed({ status: 'ACTIVE', canRenew: false, upgradePayment: 'NOT_APPLIED', currentPeriodEnd: '2027-01-01T00:00:00.000Z' }),
    }
    await page.goto(`${ctx.site}/en/packages`)
    assert.ok(await page.waitText('Cameras 4'))
    await remember(page, { upgrading: true, maxCameras: pkg.maxCameras })
    page.server.status = 'PAID'
    await page.reload()
    await sleep(1500)
    assert.ok(!(await page.text()).includes('Your subscription is active'))
  })

  scenario('a window that closed with no answer is never shown as "not charged", and a new try is offered', async (page) => {
    await startPayment(page)
    page.server.status = 'EXPIRED'
    await page.reload()
    assert.ok(await page.waitFor(`/Try again/.test(document.body.innerText)`))
    assert.ok(!(await page.text()).includes('You were not charged'), 'said "not charged" on time alone')
    assert.ok(!(await page.storage()).includes('sentra_open_payment'))
  })

  scenario('a phone number is read by the international rules: never guessed as Israeli, and nothing is sent when unreadable', async (page) => {
    await page.timezone('Europe/Berlin')
    const sent = []
    page.server.extra = (route, request, answer) => {
      if (route !== '/mobile-auth/register') return false
      sent.push(JSON.parse(request.postData).phone)
      answer(200, { session: 's' })
      return true
    }
    await page.goto(`${ctx.site}/en/packages?package=pkg-1`)
    await page.run(`localStorage.removeItem('sentra_billing_auth'); window.dispatchEvent(new Event('sentra-billing-auth'))`)
    assert.ok(await page.waitFor(`!!document.querySelector('input[type=tel]')`))
    const submit = () => page.run(`document.querySelector('input[type=tel]').closest('form').requestSubmit()`)
    await page.type('Phone number', '0151 2345 6789')
    await submit()
    await sleep(600)
    assert.deepEqual(sent, [], 'a code was sent to a number guessed as Israeli')
    await page.type('Phone number', '+49 151 23456789')
    await submit()
    assert.ok(await page.waitFor('true'))
    await sleep(600)
    assert.deepEqual(sent, ['+4915123456789'])
  })
})
