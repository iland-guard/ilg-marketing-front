// Real Chrome against the local dev server, with every backend answer and the card script mocked.
// Run: npm run test:browser  (needs Chrome or Edge; set CHROME_PATH if it is somewhere else).
// No new package: Node's test runner, Node's WebSocket and the Chrome DevTools protocol.
// Nothing leaves the machine: anything that is not localhost, the backend or the card script is blocked.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BACKEND = 'https://backend.x-sentral.com'
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]

const pkg = { id: 'pkg-1', name: 'Cameras 4', maxCameras: 4, priceCents: 3200, currency: 'EUR', billingCycle: 'MONTHLY' }
const checkoutOf = (n) => ({
  transactionId: `txn-${n}`,
  sessionToken: `sess-secret-${n}`,
  merchantId: 'm',
  merchantSiteId: 's',
  env: 'int',
  amountCents: 3200,
  currency: 'EUR',
  cardHolderName: 'Test User',
  email: 'test@example.com',
  country: 'IL',
  billing: { firstName: 'Test', lastName: 'User' },
})
const FAKE_SDK = `
window.SafeCharge = function () {
  return {
    fields: function () { return { create: function () { return { attach: function () {}, destroy: function () {} } } } },
    createPayment: function (params, cb) { window.__creates = (window.__creates || 0) + 1; window.__cb = cb },
  }
}`

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const freePort = () =>
  new Promise((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })

let site
let siteProcess
let chrome
let profile
let socket
let nextId = 0
const waiting = new Map()
const listeners = []

/** One DevTools command, to the browser or (with a sessionId) to one page. */
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = (nextId += 1)
    waiting.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }))
  })

before(async () => {
  const exe = CHROME_CANDIDATES.find((candidate) => candidate && existsSync(candidate))
  assert.ok(exe, 'No Chrome or Edge found: set CHROME_PATH')
  const port = await freePort()
  site = `http://127.0.0.1:${port}`
  siteProcess = spawn(
    process.execPath,
    [path.join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
    { cwd: ROOT, stdio: 'ignore' },
  )
  for (let i = 0; i < 100; i += 1) {
    if (await fetch(site).then((r) => r.ok, () => false)) break
    await sleep(300)
  }
  profile = mkdtempSync(path.join(os.tmpdir(), 'sentra-browser-test-'))
  chrome = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], {
    stdio: 'ignore',
  })
  const portFile = path.join(profile, 'DevToolsActivePort')
  for (let i = 0; i < 100 && !existsSync(portFile); i += 1) await sleep(200)
  const [debugPort, socketPath] = readFileSync(portFile, 'utf8').trim().split('\n')
  socket = new WebSocket(`ws://127.0.0.1:${debugPort}${socketPath}`)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = reject
  })
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.id && waiting.has(message.id)) {
      const { resolve, reject } = waiting.get(message.id)
      waiting.delete(message.id)
      return message.error ? reject(new Error(message.error.message)) : resolve(message.result)
    }
    for (const listener of listeners) listener(message)
  }
})

after(async () => {
  try {
    await send('Browser.close')
  } catch {
    // Closed already.
  }
  chrome?.kill()
  siteProcess?.kill()
  await sleep(500)
  try {
    rmSync(profile, { recursive: true, force: true })
  } catch {
    // The browser may still hold a file; the folder is in the system's temp folder.
  }
})

/** A fresh browser window with a scripted backend; `server` can be changed during a test. */
async function open() {
  const { browserContextId } = await send('Target.createBrowserContext')
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const server = { status: 'PENDING', confirm: 'PENDING', statusCode: 200, submittedStatus: 200, submittedDelay: 0, opened: 0, calls: [] }
  const to = (method, params) => send(method, params, sessionId)
  const respond = (requestId, status, body, contentType = 'application/json') =>
    to('Fetch.fulfillRequest', {
      requestId,
      responseCode: status,
      responseHeaders: [
        { name: 'Content-Type', value: contentType },
        { name: 'Access-Control-Allow-Origin', value: '*' },
        { name: 'Access-Control-Allow-Headers', value: '*' },
        { name: 'Access-Control-Allow-Methods', value: '*' },
      ],
      body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)).toString('base64'),
    })
  listeners.push((message) => {
    if (message.sessionId !== sessionId || message.method !== 'Fetch.requestPaused') return
    const { requestId, request } = message.params
    const url = new URL(request.url)
    if (url.hostname === '127.0.0.1') return void to('Fetch.continueRequest', { requestId })
    if (url.hostname === 'cdn.safecharge.com') return void respond(requestId, 200, FAKE_SDK, 'application/javascript')
    if (request.url.startsWith(BACKEND)) {
      if (request.method === 'OPTIONS') return void respond(requestId, 204, '')
      const route = url.pathname
      server.calls.push(`${request.method} ${route}`)
      if (route === '/billing/me') return void respond(requestId, 200, { suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: null })
      if (route === '/billing/me/packages' || route === '/billing/public/packages') {
        return void respond(requestId, 200, { packages: [pkg], countryCurrencies: {}, singleMarketCurrency: 'EUR' })
      }
      if (route === '/billing/me/billing-details') return void respond(requestId, 200, { firstName: 'Test', lastName: 'User', country: 'IL' })
      if (route === '/billing/me/checkout/in-page') {
        server.opened += 1
        return void respond(requestId, 200, checkoutOf(server.opened))
      }
      if (route.endsWith('/status')) return void respond(requestId, server.statusCode, { status: server.status })
      if (route.endsWith('/submitted')) {
        return void setTimeout(() => respond(requestId, server.submittedStatus, { success: server.submittedStatus === 200 }), server.submittedDelay)
      }
      if (route.endsWith('/confirm')) return void respond(requestId, 200, { status: server.confirm })
      return void respond(requestId, 404, {})
    }
    return void to('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
  })
  await to('Page.enable')
  await to('Runtime.enable')
  await to('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
  await to('Page.addScriptToEvaluateOnNewDocument', {
    source: `localStorage.getItem('sentra_billing_auth') || localStorage.setItem('sentra_billing_auth', 'Bearer test-token')`,
  })
  const run = async (expression) => {
    const result = await to('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text)
    return result.result.value
  }
  const page = {
    server,
    run,
    text: () => run('document.body.innerText'),
    goto: async (url) => {
      await to('Page.navigate', { url })
      await sleep(700)
    },
    reload: async () => {
      await to('Page.reload')
      await sleep(700)
    },
    waitText: async (needle, ms = 12000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
        if ((await page.text()).includes(needle)) return true
      }
      return false
    },
    waitFor: async (expression, ms = 12000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
        if (await run(expression)) return true
      }
      return false
    },
    click: (label) =>
      run(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.includes(${JSON.stringify(label)})); b?.click(); return !!b })()`),
    visibility: (state) =>
      run(`Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => '${state}' }); document.dispatchEvent(new Event('visibilitychange'))`),
    creates: () => run('window.__creates || 0'),
    storage: () => run('JSON.stringify(localStorage)'),
    close: () => send('Target.disposeBrowserContext', { browserContextId }),
  }
  return page
}

/** Opens the packages page, goes through the billing form and starts the card payment. */
async function startPayment(page) {
  await page.goto(`${site}/en/packages?package=pkg-1`)
  assert.ok(await page.waitText('Cameras 4'), 'the package sheet did not open')
  await sleep(500)
  await page.run(`document.querySelector('form button[type=submit]')?.click()`)
  assert.ok(await page.waitFor(`/Pay /.test(document.body.innerText)`), 'the card form did not open')
  await page.click('Pay ')
  assert.ok(await page.waitFor('window.__creates === 1'), 'the card payment did not start')
}

/** Runs one scenario in its own window and always closes it. */
const scenario = (name, body) =>
  it(name, async () => {
    const page = await open()
    try {
      await body(page)
    } finally {
      await page.close()
    }
  })

describe('a payment is found again after a refresh or a visit to the bank app (real Chrome, mocked backend)', () => {
  scenario('approved payment: the start is reported, the bank-app text shows, success ends it', async (page) => {
    await startPayment(page)
    assert.ok(page.server.calls.some((call) => call.endsWith('/txn-1/submitted')))
    assert.ok(await page.waitText('approve the payment in its app'))
    page.server.confirm = 'PAID'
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
    await page.visibility('visible')
    assert.ok(await page.waitText('Your subscription is active'))
    assert.ok(!(await page.storage()).includes('sentra_open_payment'))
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
    await page.goto(`${site}/en/packages`)
    await page.run(`localStorage.setItem('sentra_open_payment', JSON.stringify({ transactionId: 'old', packageId: 'pkg-1', upgrading: false }))`)
    page.server.statusCode = 404
    await page.reload()
    await sleep(1500)
    assert.ok(!(await page.storage()).includes('"old"'))
    assert.ok(!(await page.text()).includes('Payment under review'))
  })

  scenario('the card starts only after the server confirmed the start, and not at all when it cannot', async (page) => {
    page.server.submittedDelay = 1500
    await page.goto(`${site}/en/packages?package=pkg-1`)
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
    await page.goto(`${site}/en/packages?package=pkg-1`)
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
