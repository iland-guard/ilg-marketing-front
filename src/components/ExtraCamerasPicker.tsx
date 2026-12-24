import { Minus, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PublicPackage } from '../api/packages'
import { termsWithExtra } from '../utils/extraCameras'

/**
 * How many cameras above the package's quota. The price of each comes from the package; the total shown here is
 * only a preview, the server prices the payment itself.
 */
export function ExtraCamerasPicker({
  pkg,
  value,
  onChange,
  price,
  showTotal = true,
  disabled = false,
}: {
  pkg: PublicPackage
  value: number
  onChange: (value: number) => void
  price: (amountCents: number, currency: string) => string
  /** False where the server's own preview shows the amount. */
  showTotal?: boolean
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const ceiling = pkg.maxExtraCameras ?? 1000
  const cycle = t(pkg.billingCycle === 'YEARLY' ? 'pricing.perYear' : 'pricing.perMonth')
  const terms = termsWithExtra(pkg, value)
  const step = (delta: number) => onChange(Math.min(Math.max(value + delta, 0), ceiling))
  const button = 'flex size-9 items-center justify-center rounded-full border border-sentra-line disabled:opacity-40'

  return (
    <div className="mb-4 rounded-2xl border border-sentra-line p-4">
      <div className="flex items-center justify-between gap-3">
        <span>
          <span className="block font-semibold">{t('extra.title')}</span>
          <span className="block text-xs text-sentra-muted">
            {t('extra.perExtra', { price: price(pkg.extraCameraPriceCents ?? 0, pkg.currency), cycle })}
          </span>
          {pkg.maxExtraCameras ? (
            <span className="block text-xs text-sentra-muted">{t('extra.ceiling', { max: pkg.maxExtraCameras })}</span>
          ) : null}
        </span>
        <span className="flex items-center gap-3">
          <button type="button" className={button} aria-label={t('extra.fewer')} disabled={disabled || value <= 0} onClick={() => step(-1)}>
            <Minus className="size-4" aria-hidden />
          </button>
          <span className="min-w-6 text-center text-lg font-semibold" aria-live="polite">
            {value}
          </span>
          <button type="button" className={button} aria-label={t('extra.more')} disabled={disabled || value >= ceiling} onClick={() => step(1)}>
            <Plus className="size-4" aria-hidden />
          </button>
        </span>
      </div>
      {showTotal && (
        <p className="mt-3 text-sm text-sentra-muted">
          {t('extra.total', { price: price(terms.priceCents, pkg.currency), cycle })} · {t('extra.withCameras', { cameras: terms.maxCameras })}
        </p>
      )}
    </div>
  )
}
