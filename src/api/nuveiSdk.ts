const SDK_URL =
  'https://cdn.safecharge.com/safecharge_resources/v1/websdk/safecharge.js'

export type CardField = {
  attach: (element: HTMLElement) => void
  destroy?: () => void
}

/** What the card script answers when a payment ends. Never holds card data. */
export type PaymentResult = {
  result?: string
  errCode?: string | number
  errorDescription?: string
  cancelled?: boolean
}

export type NuveiClient = {
  fields: (options: Record<string, unknown>) => {
    create: (type: string, options: Record<string, unknown>) => CardField
  }
  createPayment: (
    params: Record<string, unknown>,
    callback: (result: PaymentResult) => void,
  ) => void
}

declare global {
  interface Window {
    SafeCharge?: (options: Record<string, unknown>) => NuveiClient
  }
}

let loading: Promise<void> | null = null

/**
 * The card script comes from Nuvei, so card numbers never reach us. It is added to
 * the page once, however many times the card form mounts: React runs effects twice
 * in development, and a second copy would be a second payment engine on the page.
 */
export function loadNuveiSdk(): Promise<void> {
  if (window.SafeCharge) return Promise.resolve()
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SDK_URL
    script.onload = () => resolve()
    script.onerror = () => {
      script.remove()
      loading = null
      reject(new Error('Payment script failed to load'))
    }
    document.head.appendChild(script)
  })
  return loading
}
