import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Lock } from 'lucide-react'
import type { InPageCheckout } from '../api/billing'
import {
  loadNuveiSdk,
  type CardField,
  type NuveiClient,
  type PaymentResult,
} from '../api/nuveiSdk'

/** How a payment attempt ended, as far as the card script can tell. */
export type PaymentEnd =
  | { kind: 'approved' }
  | { kind: 'failed'; result: string; code: string; reason: string; cancelled: boolean }

const FIELD_STYLE = {
  base: { color: '#ffffff', fontSize: '16px', '::placeholder': { color: '#6b7a90' } },
  invalid: { color: '#ff8a8a' },
}

/** An account opened by SMS is named after its phone: that is not a card holder. */
const holderName = (name: string) => (/^[+\d\s-]*$|^sms-/.test(name) ? '' : name)

const endOf = (result: PaymentResult): PaymentEnd =>
  result.result === 'APPROVED' || result.result === 'PENDING'
    ? { kind: 'approved' }
    : {
        kind: 'failed',
        result: String(result.result ?? ''),
        code: String(result.errCode ?? ''),
        reason: String(result.errorDescription ?? ''),
        cancelled: result.cancelled === true,
      }

export function CardPayment({
  checkout,
  price,
  onStart,
  onEnded,
}: {
  checkout: InPageCheckout
  price: string
  /** Called once per payment attempt before the card script is started; the card starts only when it resolves. */
  onStart: () => Promise<unknown>
  /** Called once per payment attempt, when the card script has its answer. */
  onEnded: (end: PaymentEnd) => void
}) {
  const { t, i18n } = useTranslation()
  const numberRef = useRef<HTMLDivElement>(null)
  const expiryRef = useRef<HTMLDivElement>(null)
  const cvcRef = useRef<HTMLDivElement>(null)
  const client = useRef<NuveiClient | null>(null)
  const card = useRef<CardField | null>(null)
  // A second tap, or a second answer of the script, must never start or end a payment twice.
  const submitted = useRef(false)
  const [ready, setReady] = useState(false)
  const [paying, setPaying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState(() => holderName(checkout.cardHolderName))

  useEffect(() => {
    let cancelled = false
    const mounted: CardField[] = []
    loadNuveiSdk().then(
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
      client.current = null
      card.current = null
      setReady(false)
      for (const field of mounted) field.destroy?.()
    }
  }, [checkout, i18n.language, t])

  /** Starts the card script. Only after the server confirmed that the payment is starting. */
  const begin = () => {
    if (!client.current || !card.current) return
    const [firstName, ...rest] = name.trim().split(/\s+/)
    let answered = false
    client.current.createPayment(
      {
        sessionToken: checkout.sessionToken,
        cardHolderName: name.trim(),
        paymentOption: card.current,
        // The same billing details the order was opened with: what this call sends replaces
        // what the order held, so none may be left out. The card's name is a separate field.
        billingAddress: {
          email: checkout.email,
          country: checkout.country,
          firstName: checkout.billing?.firstName ?? firstName,
          lastName: checkout.billing?.lastName ?? (rest.join(' ') || firstName),
          ...(checkout.billing?.phone && { phone: checkout.billing.phone }),
          ...(checkout.billing?.address && { address: checkout.billing.address }),
          ...(checkout.billing?.city && { city: checkout.billing.city }),
          ...(checkout.billing?.zip && { zip: checkout.billing.zip }),
        },
      },
      (result) => {
        if (answered) return
        answered = true
        onEnded(endOf(result))
      },
    )
  }

  const pay = () => {
    if (submitted.current || !client.current || !card.current || !name.trim()) return
    submitted.current = true
    setPaying(true)
    setError(null)
    // The server must hold "this payment started" before the card is charged: if that cannot be
    // saved, the payment does not start (and a new try is possible).
    onStart().then(begin, () => {
      submitted.current = false
      setPaying(false)
      setError(t('pay.notStarted'))
    })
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
      {error && <p className="text-sm text-amber-300">{error}</p>}
      {paying && (
        <p role="status" className="text-center text-sm leading-relaxed text-sentra-muted">
          {t('pay.bankWaiting')}
        </p>
      )}
      <button
        type="submit"
        disabled={!ready || paying || !name.trim()}
        className="sentra-btn-primary h-12 w-full disabled:opacity-50"
      >
        <Lock className="size-4" />
        {paying ? t('pay.paying') : t('pay.pay', { price })}
      </button>
      <p className="text-center text-xs text-sentra-muted">{t('pay.secure')}</p>
    </form>
  )
}
