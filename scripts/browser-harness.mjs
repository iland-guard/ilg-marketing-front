// Real Chrome against the local dev server, with every backend answer and the card script mocked.
// Shared by the browser tests (npm run test:browser): needs Chrome or Edge; set CHROME_PATH if it is somewhere else.
// No new package: Node's test runner, Node's WebSocket and the Chrome DevTools protocol.
// Nothing leaves the machine: anything that is not localhost, the backend or the card script is blocked.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, before, it } from 'node:test'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BACKEND = 'https://backend.x-sentral.com'
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]

export const pkg = { id: 'pkg-1', name: 'Cameras 4', maxCameras: 4, priceCents: 3200, currency: 'EUR', billingCycle: 'MONTHLY' }
export const checkoutOf = (n) => ({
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

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const freePort = () =>
  new Promise((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })

/** The address of the dev server of this run, set before the tests start. */
export const ctx = { site: '' }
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
  ctx.site = `http://127.0.0.1:${port}`
  siteProcess = spawn(
    process.execPath,
    [path.join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
    { cwd: ROOT, stdio: 'ignore' },
  )
  for (let i = 0; i < 100; i += 1) {
    if (await fetch(ctx.site).then((r) => r.ok, () => false)) break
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
export async function open() {
  const { browserContextId } = await send('Target.createBrowserContext')
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const server = {
    status: 'PENDING',
    confirm: 'PENDING',
    statusCode: 200,
    submittedStatus: 200,
    submittedDelay: 0,
    opened: 0,
    calls: [],
    /** The answer of /billing/me and of the price list: a test changes them. */
    me: { suspendedByStaff: false, billingCountry: 'IL', needsEmail: false, current: null },
    packageList: { packages: [pkg], countryCurrencies: {}, singleMarketCurrency: 'EUR' },
    /** A test's own routes: return true when it answered (see respond). Bodies of POSTs are in `bodies`. */
    extra: null,
    bodies: [],
  }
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
      if (request.postData) server.bodies.push({ route, body: JSON.parse(request.postData) })
      if (server.extra?.(route, request, (status, body) => respond(requestId, status, body))) return
      if (route === '/billing/me') return void respond(requestId, 200, server.me)
      if (route === '/billing/me/packages' || route === '/billing/public/packages') {
        return void respond(requestId, 200, server.packageList)
      }
      if (route === '/billing/me/billing-details') return void respond(requestId, 200, { firstName: 'Test', lastName: 'User', country: 'IL' })
      // The server decides where the card is entered: these tests use the card form in this page.
      if (route === '/billing/me/checkout') {
        server.opened += 1
        return void respond(requestId, 200, { mode: 'IN_PAGE', ...checkoutOf(server.opened) })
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
    /** A phone-sized window (touch, narrow) for the mobile checks. */
    phone: () =>
      to('Emulation.setDeviceMetricsOverride', { width: 375, height: 740, deviceScaleFactor: 2, mobile: true }),
    /** Whether the page is wider than the window (a sideways scroll on a phone). */
    overflows: () => run('document.documentElement.scrollWidth > window.innerWidth + 1'),
    clickLink: (label) =>
      run(`(() => { const a = [...document.querySelectorAll('a')].find((x) => x.innerText.includes(${JSON.stringify(label)})); return a ? a.getAttribute('href') : null })()`),
    /** Types into the field with this placeholder or aria-label, the way a person would (React sees it). */
    type: (field, value) =>
      run(`(() => {
        const el = [...document.querySelectorAll('input,textarea')].find((x) => x.placeholder === ${JSON.stringify(field)} || x.getAttribute('aria-label') === ${JSON.stringify(field)})
        if (!el) return false
        const setter = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set
        setter.call(el, ${JSON.stringify(value)})
        el.dispatchEvent(new Event('input', { bubbles: true }))
        return true
      })()`),
    checkbox: () => run(`document.querySelector('input[type=checkbox]')?.checked`),
    tick: () => run(`document.querySelector('input[type=checkbox]')?.click()`),
    buttonDisabled: (label) =>
      run(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.includes(${JSON.stringify(label)})); return b ? b.disabled : null })()`),
    creates: () => run('window.__creates || 0'),
    storage: () => run('JSON.stringify(localStorage)'),
    /** The browser keeps nothing: reading localStorage / sessionStorage throws, as in a strict privacy mode. */
    blockStorage: () =>
      to('Page.addScriptToEvaluateOnNewDocument', {
        source: `for (const key of ['localStorage', 'sessionStorage']) Object.defineProperty(window, key, { configurable: true, get() { throw new DOMException('denied', 'SecurityError') } })`,
      }),
    /** The browser's time zone (the billing form and the sign-in read it for a suggestion). */
    timezone: (timezoneId) => to('Emulation.setTimezoneOverride', { timezoneId }),
    close: () => send('Target.disposeBrowserContext', { browserContextId }),
  }
  return page
}

/** Opens the packages page, goes through the billing form and starts the card payment. */
export async function startPayment(page) {
  await page.goto(`${ctx.site}/en/packages?package=pkg-1`)
  assert.ok(await page.waitText('Cameras 4'), 'the package sheet did not open')
  await sleep(500)
  await page.run(`document.querySelector('form button[type=submit]')?.click()`)
  assert.ok(await page.waitFor(`/Pay /.test(document.body.innerText)`), 'the card form did not open')
  await page.click('Pay ')
  assert.ok(await page.waitFor('window.__creates === 1'), 'the card payment did not start')
}

/** Runs one scenario in its own window and always closes it. */
export const scenario = (name, body) =>
  it(name, async () => {
    const page = await open()
    try {
      await body(page)
    } finally {
      await page.close()
    }
  })

