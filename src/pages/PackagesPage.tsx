import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  BillingError,
  confirmCheckout,
  exchangeHandoff,
  fetchBillingStatus,
  fetchMyPackages,
  openCheckout,
  type BillingStatus,
  type InPageCheckout,
} from '../api/billing'
import { fetchPublicPackages, type PublicPackage } from '../api/packages'
import { CardPayment } from '../components/CardPayment'
import { Sheet } from '../components/Sheet'
import { SignIn } from '../components/SignIn'
import { setBillingAuth, useBillingAuth } from '../hooks/useBillingAuth'
import { useScrollOnEnter } from '../hooks/useScrollOnEnter'

const APP_LINK = 'sentraai://subscription'

/** Israel is billed in shekels, everyone else in dollars; the server decides again. */
const currencyFor = (country?: string | null, lang?: string) =>
  country ? (country === 'IL' ? 'ILS' : 'USD') : lang === 'he' ? 'ILS' : 'USD'

export function PackagesPage() {
  const { t } = useTranslation()
  const { lang } = useParams()
  useScrollOnEnter(true)
  const auth = useBillingAuth()
  const [status, setStatus] = useState<BillingStatus | null>(null)
  const [packages, setPackages] = useState<PublicPackage[] | null>(null)
  const [chosenId, setChosenId] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('package'),
  )
  const [email, setEmail] = useState('')
  const [checkout, setCheckout] = useState<InPageCheckout | null>(null)
  const [paid, setPaid] = useState<'no' | 'confirming' | 'yes' | 'later'>('no')
  const [error, setError] = useState<string | null>(null)
  // One checkout is opened per chosen package, also when effects run twice.
  const opening = useRef<string | null>(null)

  const signIn = useCallback((value: string | null) => {
    opening.current = null
    setBillingAuth(value)
    setStatus(null)
    setCheckout(null)
    setError(null)
  }, [])

  const fail = useCallback(
    (cause: unknown) => {
      const known = cause instanceof BillingError ? cause : null
      // A session that ran out: the sheet simply asks to sign in again.
      if (known?.status === 401) return signIn(null)
      const refused: Record<string, string> = {
        BILLING_ALREADY_SUBSCRIBED: 'pay.alreadySubscribed',
        BILLING_ACCOUNT_SUSPENDED: 'pay.suspended',
      }
      setError(t(refused[known?.code ?? ''] ?? 'pay.failed'))
    },
    [signIn, t],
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
    exchangeHandoff(code).then(signIn, fail)
  }, [fail, signIn])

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
      (cause) => !cancelled && fail(cause),
    )
    return () => {
      cancelled = true
    }
  }, [auth, fail])

  const currency = currencyFor(status?.billingCountry, lang)
  const inCurrency = packages?.filter((p) => p.currency === currency)
  const list = inCurrency?.length ? inCurrency : (packages ?? [])
  const chosen = list.find((p) => p.id === chosenId) ?? null
  const current = status?.current && !status.current.canRenew ? status.current : null

  const price = (amountCents: number, code: string) =>
    new Intl.NumberFormat(lang, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: amountCents % 100 ? 2 : 0,
    }).format(amountCents / 100)

  const toCard = useCallback(
    (packageId: string, packageCurrency: string, billingEmail?: string) => {
      if (!auth || opening.current === packageId) return
      opening.current = packageId
      setError(null)
      openCheckout(auth, {
        packageId,
        language: lang === 'he' ? 'he' : 'en',
        billingCountry:
          status?.billingCountry ?? (packageCurrency === 'ILS' ? 'IL' : 'US'),
        email: billingEmail,
      }).then(
        (opened) => opening.current === packageId && setCheckout(opened),
        (cause) => {
          opening.current = null
          fail(cause)
        },
      )
    },
    [auth, fail, lang, status],
  )

  // Signed in and nothing to ask: the card fields open by themselves.
  useEffect(() => {
    if (!chosen || !status || status.needsEmail || current || checkout) return
    toCard(chosen.id, chosen.currency)
  }, [chosen, status, current, checkout, toCard])

  const close = useCallback(() => {
    opening.current = null
    setChosenId(null)
    setCheckout(null)
    setError(null)
  }, [])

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

  const checkResult = async () => {
    if (!auth || !checkout) return 'unknown' as const
    try {
      const result = await confirmCheckout(auth, checkout.transactionId)
      return result.status === 'PAID' ? ('paid' as const) : ('unpaid' as const)
    } catch {
      return 'unknown' as const
    }
  }

  const done = paid !== 'no' && (
    <div className="py-6 text-center">
      <p className="text-2xl font-bold">
        {t(
          paid === 'yes'
            ? 'pay.success'
            : paid === 'later'
              ? 'pay.later'
              : 'pay.confirming',
        )}
      </p>
      {paid !== 'confirming' && (
        <a href={APP_LINK} className="sentra-btn-primary mt-6 w-full">
          {t('pay.backToApp')}
        </a>
      )}
    </div>
  )

  return (
    <section className="mx-auto max-w-4xl px-4 py-10 md:py-16">
      <h1 className="text-center text-2xl font-bold md:text-4xl">
        {t('pricing.title')}
      </h1>
      <p className="mt-2 text-center text-sm text-sentra-muted md:text-base">
        {t('pricing.subtitle')}
      </p>

      {current && (
        <div className="mx-auto mt-6 max-w-md rounded-2xl border-2 border-sentra-blue bg-sentra-panel p-4 text-center">
          <p className="font-semibold">
            {t('pay.active')}: {current.package.name}
          </p>
          {current.currentPeriodEnd && (
            <p className="text-sm text-sentra-muted">
              {t('pay.until', {
                date: new Date(current.currentPeriodEnd).toLocaleDateString(
                  lang,
                ),
              })}
            </p>
          )}
          <a href={APP_LINK} className="sentra-btn-primary mt-3 w-full">
            {t('pay.backToApp')}
          </a>
        </div>
      )}

      {packages === null ? (
        <p className="mt-10 text-center text-sm text-sentra-muted">
          {error ?? t('pricing.loading')}
        </p>
      ) : list.length === 0 ? (
        <p className="mt-10 text-center text-sentra-muted">
          {t('pricing.empty')}
        </p>
      ) : (
        <div className="mx-auto mt-8 grid max-w-md gap-3 md:max-w-none md:grid-cols-3 md:gap-4">
          {list.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={!!current}
              onClick={() => {
                setPaid('no')
                setChosenId(p.id)
              }}
              className="group flex cursor-pointer items-center justify-between gap-3 rounded-3xl border border-sentra-line bg-gradient-to-b from-sentra-panel-2 to-sentra-panel p-5 text-start transition hover:border-sentra-blue active:scale-[0.98] disabled:cursor-default disabled:opacity-60 md:flex-col md:items-stretch md:p-6"
            >
              <span>
                <span className="block text-lg font-semibold">{p.name}</span>
                <span className="block text-sm text-sentra-muted">
                  {t('pricing.upTo', { cameras: p.maxCameras })}
                </span>
              </span>
              <span className="text-end md:text-start">
                <span className="block whitespace-nowrap text-2xl font-bold md:mt-4 md:text-4xl">
                  {price(p.priceCents, p.currency)}
                </span>
                <span className="block text-xs text-sentra-muted">
                  {t(
                    p.billingCycle === 'YEARLY'
                      ? 'pricing.perYear'
                      : 'pricing.perMonth',
                  )}
                </span>
              </span>
              <span className="hidden rounded-full bg-sentra-blue py-2 text-center text-sm font-semibold md:mt-5 md:block">
                {t('pay.choose')}
              </span>
            </button>
          ))}
        </div>
      )}

      <p className="mt-6 text-center text-sm text-sentra-muted">
        {t('pricing.included')}
      </p>

      {chosen && !current && (
        <Sheet
          title={t(auth ? 'pay.payment' : 'pay.signIn')}
          subtitle={auth ? undefined : t('pay.toContinue')}
          closeLabel={t('pay.close')}
          onClose={close}
        >
          {done || (
            <>
              <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-[#151f35] p-3.5">
                <span>
                  <span className="block font-semibold">{chosen.name}</span>
                  <span className="block text-xs text-sentra-muted">
                    {t(
                      chosen.billingCycle === 'YEARLY'
                        ? 'pricing.perYear'
                        : 'pricing.perMonth',
                    )}
                    {' · '}
                    {t('pricing.upTo', { cameras: chosen.maxCameras })}
                  </span>
                </span>
                <span className="text-2xl font-bold whitespace-nowrap">
                  {price(chosen.priceCents, chosen.currency)}
                </span>
              </div>
              {error && (
                <p className="mb-3 text-center text-sm text-red-300">{error}</p>
              )}
              {!auth ? (
                <SignIn onSignedIn={signIn} />
              ) : checkout ? (
                <CardPayment
                  key={checkout.transactionId}
                  checkout={checkout}
                  price={price(checkout.amountCents, checkout.currency)}
                  onApproved={() => void confirm()}
                  checkResult={checkResult}
                />
              ) : status?.needsEmail ? (
                <form
                  className="space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault()
                    toCard(chosen.id, chosen.currency, email.trim())
                  }}
                >
                  <span className="sentra-label">{t('pay.email')}</span>
                  <input
                    type="email"
                    dir="ltr"
                    required
                    autoComplete="email"
                    aria-label={t('pay.email')}
                    placeholder="name@example.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="sentra-field"
                  />
                  <button type="submit" className="sentra-btn-primary h-12 w-full">
                    {t('pricing.continue')}
                  </button>
                </form>
              ) : (
                !error && (
                  <p className="py-6 text-center text-sm text-sentra-muted">
                    {t('pay.preparing')}
                  </p>
                )
              )}
            </>
          )}
        </Sheet>
      )}
    </section>
  )
}
