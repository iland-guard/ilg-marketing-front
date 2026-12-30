import { AlertTriangle, Clock, Info } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { BillingStatus } from '../api/billing.ts'

const APP_LINK = 'sentraai://subscription'

type Tone = 'danger' | 'warning' | 'info'
type Notice = { key: string; tone: Tone; title: string; text: string; action?: ReactNode }

const TONES: Record<Tone, string> = {
  danger: 'border-red-400/40 bg-red-400/10',
  warning: 'border-amber-300/40 bg-amber-300/10',
  info: 'border-sentra-blue/40 bg-sentra-blue/10',
}

/** Whether the plan's limits really apply to this account: a veteran account without a package has none. */
export const planLimitsApply = (status: BillingStatus): boolean => {
  if (status.current && status.current.package.priceCents === 0) return true
  const limits = status.plan?.limits
  if (!limits) return false
  return (
    limits.notificationDevices !== null ||
    limits.historyDays !== null ||
    Object.values(limits.features).some((on) => on === false)
  )
}

type Props = {
  status: BillingStatus | null
  /** The status could not be read: packages are shown, but nothing can be bought or started until it is. */
  statusFailed: boolean
  onRetry: () => void
  /** The page was opened from the app: the way back is always there. */
  fromApp: boolean
}

/**
 * What the page says about the account itself, apart from the package grid: the way back to the app, a status that
 * could not be read, the account's open actions and standing (most urgent first, at most two), and the plan card of a
 * trial or of Basic. The package and the trial are chosen below, on this page only.
 */
export function AccountStatus({ status, statusFailed, onRetry, fromApp }: Props) {
  const { t, i18n } = useTranslation()
  const date = (iso: string) => new Date(iso).toLocaleDateString(i18n.language)
  const notices: Notice[] = []
  if (status) {
    const { current, plan, lastEnded } = status
    const upgrade = current?.upgradePayment
    if (status.suspendedByStaff) {
      notices.push({ key: 'staff', tone: 'danger', title: t('pay.suspendedTitle'), text: t('pay.suspendedText') })
    }
    if (status.serviceType === 'MONITORING_CENTER') {
      notices.push({ key: 'center', tone: 'info', title: t('account.centerTitle'), text: t('account.centerText') })
    }
    if (upgrade === 'UNDECIDED') {
      notices.push({ key: 'upAwait', tone: 'info', title: t('account.upgradeAwaitingTitle'), text: t('account.upgradeAwaitingText') })
    }
    if (upgrade === 'NOT_APPLIED') {
      notices.push({ key: 'upNot', tone: 'danger', title: t('account.upgradeNotAppliedTitle'), text: t('account.upgradeNotAppliedText') })
    }
    if (upgrade === 'FAILED') {
      notices.push({ key: 'upFail', tone: 'danger', title: t('account.upgradeFailedTitle'), text: t('account.upgradeFailedText') })
    }
    if (current?.status === 'PAST_DUE' && !status.suspendedByStaff) {
      notices.push({
        key: 'due',
        tone: 'danger',
        title: t('account.pastDueTitle'),
        text: t('account.pastDueText'),
      })
    }
    if (current?.status === 'SUSPENDED' && !status.suspendedByStaff) {
      notices.push({ key: 'susp', tone: 'danger', title: t('account.suspendedTitle'), text: t('account.suspendedText') })
    }
    if (!current && plan?.trial?.status === 'ENDED') {
      notices.push({
        key: 'trialEnd',
        tone: 'info',
        title: t('account.trialEndedTitle'),
        text: t(planLimitsApply(status) ? 'account.trialEndedBasic' : 'account.trialEndedOpen'),
      })
    }
    if (!current && lastEnded) {
      notices.push({
        key: 'ended',
        tone: 'info',
        title: t('account.endedTitle', { name: lastEnded.packageName }),
        text: lastEnded.endedAt ? t('account.endedText', { date: date(lastEnded.endedAt) }) : '',
      })
    }
  }
  const shown = notices.slice(0, 2)
  const trial = status?.plan?.trial && status.plan.trial.status !== 'ENDED' ? status.plan.trial : null
  // Basic is shown only to an account that chose a package (even the free one), had a trial that ended, or had a
  // package that ended. A new account that has not chosen yet is not on Basic; it sees the choice instead.
  const hasChosen = !!status && (!!status.current || !!status.plan?.trial || !!status.lastEnded)
  const showBasic =
    !!status &&
    hasChosen &&
    !trial &&
    !(status.current && status.current.package.priceCents > 0) &&
    planLimitsApply(status)

  return (
    <>
      {fromApp && (
        <div className="mx-auto mt-6 flex max-w-md justify-center">
          <a href={APP_LINK} className="sentra-btn-primary !px-5 !py-2.5 text-sm">
            {t('pay.backToApp')}
          </a>
        </div>
      )}

      {statusFailed && (
        <div role="alert" className={`mx-auto mt-4 max-w-md rounded-2xl border p-4 ${TONES.warning}`}>
          <p className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 shrink-0 text-amber-300" aria-hidden />
            {t('account.statusFailedTitle')}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-sentra-muted">{t('account.statusFailedText')}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 cursor-pointer text-sm text-sentra-blue-2 underline underline-offset-4"
          >
            {t('pay.tryAgain')}
          </button>
        </div>
      )}

      {shown.map((n) => (
        <div key={n.key} role="status" className={`mx-auto mt-4 max-w-md rounded-2xl border p-4 ${TONES[n.tone]}`}>
          <p className="flex items-center gap-2 text-sm font-semibold">
            {n.tone === 'info' ? (
              <Info className="size-4 shrink-0 text-sentra-blue-2" aria-hidden />
            ) : (
              <AlertTriangle className={`size-4 shrink-0 ${n.tone === 'danger' ? 'text-red-300' : 'text-amber-300'}`} aria-hidden />
            )}
            {n.title}
          </p>
          {n.text && <p className="mt-1 text-xs leading-relaxed text-sentra-muted">{n.text}</p>}
          {n.action}
        </div>
      ))}

      {trial && (
        <div className="mx-auto mt-4 max-w-md rounded-3xl border border-sentra-line bg-gradient-to-b from-sentra-panel-2 to-sentra-panel p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-lg font-semibold">{trial.packageName}</p>
            <span className="rounded-full bg-sentra-blue/20 px-3 py-0.5 text-xs font-semibold text-sentra-blue-2">
              {t('account.trialBadge')}
            </span>
          </div>
          <p className="mt-2 flex items-center gap-2 text-sm text-sentra-muted">
            <Clock className="size-4 shrink-0" aria-hidden />
            {trial.status === 'WAITING'
              ? t('account.trialWaiting')
              : t('account.trialActive', { days: trial.daysLeft ?? 0, date: trial.endsAt ? date(trial.endsAt) : '' })}
          </p>
          {planLimitsApply(status!) && <p className="mt-1 text-xs text-sentra-muted">{t('account.trialAfter')}</p>}
        </div>
      )}

      {showBasic && (
        <div className="mx-auto mt-4 max-w-md rounded-3xl border border-sentra-line bg-gradient-to-b from-sentra-panel-2 to-sentra-panel p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-lg font-semibold">Basic</p>
            <span className="rounded-full bg-white/10 px-3 py-0.5 text-xs font-semibold text-sentra-muted">
              {t('account.currentPackage')}
            </span>
          </div>
        </div>
      )}
    </>
  )
}
