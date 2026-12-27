// Real Chrome against the local dev server, with every backend answer and the card script mocked (see browser-harness.mjs).
import assert from 'node:assert/strict'
import { describe } from 'node:test'
import { ctx, pkg, scenario, sleep, startPayment } from './browser-harness.mjs'

/** The account as the server holds it once the purchase was applied. */
const applied = (page) => {
  page.server.me = {
    ...page.server.me,
    current: { status: 'ACTIVE', canRenew: false, maxCameras: pkg.maxCameras, package: pkg, startedAt: '2026-12-01T00:00:00Z', currentPeriodEnd: '2027-01-01T00:00:00Z' },
  }
}

describe('a payment is found again after a refresh or a visit to the bank app (real Chrome, mocked backend)', () => {
  scenario('approved payment: the start is reported, the bank-app text shows, success ends it', async (page) => {
    await startPayment(page)
    assert.ok(page.server.calls.some((call) => call.endsWith('/txn-1/submitted')))
    assert.ok(await page.waitText('approve the payment in its app'))
    page.server.confirm = 'PAID'
    applied(page)
    await page.run(`window.__cb({ result: 'APPROVED' })`)
    assert.ok(await page.waitText('Your subscription is active'))
    assert.ok(!(await page.storage()).includes('sentra_open_payment'))
  })

  scenario('background and back while the approval is pending, then paid while away', async (page) => {
    await startPayment(page)
    await page.visibility('hidden')
    await page.visibility('visible')
    await sleep(600)
    assert.equal(await page.creates(), 1)
    assert.equal(page.server.opened, 1)
    assert.ok((await page.text()).includes('approve the payment in its app'), 'the card form was reset')
    assert.ok(page.server.calls.includes('GET /billing/me/checkout/txn-1/status'))
    page.server.status = 'PAID'
    applied(page)
    await page.visibility('hidden')
    await page.visibility('visible')
    assert.ok(await page.waitText('Your subscription is active'))
    await page.run(`window.__cb({ result: 'APPROVED' })`)
    await sleep(500)
    assert.ok((await page.text()).includes('Your subscription is active'), 'a late answer changed the result')
  })

  scenario('refresh while the payment is open: undecided, nothing new is opened or paid', async (page) => {
    await startPayment(page)
    await page.reload()
    assert.ok(await page.waitText('Payment under review'))
    assert.equal(page.server.opened, 1)
    assert.equal(await page.creates(), 0)
    assert.ok(!/Pay €|Pay \d/.test(await page.text()), 'a pay button is offered')
    assert.ok(!(await page.storage()).includes('sess-secret'), 'the card-script session was stored')
    await page.visibility('hidden')
    await page.visibility('visible')
    await sleep(500)
    assert.equal(page.server.opened, 1)
    assert.ok((await page.text()).includes('Payment under review'))
  })

  scenario('refresh, then the payment turns out paid', async (page) => {
    await startPayment(page)
    await page.reload()
    assert.ok(await page.waitText('Payment under review'))
    page.server.status = 'PAID'
    applied(page)
    await page.visibility('visible')
    assert.ok(await page.waitText('Your subscription is active'))
    assert.ok(!(await page.storage()).includes('sentra_open_payment'))
  })

  scenario('the payment is paid but the account does not hold the purchase: never "active", still being checked', async (page) => {
    await startPayment(page)
    await page.reload()
    assert.ok(await page.waitText('Payment under review'))
    page.server.status = 'PAID'
    await page.visibility('hidden')
    await page.visibility('visible')
    await sleep(1500)
    const shown = await page.text()
    assert.ok(!shown.includes('Your subscription is active'), 'success shown without the purchase being applied')
    assert.ok(shown.includes('Payment under review'))
    applied(page)
    await page.visibility('hidden')
    await page.visibility('visible')
    assert.ok(await page.waitText('Your subscription is active'))
  })

  scenario('refresh, then Nuvei refused it: not charged, and a new try is possible', async (page) => {
    await startPayment(page)
    page.server.status = 'NOT_PAID'
    await page.reload()
    assert.ok(await page.waitText('You were not charged'))
    assert.ok(!(await page.storage()).includes('sentra_open_payment'))
    await page.click('Try again')
    await sleep(800)
    const after = await page.text()
    assert.ok(!after.includes('You were not charged') && !after.includes('under review'))
    assert.ok(await page.run(`!!document.querySelector('form button[type=submit]')`), 'the billing form is not back')
  })

  scenario('the card payment is declined live', async (page) => {
    await startPayment(page)
    page.server.confirm = 'NOT_PAID'
    await page.run(`window.__cb({ result: 'DECLINED', errCode: '1', errorDescription: 'declined' })`)
    assert.ok(await page.waitText('You were not charged'))
  })

  scenario('the server does not know the remembered payment: it is forgotten', async (page) => {
    await page.run(`0`)
    await page.goto(`${ctx.site}/en/packages`)
    await page.run(`localStorage.setItem('sentra_open_payment', JSON.stringify({ transactionId: 'old', packageId: 'pkg-1', upgrading: false }))`)
    page.server.statusCode = 404
    await page.reload()
    await sleep(1500)
    assert.ok(!(await page.storage()).includes('"old"'))
    assert.ok(!(await page.text()).includes('Payment under review'))
  })

  scenario('the card starts only after the server confirmed the start, and not at all when it cannot', async (page) => {
    page.server.submittedDelay = 1500
    await page.goto(`${ctx.site}/en/packages?package=pkg-1`)
    assert.ok(await page.waitText('Cameras 4'))
    await sleep(500)
    await page.run(`document.querySelector('form button[type=submit]')?.click()`)
    assert.ok(await page.waitFor(`/Pay /.test(document.body.innerText)`))
    await page.click('Pay ')
    await sleep(600)
    assert.equal(await page.creates(), 0, 'the card started before the server answered')
    assert.ok(await page.waitFor('window.__creates === 1'), 'the card did not start after the confirmation')
    assert.ok(page.server.calls.some((call) => call.endsWith('/txn-1/submitted')))
  })

  scenario('the start cannot be saved: nothing is started, a message shows, and a new try works', async (page) => {
    page.server.submittedStatus = 500
    await page.goto(`${ctx.site}/en/packages?package=pkg-1`)
    assert.ok(await page.waitText('Cameras 4'))
    await sleep(500)
    await page.run(`document.querySelector('form button[type=submit]')?.click()`)
    assert.ok(await page.waitFor(`/Pay /.test(document.body.innerText)`))
    await page.click('Pay ')
    assert.ok(await page.waitText('We could not start the payment, and you were not charged'))
    await sleep(500)
    assert.equal(await page.creates(), 0, 'the card started although the start was not saved')
    page.server.submittedStatus = 200
    await page.click('Pay ')
    assert.ok(await page.waitFor('window.__creates === 1'), 'a new try did not start the card')
    assert.equal(page.server.opened, 1, 'a new order was opened')
  })
})
