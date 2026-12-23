import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera } from 'lucide-react'
import {
  BillingError,
  fetchPlanChangePreview,
  openUpgrade,
  scheduleDowngrade,
  type PlanChangePreview,
  type CheckoutOpened,
} from '../api/billing'
import type { PublicPackage } from '../api/packages'
import { RecurringConsent } from './RecurringConsent'
import { ExtraCamerasPicker } from './ExtraCamerasPicker'
import { allowsExtraCameras } from '../utils/extraCameras'

/**
 * What changing to another package means, shown before anything is confirmed.
 * An upgrade is paid now (the difference for the rest of the period). A downgrade, and any change
 * between a monthly and a yearly package, starts at the next renewal with nothing charged now and no
 * refund: the renewal charges the new package's own price for its own billing period.
 */
export function PlanChange({
  auth,
  target,
  currentPackageId,
  currentExtra,
  lang,
  price,
  onUpgrade,
  onScheduled,
  consentRequired,
  documentsVersion,
  onFail,
}: {
  auth: string
  target: PublicPackage
  /** The package the account runs now and its extra cameras: choosing the same package changes only the quantity. */
  currentPackageId: string
  currentExtra: number
  lang: string | undefined
  price: (amountCents: number, currency: string) => string
  /** The upgrade's payment is open; `terms` are what the new plan costs every period, from the server's preview. */
  onUpgrade: (opened: CheckoutOpened, terms: { priceCents: number; maxCameras: number }) => void
  onScheduled: () => void
  /** Automatic charging is on: a change to a paid package needs the ticked consent. */
  consentRequired: boolean
  documentsVersion?: string
  onFail: (cause: unknown) => void
}) {
  const { t } = useTranslation()
  const [preview, setPreview] = useState<PlanChangePreview | 'unavailable' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [agreed, setAgreed] = useState(false)
  // The server refused because the terms changed since this page loaded: only a reload brings the new version.
  const [outdated, setOutdated] = useState(false)
  // The quantity asked for: the running one when it is the same package, none otherwise.
  const [extra, setExtra] = useState(target.id === currentPackageId ? currentExtra : 0)

  useEffect(() => {
    let cancelled = false
    setPreview(null)
    // The terms shown are about to change: a tick given for the old ones does not carry over.
    setAgreed(false)
    fetchPlanChangePreview(auth, target.id, extra).then(
      (value) => !cancelled && setPreview(value),
      (cause) => {
        if (cancelled) return
        if (cause instanceof BillingError && cause.status === 409) return setPreview('unavailable')
        onFail(cause)
      },
    )
    return () => {
      cancelled = true
    }
  }, [auth, target.id, extra, onFail])

  const date = (iso: string) => new Date(iso).toLocaleDateString(lang)

  const confirm = async () => {
    if (busy || !preview || preview === 'unavailable') return
    if (needsConsent && !agreed) return
    const consent = { accepted: agreed, language: lang ?? 'en', documentsVersion }
    setBusy(true)
    setError(null)
    try {
      if (preview.kind === 'UPGRADE') {
        onUpgrade(await openUpgrade(auth, target.id, consent, extra), {
          priceCents: preview.newMonthlyPriceCents,
          maxCameras: preview.newMaxCameras,
        })
      }
      else {
        await scheduleDowngrade(auth, target.id, consent, extra)
        onScheduled()
      }
    } catch (cause) {
      const code = cause instanceof BillingError ? cause.code : undefined
      // With a time: the page shows when another payment can be opened.
      if (cause instanceof BillingError && cause.pageOpenUntil) onFail(cause)
      else if (code === 'BILLING_LEGAL_DOCUMENTS_OUTDATED') {
        setOutdated(true)
        setAgreed(false)
        setError(t('pay.documentsOutdated'))
      }
      else if (code === 'BILLING_UPGRADE_IN_PROGRESS') setError(t('plan.inProgress'))
      else if (code === 'BILLING_PLAN_CHANGE_NOT_AVAILABLE') setError(t('plan.unavailable'))
      else if (cause instanceof BillingError && cause.status === 401) onFail(cause)
      else setError(t('plan.failed'))
      setBusy(false)
    }
  }

  // The quantity stays on screen while the preview is read again, so it can always be changed back.
  const picker = allowsExtraCameras(target) ? (
    <ExtraCamerasPicker pkg={target} value={extra} onChange={setExtra} price={price} showTotal={false} />
  ) : null
  if (preview === null) {
    return (
      <div>
        {picker}
        <p className="py-6 text-center text-sm text-sentra-muted">{t('pay.preparing')}</p>
      </div>
    )
  }
  if (preview === 'unavailable' || preview.kind === 'SAME') {
    return (
      <div>
        {picker}
        <p className="py-6 text-center text-sm text-sentra-muted">{t('plan.unavailable')}</p>
      </div>
    )
  }

  const upgrade = preview.kind === 'UPGRADE'
  // A change that keeps the price (more cameras) and a free package record no new recurring charge.
  const needsConsent = consentRequired && target.priceCents > 0 && preview.kind !== 'CAPACITY_INCREASE'
  const capacity = preview.kind === 'CAPACITY_INCREASE'
  const note = upgrade
    ? t('plan.upgradeNote')
    : capacity
      ? t('plan.capacityNote')
      : t(preview.kind === 'DOWNGRADE' ? 'plan.downgradeNote' : 'plan.cycleChangeNote', {
          date: date(preview.effectiveAt),
        })
  const row = (label: string, value: string) => (
    <div className="flex items-center justify-between gap-3 py-2 text-sm">
      <span className="text-sentra-muted">{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  )

  return (
    <div>
      {picker}
      <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-[#151f35] p-3.5">
        <span>
          <span className="block font-semibold">{target.name}</span>
          <span className="flex items-center gap-1.5 text-xs text-sentra-muted">
            <Camera className="size-3.5 text-sentra-blue-2" aria-hidden />
            {t('pricing.upTo', { cameras: preview.newMaxCameras })}
          </span>
        </span>
        <span className="text-xl font-bold whitespace-nowrap">
          {price(preview.newMonthlyPriceCents, preview.currency)}
          <span className="text-xs font-normal text-sentra-muted"> {t(target.billingCycle === 'YEARLY' ? 'pricing.perYear' : 'pricing.perMonth')}</span>
        </span>
      </div>

      <div className="divide-y divide-sentra-line rounded-2xl border border-sentra-line px-4">
        {upgrade ? (
          row(t('plan.payNow'), price(preview.immediateAmountCents, preview.currency))
        ) : (
          <>
            {row(t('plan.startsOn'), date(preview.effectiveAt))}
            {row(t('plan.payNow'), price(0, preview.currency))}
          </>
        )}
        {row(t(target.billingCycle === 'YEARLY' ? 'plan.newYearly' : 'plan.newMonthly'), price(preview.newMonthlyPriceCents, preview.currency))}
        {upgrade && row(t('plan.nextBilling'), date(preview.nextBillingDate))}
      </div>

      <p className="mt-3 text-xs leading-relaxed text-sentra-muted">
        {note}
      </p>
      {preview.camerasOverNewLimit > 0 && (
        <p role="alert" className="mt-3 rounded-xl bg-amber-300/10 p-3 text-xs leading-relaxed text-amber-300">
          {t('plan.overLimit', { used: preview.camerasUsed, limit: preview.newMaxCameras })}
        </p>
      )}
      {needsConsent && (
        <RecurringConsent
          checked={agreed}
          onChange={setAgreed}
          amount={price(preview.newMonthlyPriceCents, preview.currency)}
          cycle={target.billingCycle}
        />
      )}
      {error && (
        <p role="alert" className="mt-3 text-center text-sm text-amber-300">
          {error}
        </p>
      )}
      {outdated && (
        <button type="button" onClick={() => window.location.reload()} className="sentra-btn-primary mt-3 h-11 w-full">
          {t('pay.reloadPage')}
        </button>
      )}

      <button type="button" onClick={confirm} disabled={busy || outdated || (needsConsent && !agreed)} className="sentra-btn-primary mt-5 h-12 w-full disabled:opacity-60">
        {upgrade ? t('plan.confirmUpgrade') : t('plan.confirmDowngrade')}
      </button>
    </div>
  )
}
