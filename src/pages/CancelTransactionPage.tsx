import { useMemo, useState, type FormEvent } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { PhoneInput } from 'react-international-phone'
import { isValidPhoneNumber } from 'libphonenumber-js'
import 'react-international-phone/style.css'
import { submitMarketingLead } from '../api/leads'
import { LANG_DEFAULT_COUNTRY } from '../constants/phone'
import { useLangPath } from '../hooks/useLangPath'
import { useScrollOnEnter } from '../hooks/useScrollOnEnter'
import {
  COMPANY_OFFICE_ADDRESS,
  SUPPORT_EMAIL,
  SUPPORT_PHONE,
  SUPPORT_PHONE_HREF,
} from '../constants/support'
import { isValidEmail, phoneToWhatsAppDigits } from '../utils/validation'

/** Kept in English so staff can tell cancellations apart from regular leads. */
const CANCELLATION_SUBJECT = 'Transaction cancellation request (marketing site)'
const CANCELLATION_MESSAGE_PREFIX = '[Cancellation request]'

type FieldErrors = {
  name?: string
  email?: string
  phone?: string
  details?: string
}

const linkClass = 'text-sentra-blue underline underline-offset-2'
const inputClass =
  'w-full rounded-xl border bg-sentra-bg px-4 py-3.5 text-base text-white outline-none placeholder:text-sentra-muted/70 focus:border-sentra-blue sm:py-3 sm:text-sm'

function borderFor(error?: string) {
  return error ? 'border-red-400/70' : 'border-white/10'
}

/**
 * Cancellation of a transaction made on the site, as consumer-protection law
 * and payment processors require. Requests reach the support desk through
 * the marketing lead endpoint, marked as cancellations.
 */
export function CancelTransactionPage() {
  const { t, i18n } = useTranslation()
  const home = useLangPath('/')
  const termsCancellation = `${useLangPath('/terms')}#cancellation`
  const privacyPath = useLangPath('/privacy-policy')
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [phone, setPhone] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})
  useScrollOnEnter(true)

  const defaultCountry = useMemo(() => {
    const lang = (i18n.language || 'en').slice(0, 2)
    return LANG_DEFAULT_COUNTRY[lang] ?? 'il'
  }, [i18n.language])

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    const name = String(data.get('name') ?? '').trim()
    const email = String(data.get('email') ?? '').trim()
    const details = String(data.get('details') ?? '').trim()

    const nextErrors: FieldErrors = {}
    if (!name) nextErrors.name = t('cancel.nameRequired')
    if (!isValidEmail(email)) nextErrors.email = t('contact.invalidEmail')
    if (!phone || !isValidPhoneNumber(phone)) nextErrors.phone = t('contact.invalidPhone')
    if (!details) nextErrors.details = t('cancel.detailsRequired')
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      setStatus('idle')
      return
    }

    setStatus('sending')
    try {
      await submitMarketingLead({
        name,
        email,
        phone: phoneToWhatsAppDigits(phone),
        message: `${CANCELLATION_MESSAGE_PREFIX}\n${details}`,
        language: (i18n.language || 'en').slice(0, 2),
        subject: CANCELLATION_SUBJECT,
      })
      setStatus('sent')
      setPhone('')
      setErrors({})
      form.reset()
    } catch {
      setStatus('error')
    }
  }

  const clearError = (field: keyof FieldErrors) =>
    setErrors((prev) => ({ ...prev, [field]: undefined }))

  return (
    <article className="mx-auto max-w-3xl px-5 py-16 md:py-24">
      <p className="mb-3 text-xs font-bold tracking-[0.2em] text-sentra-blue-soft">
        {t('legal.eyebrow')}
      </p>
      <h1 className="text-4xl font-extrabold tracking-[-0.03em]">{t('cancel.title')}</h1>
      <div className="mt-4 space-y-3 text-lg leading-relaxed text-sentra-muted">
        <p>{t('cancel.lede')}</p>
        <p>
          <Trans
            i18nKey="cancel.otherWays"
            values={{ email: SUPPORT_EMAIL, phone: SUPPORT_PHONE, officeAddress: COMPANY_OFFICE_ADDRESS }}
            components={{
              mail: <a href={`mailto:${SUPPORT_EMAIL}`} dir="ltr" className={linkClass} />,
              tel: <a href={SUPPORT_PHONE_HREF} dir="ltr" className={linkClass} />,
              ltr: <span dir="ltr" />,
            }}
          />
        </p>
        <p>
          <Trans
            i18nKey="cancel.termsNote"
            components={{ terms: <Link to={termsCancellation} className={linkClass} /> }}
          />
        </p>
      </div>

      <form
        onSubmit={onSubmit}
        className="sentra-card mt-8 space-y-4 overflow-visible p-4 sm:p-6 md:p-8"
        aria-label={t('cancel.formTitle')}
        noValidate
      >
        <h2 className="text-xl font-bold text-white">{t('cancel.formTitle')}</h2>

        <div className="grid gap-3 sm:gap-4 md:grid-cols-2">
          <div>
            <input
              required
              name="name"
              autoComplete="name"
              placeholder={t('cancel.name')}
              aria-invalid={Boolean(errors.name)}
              onChange={() => clearError('name')}
              className={`${inputClass} ${borderFor(errors.name)}`}
            />
            {errors.name && <p className="mt-1.5 text-xs text-red-400">{errors.name}</p>}
          </div>
          <div>
            <input
              required
              type="email"
              name="email"
              autoComplete="email"
              placeholder={t('cancel.email')}
              aria-invalid={Boolean(errors.email)}
              onChange={() => clearError('email')}
              className={`${inputClass} ${borderFor(errors.email)}`}
            />
            {errors.email && <p className="mt-1.5 text-xs text-red-400">{errors.email}</p>}
          </div>
        </div>

        <div className="relative z-20">
          <PhoneInput
            defaultCountry={defaultCountry}
            value={phone}
            onChange={(value) => {
              setPhone(value)
              clearError('phone')
            }}
            placeholder={t('cancel.phone')}
            className={`sentra-phone ${errors.phone ? 'sentra-phone--error' : ''}`}
            inputProps={{
              name: 'phone',
              required: true,
              autoComplete: 'tel',
              'aria-invalid': Boolean(errors.phone),
            }}
          />
          {errors.phone && <p className="mt-1.5 text-xs text-red-400">{errors.phone}</p>}
        </div>

        <div>
          <textarea
            required
            name="details"
            rows={4}
            placeholder={t('cancel.details')}
            aria-invalid={Boolean(errors.details)}
            onChange={() => clearError('details')}
            className={`${inputClass} ${borderFor(errors.details)}`}
          />
          {errors.details && <p className="mt-1.5 text-xs text-red-400">{errors.details}</p>}
        </div>

        <p className="text-sm text-sentra-muted">
          <Trans
            i18nKey="cancel.privacyNote"
            components={{ privacy: <Link to={privacyPath} className={linkClass} /> }}
          />
        </p>

        <button
          type="submit"
          disabled={status === 'sending'}
          className="sentra-btn-primary w-full transition hover:scale-[1.01] disabled:opacity-60"
        >
          {status === 'sending' ? t('contact.sending') : t('cancel.send')}
        </button>
        {status === 'sent' && (
          <p className="text-center text-sm text-[#42e6ad]" role="status">
            {t('cancel.sent')}
          </p>
        )}
        {status === 'error' && (
          <p className="text-center text-sm text-red-400" role="alert">
            {t('cancel.error')}
          </p>
        )}
      </form>

      <Link to={home} className="sentra-btn-ghost mt-8 inline-flex">
        {t('legal.back')}
      </Link>
    </article>
  )
}
