/**
 * Finding a payment again after the page was refreshed, discarded in the background, or left for
 * another app (the bank's) and came back. Only the payment's own id is kept: where it stands is
 * always asked from the server, never taken from the browser, and no card-script session is stored.
 */

/** `renewsAfter`: for a renewal, the end of the period that was running; success needs a later one (the period bought). */
export type OpenPayment = {
  transactionId: string
  packageId: string
  upgrading: boolean
  maxCameras: number | null
  renewsAfter?: string
}
/** `EXPIRED`: the payment's window closed with no answer (nothing is said about a charge); `NOT_PAID`: a verified refusal or failure. */
export type PaymentState = 'PAID' | 'PENDING' | 'NOT_PAID' | 'EXPIRED'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const KEY = 'sentra_open_payment'

export const rememberOpenPayment = (store: Store, payment: OpenPayment) =>
  store.setItem(
    KEY,
    JSON.stringify({
      transactionId: payment.transactionId,
      packageId: payment.packageId,
      upgrading: payment.upgrading,
      maxCameras: payment.maxCameras,
      renewsAfter: payment.renewsAfter,
    }),
  )

export const forgetOpenPayment = (store: Store) => store.removeItem(KEY)

export const readOpenPayment = (store: Store): OpenPayment | null => {
  try {
    const value = JSON.parse(store.getItem(KEY) ?? 'null')
    return typeof value?.transactionId === 'string' && value.transactionId && typeof value.packageId === 'string'
      ? {
          transactionId: value.transactionId,
          packageId: value.packageId,
          upgrading: value.upgrading === true,
          maxCameras: typeof value.maxCameras === 'number' ? value.maxCameras : null,
          renewsAfter: typeof value.renewsAfter === 'string' ? value.renewsAfter : undefined,
        }
      : null
  } catch {
    return null
  }
}

export type Recovery =
  | { kind: 'none' }
  | { kind: 'paid'; payment: OpenPayment }
  | { kind: 'notPaid'; payment: OpenPayment; verified: boolean }
  /** `pageOpenUntil`: nothing is known to be paid, only the open payment page still blocks. */
  | { kind: 'review'; payment: OpenPayment; pageOpenUntil?: string }

/**
 * What to show for the payment this browser remembers. Only the server's answer ends it: while it
 * is pending, or cannot be read, the payment stays open ("review") and nothing new may be paid.
 * `isGone` tells that the server does not know the payment at all (another account, removed).
 */
export async function recoverOpenPayment(
  store: Store,
  ask: (transactionId: string) => Promise<{ status: PaymentState; pageOpenUntil?: string }>,
  isGone: (cause: unknown) => boolean,
): Promise<Recovery> {
  const payment = readOpenPayment(store)
  if (!payment) return { kind: 'none' }
  try {
    const { status, pageOpenUntil } = await ask(payment.transactionId)
    if (status === 'PENDING') return { kind: 'review', payment, ...(pageOpenUntil ? { pageOpenUntil } : {}) }
    // A paid payment is kept until the purchase is seen applied (the caller forgets it then): a paid payment the account
    // does not hold yet must still be found again after a refresh.
    if (status === 'PAID') return { kind: 'paid', payment }
    forgetOpenPayment(store)
    return { kind: 'notPaid', payment, verified: status === 'NOT_PAID' }
  } catch (cause) {
    if (!isGone(cause)) return { kind: 'review', payment }
    forgetOpenPayment(store)
    return { kind: 'none' }
  }
}

type Listening = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

/**
 * Calls `run` whenever the page comes back: the tab becomes visible again, or the browser restores
 * the page from its cache. It never ends or restarts anything; `run` only asks the server.
 * Returns the function that stops listening.
 */
export function onPageReturn(
  win: Listening,
  doc: Listening & { visibilityState: string },
  run: () => void,
): () => void {
  const visible = () => doc.visibilityState === 'visible' && run()
  doc.addEventListener('visibilitychange', visible)
  win.addEventListener('pageshow', run)
  return () => {
    doc.removeEventListener('visibilitychange', visible)
    win.removeEventListener('pageshow', run)
  }
}
