import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useLangPath } from '../hooks/useLangPath'

/**
 * The consent to the recurring charge: a box that is never ticked in advance, with the amount and the
 * cycle of this purchase and the terms it refers to. The server refuses a payment without it.
 */
export function RecurringConsent({
  checked,
  onChange,
  amount,
  cycle,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  /** The price as shown on the page, with its currency. */
  amount: string
  cycle: 'MONTHLY' | 'YEARLY'
}) {
  const { t } = useTranslation()
  // The tick belongs to the terms it was given for: when the amount or the cycle shown changes, it is cleared.
  const shown = useRef(`${amount}|${cycle}`)
  useEffect(() => {
    if (shown.current === `${amount}|${cycle}`) return
    shown.current = `${amount}|${cycle}`
    if (checked) onChange(false)
  }, [amount, cycle, checked, onChange])
  const terms = useLangPath('/terms')
  const recurring = useLangPath('/recurring-terms')
  const cancellation = useLangPath('/terms#cancellation')
  const privacy = useLangPath('/privacy-policy')
  const link = (to: string, label: string) => (
    <Link to={to} target="_blank" className="text-sentra-blue-2 underline underline-offset-2">
      {label}
    </Link>
  )
  return (
    <div className="mt-4 rounded-2xl border border-sentra-line p-3.5">
      <label className="flex cursor-pointer items-start gap-3 text-xs leading-relaxed">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="mt-0.5 size-4 shrink-0 cursor-pointer"
        />
        <span>
          {t('consent.text', {
            amount,
            cycle: t(cycle === 'YEARLY' ? 'consent.eachYear' : 'consent.eachMonth'),
          })}
        </span>
      </label>
      <p className="mt-2 text-xs leading-relaxed text-sentra-muted">
        {t('consent.read')} {link(terms, t('consent.terms'))} · {link(recurring, t('consent.recurring'))} ·{' '}
        {link(cancellation, t('consent.cancellation'))} · {link(privacy, t('consent.privacy'))}
      </p>
      <p className="mt-2 text-xs leading-relaxed text-sentra-muted">{t('consent.cardNote')}</p>
    </div>
  )
}
