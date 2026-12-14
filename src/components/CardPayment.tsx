import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Lock } from 'lucide-react'
import type { InPageCheckout } from '../api/billing'

const SDK_URL =
  'https://cdn.safecharge.com/safecharge_resources/v1/websdk/safecharge.js'

type CardField = {
  attach: (element: HTMLElement) => void
  destroy?: () => void
}

type PaymentResult = { result?: string; errorDescription?: string }

type NuveiClient = {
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

/** The card fields come from Nuvei's own script, so card numbers never reach us. */
function loadSdk(): Promise<void> {
  if (window.SafeCharge) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SDK_URL
    script.onload = () => resolve()
    script.onerror = () => {
      script.remove()
      reject(new Error('Payment script failed to load'))
    }
    document.head.appendChild(script)
  })
}

const FIELD_STYLE = {
  base: { color: '#ffffff', fontSize: '16px', '::placeholder': { color: '#6b7a90' } },
  invalid: { color: '#ff8a8a' },
}

/** An account opened by SMS is named after its phone: that is not a card holder. */
const holderName = (name: string) => (/^[+\d\s-]*$|^sms-/.test(name) ? '' : name)

export function CardPayment({
  checkout,
  price,
  onApproved,
  checkResult,
}: {
  checkout: InPageCheckout
  price: string
  onApproved: () => void
  /** What the server knows about this payment, when the page cannot tell. */
  checkResult: () => Promise<'paid' | 'unpaid' | 'unknown'>
}) {
  const { t, i18n } = useTranslation()
  const numberRef = useRef<HTMLDivElement>(null)
  const expiryRef = useRef<HTMLDivElement>(null)
  const cvcRef = useRef<HTMLDivElement>(null)
  const client = useRef<NuveiClient | null>(null)
  const card = useRef<CardField | null>(null)
  const [ready, setReady] = useState(false)
  const [paying, setPaying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState(() => holderName(checkout.cardHolderName))

  useEffect(() => {
    let cancelled = false
    const mounted: CardField[] = []
    loadSdk().then(
      () => {
        if (cancelled || !window.SafeCharge) return
        client.current = window.SafeCharge({
          env: checkout.env,
          merchantId: checkout.merchantId,
          merchantSiteId: checkout.merchantSiteId,
        })
        const fields = client.current.fields({
          locale: i18n.language === 'he' ? 'he' : 'en',
        })
        for (const [type, ref] of [
          ['ccNumber', numberRef],
          ['ccExpiration', expiryRef],
          ['ccCvc', cvcRef],
        ] as const) {
          if (!ref.current) continue
          const field = fields.create(type, { style: FIELD_STYLE })
          field.attach(ref.current)
          mounted.push(field)
        }
        card.current = mounted[0]
        setReady(true)
      },
      () => !cancelled && setError(t('pay.loadFailed')),
    )
    return () => {
      cancelled = true
      for (const field of mounted) field.destroy?.()
    }
  }, [checkout, i18n.language, t])

  const pay = () => {
    if (!client.current || !card.current || !name.trim()) return
    setPaying(true)
    setError(null)
    const [firstName, ...rest] = name.trim().split(/\s+/)
    client.current.createPayment(
      {
        sessionToken: checkout.sessionToken,
        cardHolderName: name.trim(),
        paymentOption: card.current,
        billingAddress: {
          email: checkout.email,
          country: checkout.country,
          firstName,
          lastName: rest.join(' ') || firstName,
        },
      },
      (result) => {
        if (result.result === 'APPROVED' || result.result === 'PENDING') {
          onApproved()
          return
        }
        const declined = [t('pay.declined'), result.errorDescription]
          .filter(Boolean)
          .join(' — ')
        const retry = () => {
          setPaying(false)
          setError(declined)
        }
        if (result.result === 'DECLINED') return retry()
        // An error says nothing about the money: another try only once it is known.
        void checkResult().then((known) => {
          if (known === 'paid') return onApproved()
          if (known === 'unpaid') return retry()
          setError(t('pay.unknown'))
        })
      },
    )
  }

  const box =
    'h-12 border border-sentra-line bg-[#0a101d] px-3.5 pt-3.5 focus-within:relative focus-within:border-sentra-blue'

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        pay()
      }}
    >
      <div>
        <span className="sentra-label">{t('pay.cardDetails')}</span>
        {/* Card numbers read left to right in every language. */}
        <div dir="ltr">
          <div
            ref={numberRef}
            aria-label={t('pay.cardNumber')}
            className={`${box} rounded-t-[10px]`}
          />
          <div className="grid grid-cols-2">
            <div
              ref={expiryRef}
              aria-label={t('pay.expiry')}
              className={`${box} -mt-px rounded-bl-[10px]`}
            />
            <div
              ref={cvcRef}
              aria-label={t('pay.cvc')}
              className={`${box} -mt-px -ml-px rounded-br-[10px]`}
            />
          </div>
        </div>
      </div>
      <label className="block">
        <span className="sentra-label">{t('pay.holder')}</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="cc-name"
          className="sentra-field"
        />
      </label>
      {error && <p className="text-sm text-red-300">{error}</p>}
      <button
        type="submit"
        disabled={!ready || paying || !name.trim()}
        className="sentra-btn-primary h-12 w-full disabled:opacity-50"
      >
        <Lock className="size-4" />
        {paying && !error ? t('pay.paying') : t('pay.pay', { price })}
      </button>
      <p className="text-center text-xs text-sentra-muted">{t('pay.secure')}</p>
    </form>
  )
}
