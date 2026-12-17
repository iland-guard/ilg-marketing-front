import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CountrySelect } from './CountrySelect'
import type { BillingDetails } from '../api/billing'

export type BillingDetailsValues = Required<Omit<BillingDetails, 'email'>> & {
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
  onSubmit: (values: BillingDetailsValues) => void
}

const PHONE_MIN_DIGITS = 6

/** The billing details of the payment: filled in from the account, completed by the payer. */
export function BillingDetailsForm({
  prefill,
  needsEmail,
  fallbackCountry,
  countryLocked,
  onCountryChange,
  busy,
  onSubmit,
}: Props) {
  const { t } = useTranslation()
  const [values, setValues] = useState<BillingDetailsValues>(() => ({
    firstName: prefill?.firstName ?? '',
    lastName: prefill?.lastName ?? '',
    phone: prefill?.phone ?? '',
    // Never guessed: the one the customer chose, or the one on record.
    country: fallbackCountry,
    city: prefill?.city ?? '',
    zip: prefill?.zip ?? '',
    address: prefill?.address ?? '',
    email: needsEmail ? '' : undefined,
  }))

  const set = (key: keyof BillingDetailsValues) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }))
  const phoneOk = values.phone.replace(/\D/g, '').length >= PHONE_MIN_DIGITS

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
        if (!phoneOk || !values.country) return
        onSubmit({
          ...values,
          firstName: values.firstName.trim(),
          lastName: values.lastName.trim(),
          phone: values.phone.trim(),
          city: values.city.trim(),
          zip: values.zip.trim(),
          address: values.address.trim(),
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
      {field('phone', t('pay.mobile'), {
        type: 'tel',
        dir: 'ltr',
        autoComplete: 'tel',
        maxLength: 30,
        pattern: '.*\\d.*',
      })}
      <label className="block">
        <span className="sentra-label">{t('pay.country')}</span>
        <CountrySelect
          value={values.country}
          onChange={(country) => {
            setValues((current) => ({ ...current, country }))
            onCountryChange?.(country)
          }}
          label={t('pay.country')}
          placeholder={t('pricing.chooseCountry')}
          disabled={countryLocked}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        {field('city', t('pay.city'), { autoComplete: 'address-level2', maxLength: 30 })}
        {field('zip', t('pay.zip'), { autoComplete: 'postal-code', dir: 'ltr', maxLength: 10 })}
      </div>
      {field('address', t('pay.address'), { autoComplete: 'street-address', maxLength: 60 })}
      <p className="text-xs text-sentra-muted">{t('pay.billingNote')}</p>
      <button type="submit" disabled={busy} className="sentra-btn-primary h-12 w-full">
        {t('pay.toCard')}
      </button>
    </form>
  )
}
