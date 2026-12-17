import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { COUNTRY_CODES } from '../constants/countries'

type Props = {
  value: string
  onChange: (country: string) => void
  label: string
  placeholder: string
  disabled?: boolean
}

/** The countries by name in the page language; an empty value means no country was chosen yet. */
export function CountrySelect({ value, onChange, label, placeholder, disabled }: Props) {
  const { i18n } = useTranslation()
  const countries = useMemo(() => {
    const names = new Intl.DisplayNames([i18n.language], { type: 'region' })
    return COUNTRY_CODES.map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) =>
      a.name.localeCompare(b.name, i18n.language),
    )
  }, [i18n.language])

  return (
    <select
      required
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className="sentra-field"
    >
      <option value="" disabled>
        {placeholder}
      </option>
      {countries.map((country) => (
        <option key={country.code} value={country.code}>
          {country.name}
        </option>
      ))}
    </select>
  )
}
