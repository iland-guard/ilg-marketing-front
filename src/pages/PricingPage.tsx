import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { fetchPublicPackages, type PublicPackage } from '../api/packages'
import { BILLING_PORTAL_URL } from '../constants/billing'
import { useLangPath } from '../hooks/useLangPath'
import { useScrollOnEnter } from '../hooks/useScrollOnEnter'

/** Israel is billed in shekels, everyone else in dollars; the portal decides again. */
const defaultCurrency = (lang?: string) => (lang === 'he' ? 'ILS' : 'USD')

export function PricingPage() {
  const { t } = useTranslation()
  const { lang } = useParams()
  const home = useLangPath('/')
  useScrollOnEnter(true)
  const [packages, setPackages] = useState<PublicPackage[] | null>(null)
  const [chosenId, setChosenId] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetchPublicPackages(controller.signal).then(setPackages, () => {
      if (!controller.signal.aborted) setPackages([])
    })
    return () => controller.abort()
  }, [])

  const inCurrency = packages?.filter((p) => p.currency === defaultCurrency(lang))
  const list = inCurrency?.length ? inCurrency : (packages ?? [])
  const chosen =
    list.find((p) => p.id === chosenId) ?? list[Math.min(1, list.length - 1)]

  const price = (p: PublicPackage) =>
    new Intl.NumberFormat(lang, {
      style: 'currency',
      currency: p.currency,
      minimumFractionDigits: p.priceCents % 100 ? 2 : 0,
    }).format(p.priceCents / 100)

  const payUrl = (p: PublicPackage) =>
    `${BILLING_PORTAL_URL}?lang=${lang === 'he' ? 'he' : 'en'}&package=${encodeURIComponent(p.id)}`

  return (
    <section className="mx-auto max-w-4xl px-4 py-10 md:py-16">
      <h1 className="text-center text-2xl font-bold md:text-4xl">
        {t('pricing.title')}
      </h1>
      <p className="mt-2 text-center text-sm text-sentra-muted md:text-base">
        {t('pricing.subtitle')}
      </p>

      {packages === null ? (
        <p className="mt-10 text-center text-sm text-sentra-muted">
          {t('pricing.loading')}
        </p>
      ) : !chosen ? (
        <div className="mt-10 text-center">
          <p className="text-sentra-muted">{t('pricing.empty')}</p>
          <Link to={`${home}#DEMO`} className="sentra-btn-primary mt-6">
            {t('nav.scheduleDemo')}
          </Link>
        </div>
      ) : (
        <>
          <div className="mx-auto mt-6 grid max-w-md gap-2 md:mt-10 md:max-w-none md:grid-cols-3 md:gap-4">
            {list.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={p.id === chosen.id}
                onClick={() => setChosenId(p.id)}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl border-2 bg-sentra-panel p-4 text-start transition md:flex-col md:items-start md:p-6 ${
                  p.id === chosen.id
                    ? 'border-sentra-blue'
                    : 'border-sentra-line hover:border-sentra-blue/50'
                }`}
              >
                <span>
                  <span className="block font-semibold">{p.name}</span>
                  <span className="block text-sm text-sentra-muted">
                    {t('pricing.upTo', { cameras: p.maxCameras })}
                  </span>
                  {p.description && (
                    <span className="mt-2 hidden text-xs text-sentra-muted md:block">
                      {p.description}
                    </span>
                  )}
                </span>
                <span className="whitespace-nowrap text-xl font-bold md:text-3xl">
                  {price(p)}{' '}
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

          <div className="mx-auto mt-5 max-w-md text-center">
            <p className="mb-4 text-sm text-sentra-muted">
              {t('pricing.included')}
            </p>
            <a href={payUrl(chosen)} className="sentra-btn-primary w-full">
              {t('pricing.continue')}
            </a>
            <p className="mt-4 text-xs text-sentra-muted">
              {t('pricing.account')}
            </p>
          </div>
        </>
      )}
    </section>
  )
}
