// Run with: node --test src/utils/paymentRecovery.test.ts (no extra package: Node runs TypeScript itself).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  forgetOpenPayment,
  onPageReturn,
  readOpenPayment,
  recoverOpenPayment,
  rememberOpenPayment,
  type PaymentState,
} from './paymentRecovery.ts'

const memoryStore = () => {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    data,
  }
}
const gone = (cause: unknown) => (cause as { status?: number })?.status === 404
const answer = (state: PaymentState) => async () => ({ status: state })

describe('what the browser remembers of an open payment', () => {
  it('keeps only the payment id, the package and whether it is an upgrade, never a card-script session', () => {
    const store = memoryStore()
    rememberOpenPayment(store, { transactionId: 'txn-1', packageId: 'pkg-1', upgrading: true, sessionToken: 'secret' } as any)

    assert.deepEqual(readOpenPayment(store), { transactionId: 'txn-1', packageId: 'pkg-1', upgrading: true })
    assert.ok(![...store.data.values()].some((value) => value.includes('secret')))
  })

  it('ignores unreadable or incomplete data', () => {
    const store = memoryStore()
    store.setItem('sentra_open_payment', '{broken')
    assert.equal(readOpenPayment(store), null)
    store.setItem('sentra_open_payment', JSON.stringify({ packageId: 'pkg-1', upgrading: true }))
    assert.equal(readOpenPayment(store), null)
  })

  it('is forgotten on request', () => {
    const store = memoryStore()
    rememberOpenPayment(store, { transactionId: 'txn-1', packageId: 'pkg-1', upgrading: false })
    forgetOpenPayment(store)
    assert.equal(readOpenPayment(store), null)
  })
})

describe('finding the payment again after a refresh', () => {
  const remembered = () => {
    const store = memoryStore()
    rememberOpenPayment(store, { transactionId: 'txn-1', packageId: 'pkg-1', upgrading: false })
    return store
  }

  it('does nothing when no payment is remembered', async () => {
    const asked: string[] = []
    const result = await recoverOpenPayment(memoryStore(), async (id) => (asked.push(id), 'PAID'), gone)

    assert.deepEqual(result, { kind: 'none' })
    assert.deepEqual(asked, [])
  })

  it('asks the server by the payment id', async () => {
    const asked: string[] = []
    await recoverOpenPayment(remembered(), async (id) => (asked.push(id), 'PENDING'), gone)

    assert.deepEqual(asked, ['txn-1'])
  })

  it('a payment that finished while the page was away is paid, and forgotten', async () => {
    const store = remembered()

    assert.deepEqual(await recoverOpenPayment(store, answer('PAID'), gone), { kind: 'paid', payment: { transactionId: 'txn-1', packageId: 'pkg-1', upgrading: false } })
    assert.equal(readOpenPayment(store), null)
  })

  it('a payment the server says was not made is shown as such, and forgotten', async () => {
    const store = remembered()

    assert.deepEqual(await recoverOpenPayment(store, answer('NOT_PAID'), gone), { kind: 'notPaid', payment: { transactionId: 'txn-1', packageId: 'pkg-1', upgrading: false } })
    assert.equal(readOpenPayment(store), null)
  })

  it('a pending payment stays open and remembered, so nothing new is paid meanwhile', async () => {
    const store = remembered()

    assert.deepEqual(await recoverOpenPayment(store, answer('PENDING'), gone), {
      kind: 'review',
      payment: { transactionId: 'txn-1', packageId: 'pkg-1', upgrading: false },
    })
    assert.deepEqual(readOpenPayment(store), { transactionId: 'txn-1', packageId: 'pkg-1', upgrading: false })
  })

  it('an unreadable answer is not a result: the payment stays open', async () => {
    const store = remembered()
    const result = await recoverOpenPayment(
      store,
      async () => {
        throw new Error('network')
      },
      gone,
    )

    assert.equal(result.kind, 'review')
    assert.notEqual(readOpenPayment(store), null)
  })

  it('a payment the server does not know is forgotten', async () => {
    const store = remembered()
    const result = await recoverOpenPayment(
      store,
      async () => {
        throw { status: 404 }
      },
      gone,
    )

    assert.deepEqual(result, { kind: 'none' })
    assert.equal(readOpenPayment(store), null)
  })

  it('a late answer: pending now, paid on the next ask', async () => {
    const store = remembered()
    const states: PaymentState[] = ['PENDING', 'PAID']
    const ask = async () => ({ status: states.shift() as PaymentState })

    assert.equal((await recoverOpenPayment(store, ask, gone)).kind, 'review')
    assert.equal((await recoverOpenPayment(store, ask, gone)).kind, 'paid')
  })
})

describe('coming back to the page (background and back, bank app and back, restored page)', () => {
  const setup = () => {
    const win = new EventTarget()
    const doc = Object.assign(new EventTarget(), { visibilityState: 'hidden' })
    let runs = 0
    const stop = onPageReturn(win, doc, () => (runs += 1))
    return { win, doc, stop, runs: () => runs }
  }

  it('asks nothing while the page goes to the background', () => {
    const { doc, runs } = setup()
    doc.visibilityState = 'hidden'
    doc.dispatchEvent(new Event('visibilitychange'))

    assert.equal(runs(), 0)
  })

  it('asks once when the tab is visible again', () => {
    const { doc, runs } = setup()
    doc.visibilityState = 'visible'
    doc.dispatchEvent(new Event('visibilitychange'))

    assert.equal(runs(), 1)
  })

  it('asks when the browser restores the page', () => {
    const { win, runs } = setup()
    win.dispatchEvent(new Event('pageshow'))

    assert.equal(runs(), 1)
  })

  it('stops asking once stopped', () => {
    const { win, doc, stop, runs } = setup()
    stop()
    doc.visibilityState = 'visible'
    doc.dispatchEvent(new Event('visibilitychange'))
    win.dispatchEvent(new Event('pageshow'))

    assert.equal(runs(), 0)
  })
})
