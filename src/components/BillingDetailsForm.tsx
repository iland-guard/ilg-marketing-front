import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { CountrySelect } from './CountrySelect'
import { countryFromTimeZone } from '../utils/countryFromTimeZone'
import type { BillingDetails } from '../api/billing'

export type BillingDetailsValues = Required<Pick<BillingDetails, 'firstName' | 'lastName'>> & {
  country: string
  email?: string
}

type Props = {
  /** What the account really holds; the payer completes the rest. */
  prefill: BillingDetails | null
  /** The account has no real email yet: it is asked for here, once. */
  needsEmail: boolean
  /** The billing country chosen so far; empty until the customer chooses it. */
  fallbackCountry: string
  /** A verified payment was made: only the staff change the country now. */
  countryLocked?: boolean
  onCountryChange?: (country: string) => void
  busy: boolean
  /** The consent box of a recurring package, shown above the button; the button waits for it. */
  consent?: ReactNode
  consentMissing?: boolean
  onSubmit: (values: BillingDetailsValues) => void
}

/** The billing details of the payment: filled in from the account, completed by the payer. */
export function BillingDetailsForm({
  prefill,
  needsEmail,
  fallbackCountry,
  countryLocked,
  onCountryChange,
  busy,
  consent,
  consentMissing,
  onSubmit,
}: Props) {
  const { t, i18n } = useTranslation()
  const [changingCountry, setChangingCountry] = useState(false)
  const [values, setValues] = useState<BillingDetailsValues>(() => ({
    firstName: prefill?.firstName ?? '',
    lastName: prefill?.lastName ?? '',
    // The one the customer chose or the account holds; otherwise a suggestion from the time zone, shown
    // to the customer, who can change it.
    country: fallbackCountry || countryFromTimeZone() || '',
    email: needsEmail ? '' : undefined,
  }))

  const set = (key: keyof BillingDetailsValues) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }))

  const field = (key: keyof BillingDetailsValues, label: string, extra: Record<string, unknown> = {}) => (
    <label className="block">
      <span className="sentra-label">{label}</span>
      <input
        required
        aria-label={label}
        value={(values[key] as string) ?? ''}
        onChange={set(key)}
        className="sentra-field"
        {...extra}
      />
    </label>
  )

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!values.country || consentMissing) return
        onSubmit({
          ...values,
          firstName: values.firstName.trim(),
          lastName: values.lastName.trim(),
          email: values.email?.trim(),
        })
      }}
    >
      <p className="text-sm font-semibold">{t('pay.billingTitle')}</p>
      <div className="grid grid-cols-2 gap-3">
        {field('firstName', t('pay.firstName'), { autoComplete: 'given-name', maxLength: 30 })}
        {field('lastName', t('pay.lastName'), { autoComplete: 'family-name', maxLength: 40 })}
      </div>
      {needsEmail &&
        field('email', t('pay.email'), { type: 'email', dir: 'ltr', autoComplete: 'email', maxLength: 254 })}
      {values.country && !changingCountry ? (
        <div className="flex items-center justify-between gap-3 text-sm">
          <span>
            <span className="text-sentra-muted">{t('pay.country')}: </span>
            {new Intl.DisplayNames([i18n.language], { type: 'region' }).of(values.country) ?? values.country}
          </span>
          {!countryLocked && (
            <button
              type="button"
              onClick={() => setChangingCountry(true)}
              className="cursor-pointer text-sentra-blue-2 underline underline-offset-4"
            >
              {t('pay.countryChange')}
            </button>
          )}
        </div>
      ) : (
        <label className="block">
          <span className="sentra-label">{t('pay.country')}</span>
          <CountrySelect
            value={values.country}
            onChange={(country) => {
              setValues((current) => ({ ...current, country }))
              onCountryChange?.(country)
              setChangingCountry(false)
            }}
            label={t('pay.country')}
            placeholder={t('pricing.chooseCountry')}
            disabled={countryLocked}
          />
        </label>
      )}
      <p className="text-xs text-sentra-muted">{t('pay.billingNote')}</p>
      {consent}
      <button type="submit" disabled={busy || consentMissing} className="sentra-btn-primary h-12 w-full disabled:opacity-60">
        {t('pay.toCard')}
      </button>
    </form>
  )
}
