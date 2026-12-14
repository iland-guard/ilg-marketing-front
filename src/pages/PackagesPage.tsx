import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  BillingError,
  confirmCheckout,
  exchangeHandoff,
  fetchBillingStatus,
  fetchMyPackages,
  openCheckout,
  sendPhoneCode,
  verifyPhoneCode,
  type BillingStatus,
  type InPageCheckout,
} from '../api/billing'
import { fetchPublicPackages, type PublicPackage } from '../api/packages'
import { CardPayment } from '../components/CardPayment'
import { useScrollOnEnter } from '../hooks/useScrollOnEnter'

const AUTH_KEY = 'sentra_billing_auth'
const CODE_LENGTH = 8
const APP_LINK = 'sentraai://subscription'

/** Israel is billed in shekels, everyone else in dollars; the server decides again. */
const currencyFor = (country?: string | null, lang?: string) =>
  country ? (country === 'IL' ? 'ILS' : 'USD') : lang === 'he' ? 'ILS' : 'USD'

/** "050-123-4567" is an Israeli number; "+..." is taken as written. */
function toE164(value: string, lang?: string): string {
  const digits = value.replace(/\D/g, '')
  if (value.trim().startsWith('+')) return `+${digits}`
  if (digits.startsWith('0')) return `+972${digits.slice(1)}`
  return `${lang === 'he' ? '+972' : '+1'}${digits}`
}

const INPUT =
  'h-14 w-full rounded-xl border-2 border-sentra-line bg-sentra-panel px-4 text-center text-lg'

export function PackagesPage() {
  const { t } = useTranslation()
  const { lang } = useParams()
  useScrollOnEnter(true)
  const [auth, setAuth] = useState(() => sessionStorage.getItem(AUTH_KEY))
  const [status, setStatus] = useState<BillingStatus | null>(null)
  const [packages, setPackages] = useState<PublicPackage[] | null>(null)
  const [chosenId, setChosenId] = useState<string | null>(null)
  const [phone, setPhone] = useState('')
  const [session, setSession] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [email, setEmail] = useState('')
  const [checkout, setCheckout] = useState<InPageCheckout | null>(null)
  const [paid, setPaid] = useState<'no' | 'confirming' | 'yes' | 'later'>('no')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const signIn = (value: string | null) => {
    if (value) sessionStorage.setItem(AUTH_KEY, value)
    else sessionStorage.removeItem(AUTH_KEY)
    setAuth(value)
    setStatus(null)
    setCheckout(null)
    setSession(null)
    setCode('')
  }

  const fail = useCallback(
    (cause: unknown) => {
      const known = cause instanceof BillingError ? cause : null
      if (known?.status === 401) {
        sessionStorage.removeItem(AUTH_KEY)
        setAuth(null)
      }
      setError(
        known?.code === 'ALREADY_SUBSCRIBED'
          ? t('pay.alreadySubscribed')
          : t('pay.failed'),
      )
    },
    [t],
  )

  // The app opens this page with a one-time code, so nobody signs in twice.
  useEffect(() => {
    const code = new URLSearchParams(window.location.hash.slice(1)).get(
      'handoff',
    )
    if (!code) return
    window.history.replaceState(
      null,
      '',
      window.location.pathname + window.location.search,
    )
    exchangeHandoff(code).then((value) => {
      sessionStorage.setItem(AUTH_KEY, value)
      setAuth(value)
    }, fail)
  }, [fail])

  useEffect(() => {
    let cancelled = false
    const load = auth
      ? Promise.all([fetchMyPackages(auth), fetchBillingStatus(auth)])
      : fetchPublicPackages().then(
          (list): [PublicPackage[], null] => [list, null],
        )
    load.then(
      ([list, billing]) => {
        if (cancelled) return
        setPackages(list)
        setStatus(billing)
      },
      (cause) => {
        if (cancelled) return
        setPackages([])
        fail(cause)
      },
    )
    return () => {
      cancelled = true
    }
  }, [auth, fail])

  const currency = currencyFor(status?.billingCountry, lang)
  const inCurrency = packages?.filter((p) => p.currency === currency)
  const list = inCurrency?.length ? inCurrency : (packages ?? [])
  const wanted =
    chosenId ?? new URLSearchParams(window.location.search).get('package')
  const chosen = list.find((p) => p.id === wanted) ?? list[0]

  const price = (amountCents: number, code: string) =>
    new Intl.NumberFormat(lang, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: amountCents % 100 ? 2 : 0,
    }).format(amountCents / 100)

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (cause) {
      fail(cause)
    } finally {
      setBusy(false)
    }
  }

  const requestCode = () =>
    run(async () => {
      setSession((await sendPhoneCode(toE164(phone, lang))).session)
    })

  const enterCode = (value: string) => {
    setCode(value)
    if (value.length !== CODE_LENGTH || !session) return
    void run(async () => {
      signIn(await verifyPhoneCode(toE164(phone, lang), value, session))
    })
  }

  const toCard = () =>
    run(async () => {
      if (!auth || !chosen) return
      setCheckout(
        await openCheckout(auth, {
          packageId: chosen.id,
          language: lang === 'he' ? 'he' : 'en',
          billingCountry:
            status?.billingCountry ??
            (chosen.currency === 'ILS' ? 'IL' : 'US'),
          email: status?.needsEmail ? email.trim() : undefined,
        }),
      )
    })

  /** Nuvei approved on the page; our server asks Nuvei itself before activating. */
  const confirm = async () => {
    if (!auth || !checkout) return
    setPaid('confirming')
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        const result = await confirmCheckout(auth, checkout.transactionId)
        if (result.status === 'PAID') return setPaid('yes')
      } catch {
        // Asked again below.
      }
      await new Promise((resolve) => setTimeout(resolve, 3000))
    }
    setPaid('later')
  }

  const current = status?.current

  return (
    <section className="mx-auto max-w-md px-4 py-8 md:py-14">
      {paid !== 'no' ? (
        <div className="text-center">
          <p className="text-2xl font-bold">
            {t(
              paid === 'yes'
                ? 'pay.success'
                : paid === 'later'
                  ? 'pay.later'
                  : 'pay.confirming',
            )}
          </p>
          {paid === 'yes' && chosen && (
            <p className="mt-2 text-sentra-muted">{chosen.name}</p>
          )}
          {paid !== 'confirming' && (
            <a href={APP_LINK} className="sentra-btn-primary mt-6 w-full">
              {t('pay.backToApp')}
            </a>
          )}
        </div>
      ) : current && !current.canRenew ? (
        <div className="text-center">
          <p className="text-2xl font-bold">{t('pay.active')}</p>
          <p className="mt-2 text-sentra-muted">{current.package.name}</p>
          {current.currentPeriodEnd && (
            <p className="text-sentra-muted">
              {t('pay.until', {
                date: new Date(current.currentPeriodEnd).toLocaleDateString(
                  lang,
                ),
              })}
            </p>
          )}
          <a href={APP_LINK} className="sentra-btn-primary mt-6 w-full">
            {t('pay.backToApp')}
          </a>
        </div>
      ) : packages === null ? (
        <p className="text-center text-sm text-sentra-muted">
          {t('pricing.loading')}
        </p>
      ) : !chosen ? (
        <p className="text-center text-sentra-muted">{t('pricing.empty')}</p>
      ) : (
        <>
          <h1 className="text-center text-2xl font-bold md:text-3xl">
            {t('pricing.title')}
          </h1>
          <div className="mt-5 grid gap-2">
            {list.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={p.id === chosen.id}
                onClick={() => {
                  setChosenId(p.id)
                  setCheckout(null)
                }}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl border-2 bg-sentra-panel p-4 text-start ${
                  p.id === chosen.id ? 'border-sentra-blue' : 'border-sentra-line'
                }`}
              >
                <span>
                  <span className="block font-semibold">{p.name}</span>
                  <span className="block text-sm text-sentra-muted">
                    {t('pricing.upTo', { cameras: p.maxCameras })}
                  </span>
                </span>
                <span className="whitespace-nowrap text-xl font-bold">
                  {price(p.priceCents, p.currency)}{' '}
                  <span className="text-xs font-normal text-sentra-muted">
                    {t(
                      p.billingCycle === 'YEARLY'
                        ? 'pricing.perYear'
                        : 'pricing.perMonth',
                    )}
                  </span>
                </span>
              </button>
            ))}
          </div>

          <div className="mt-6">
            {error && (
              <p className="mb-3 text-center text-sm text-red-300">{error}</p>
            )}
            {!auth ? (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  void requestCode()
                }}
              >
                {!session ? (
                  <>
                    <input
                      type="tel"
                      dir="ltr"
                      autoComplete="tel"
                      aria-label={t('pay.phone')}
                      placeholder={t('pay.phone')}
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                      className={INPUT}
                    />
                    <button
                      type="submit"
                      disabled={busy || phone.replace(/\D/g, '').length < 9}
                      className="sentra-btn-primary w-full disabled:opacity-50"
                    >
                      {t('pay.sendCode')}
                    </button>
                  </>
                ) : (
                  <>
                    <input
                      inputMode="numeric"
                      dir="ltr"
                      autoComplete="one-time-code"
                      aria-label={t('pay.code')}
                      placeholder={t('pay.code')}
                      maxLength={CODE_LENGTH}
                      value={code}
                      disabled={busy}
                      onChange={(event) =>
                        enterCode(event.target.value.replace(/\D/g, ''))
                      }
                      className={`${INPUT} tracking-[0.3em]`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setSession(null)
                        setCode('')
                      }}
                      className="w-full cursor-pointer text-sm text-sentra-blue"
                    >
                      {t('pay.changePhone')}
                    </button>
                  </>
                )}
              </form>
            ) : checkout ? (
              <CardPayment
                key={checkout.transactionId}
                checkout={checkout}
                price={price(checkout.amountCents, checkout.currency)}
                onApproved={() => void confirm()}
              />
            ) : (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  void toCard()
                }}
              >
                {status?.needsEmail && (
                  <input
                    type="email"
                    dir="ltr"
                    required
                    autoComplete="email"
                    aria-label={t('pay.email')}
                    placeholder={t('pay.email')}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className={INPUT}
                  />
                )}
                <button
                  type="submit"
                  disabled={busy || !status}
                  className="sentra-btn-primary w-full disabled:opacity-50"
                >
                  {t('pricing.continue')}
                </button>
                <button
                  type="button"
                  onClick={() => signIn(null)}
                  className="w-full cursor-pointer text-sm text-sentra-muted"
                >
                  {t('pay.otherAccount')}
                </button>
              </form>
            )}
          </div>
        </>
      )}
    </section>
  )
}
