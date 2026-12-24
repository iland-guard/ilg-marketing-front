import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { COUNTRY_CODES } from '../constants/countries'

type Props = {
  value: string
  onChange: (country: string) => void
  label: string
  placeholder: string
  disabled?: boolean
}

/** The two markets of the product come first; the rest follow by name. */
const PINNED_CODES: string[] = ['IL', 'US']

type CountryOption = { code: string; name: string }

/** The countries by name in the page language, with a search box; an empty value means no country was chosen yet. */
export function CountrySelect({ value, onChange, label, placeholder, disabled }: Props) {
  const { i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const root = useRef<HTMLDivElement>(null)

  const { pinned, others } = useMemo(() => {
    const names = new Intl.DisplayNames([i18n.language], { type: 'region' })
    const all: CountryOption[] = COUNTRY_CODES.map((code) => ({ code, name: names.of(code) ?? code }))
    return {
      pinned: all.filter((country) => PINNED_CODES.includes(country.code)),
      others: all
        .filter((country) => !PINNED_CODES.includes(country.code))
        .sort((a, b) => a.name.localeCompare(b.name, i18n.language)),
    }
  }, [i18n.language])

  const needle = query.trim().toLowerCase()
  const matches = (country: CountryOption) =>
    !needle || country.name.toLowerCase().includes(needle) || country.code.toLowerCase() === needle
  const shownPinned = pinned.filter(matches)
  const shownOthers = others.filter(matches)
  const selected = [...pinned, ...others].find((country) => country.code === value)

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent | TouchEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('touchstart', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('touchstart', close)
    }
  }, [open])

  const choose = (code: string) => {
    onChange(code)
    setOpen(false)
    setQuery('')
  }

  const option = (country: CountryOption) => (
    <li key={country.code} role="option" aria-selected={country.code === value}>
      <button
        type="button"
        onClick={() => choose(country.code)}
        className={`w-full cursor-pointer px-4 py-2.5 text-start text-sm hover:bg-white/10 ${
          country.code === value ? 'font-semibold text-sentra-blue-2' : ''
        }`}
      >
        {country.name}
      </button>
    </li>
  )

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false)
      }}
    >
      {/* The native check of the surrounding form: no country, no submit. */}
      <input
        tabIndex={-1}
        aria-hidden="true"
        required
        value={value}
        onChange={() => undefined}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      />
      <button
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        className="sentra-field flex w-full cursor-pointer items-center justify-between gap-2 text-start disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className={selected ? '' : 'text-sentra-muted'}>{selected?.name ?? placeholder}</span>
        <span aria-hidden="true" className="text-sentra-muted">
          ▾
        </span>
      </button>
      {open && (
        <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-xl border border-sentra-line bg-sentra-panel shadow-xl">
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              const first = shownPinned[0] ?? shownOthers[0]
              if (first) choose(first.code)
            }}
            aria-label={placeholder}
            placeholder={placeholder}
            className="sentra-field w-full rounded-none border-0 border-b border-sentra-line"
          />
          <ul role="listbox" className="max-h-64 overflow-y-auto">
            {shownPinned.map(option)}
            {shownPinned.length > 0 && shownOthers.length > 0 && (
              <li aria-hidden="true" className="mx-4 border-t border-sentra-line" />
            )}
            {shownOthers.map(option)}
          </ul>
        </div>
      )}
    </div>
  )
}
