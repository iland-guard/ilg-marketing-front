import { useState, type FormEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { PhoneInput } from 'react-international-phone'
import { isValidPhoneNumber } from 'libphonenumber-js'
import 'react-international-phone/style.css'
import { submitMarketingLead } from '../api/leads'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { useLangPath } from '../hooks/useLangPath'
import { useScrollOnEnter } from '../hooks/useScrollOnEnter'
import { isValidEmail, phoneToWhatsAppDigits } from '../utils/validation'
import { LANG_DEFAULT_COUNTRY } from '../constants/phone'
import { BRAND_NAME } from '../constants/brand'

const COMMISSION_RATE = 0.2
/** Smallest and largest monthly packages (USD): the range of the earnings estimate. */
const PLAN_PRICE_RANGE_USD = [47, 140]

const inputClass =
  'w-full rounded-xl border bg-sentra-bg px-4 py-3.5 text-base text-white outline-none placeholder:text-sentra-muted/70 focus:border-sentra-blue'
const titleClass = 'mb-5 text-2xl font-extrabold tracking-[-0.03em] md:text-4xl'

const formatUsd = (amount: number) => `$${Math.round(amount).toLocaleString('en-US')}`

export function PartnersPage() {
  const [customers, setCustomers] = useState(100)
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>(
    'idle',
  )
  const [phone, setPhone] = useState('')
  const [errors, setErrors] = useState<{ name?: string; email?: string; phone?: string }>({})
  const { t, i18n } = useTranslation()
  const { search } = useLocation()
  const { lang = 'en' } = useParams()
  useScrollOnEnter(true)
  const home = useLangPath('/')
  const privacyPath = useLangPath('/privacy-policy')
  const monthly = PLAN_PRICE_RANGE_USD.map((price) => customers * price * COMMISSION_RATE)
  // Each amount is isolated as LTR so the range reads in order in Hebrew too.
  const formatRange = ([from, upTo]: number[]) => (
    <>
      <bdi dir="ltr">{formatUsd(from)}</bdi> {t('partners.rangeTo')}{' '}
      <bdi dir="ltr">{formatUsd(upTo)}</bdi>
    </>
  )
  const steps = t('partners.steps', { returnObjects: true }) as Array<{
    title: string
    text: string
  }>

  // From the address: on a direct load i18n is still English on the first render.
  const defaultCountry = LANG_DEFAULT_COUNTRY[lang] ?? 'us'

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    const email = String(data.get('email') ?? '').trim()

    const nextErrors: { name?: string; email?: string; phone?: string } = {}
    if (!name) {
      nextErrors.name = t('cancel.nameRequired')
    }
    if (!isValidEmail(email)) {
      nextErrors.email = t('contact.invalidEmail')
    }
    if (!phone || !isValidPhoneNumber(phone)) {
      nextErrors.phone = t('contact.invalidPhone')
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      setStatus('idle')
      return
    }

    // Only the campaign parameters: staff see just the first 500 characters of a message.
    const campaign = [...new URLSearchParams(search)]
      .filter(([key]) => key.startsWith('utm_'))
      .map(([key, value]) => `${key}=${value}`)
      .join('&')

    setStatus('sending')
    try {
      await submitMarketingLead({
        name,
        email,
        phone: phoneToWhatsAppDigits(phone),
        subject: 'ליד שותפים',
        message: `בקשת הצטרפות לתוכנית השותפים${campaign ? `\nמקור: ${campaign}` : ''}`,
        language: (i18n.language || 'en').slice(0, 2),
      })
      setStatus('sent')
    } catch {
      setStatus('error')
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between border-b border-[#102039] px-4 py-3">
        <Link to={home}>
          <img src="/assets/logo-wide.png" alt={BRAND_NAME} className="w-[130px] md:w-[180px]" />
        </Link>
        <LanguageSwitcher />
      </div>

      <section className="px-4 py-8 md:py-14">
        <div className="mx-auto grid max-w-[1080px] items-center gap-8 text-center lg:grid-cols-2 lg:text-start">
          <div>
            <h1 className="text-3xl font-extrabold tracking-[-0.03em] md:text-5xl">
              {t('partners.title')}
            </h1>
            <div className="my-5">
              <p className="bg-gradient-to-b from-[#06b1f4] to-[#0459e0] bg-clip-text text-8xl font-black leading-none text-transparent">
                20%
              </p>
              <p className="font-bold tracking-[0.18em] text-sentra-blue-soft">
                {t('partners.commission')}
              </p>
            </div>
            <a href="#join" className="sentra-btn-primary">
              {t('partners.cta')}
            </a>
            <p className="mt-3 text-sm text-sentra-muted">{t('partners.noFees')}</p>
          </div>

          <div>
            <h2 className={titleClass}>{t('partners.calculatorTitle')}</h2>
            <div className="sentra-card p-5 text-start">
              <label className="flex justify-between gap-3 text-sm text-sentra-muted">
                {t('partners.customers')}
                <b className="text-xl text-white">{customers.toLocaleString('en-US')}</b>
              </label>
              <input
                type="range"
                min={0}
                max={1000}
                step={10}
                value={customers}
                aria-label={t('partners.customers')}
                onChange={(e) => setCustomers(Number(e.target.value))}
                className="my-2 w-full accent-sentra-blue"
              />
              <div className="mb-4 flex justify-between text-xs text-sentra-gray">
                <span>0</span>
                <span>500</span>
                <span>1,000</span>
              </div>

              <div className="mt-5 border-t border-white/10 pt-4 text-center">
                <p className="text-sm text-sentra-muted">{t('partners.monthly')}</p>
                <p className="text-3xl font-black text-[#42e6ad]">
                  {formatRange(monthly)}
                </p>
                <p className="mt-3 text-base text-sentra-muted">
                  {t('partners.upTo')}{' '}
                  <bdi dir="ltr" className="font-bold text-white">
                    {formatUsd(monthly[1] * 12)}
                  </bdi>{' '}
                  {t('partners.perYear')}
                </p>
                <p className="mt-3 text-xs text-sentra-gray">{t('partners.disclaimer')}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="join" className="bg-sentra-panel px-4 py-10 md:py-16">
        <div className="mx-auto max-w-[520px]">
          <h2 className={`${titleClass} text-center`}>{t('partners.formTitle')}</h2>
          {status === 'sent' ? (
            <p className="text-center text-[#42e6ad]">{t('contact.thanks')}</p>
          ) : (
            <form onSubmit={onSubmit} className="space-y-3" noValidate>
              <div>
                <input
                  required
                  name="name"
                  autoComplete="name"
                  placeholder={t('partners.fullName')}
                  aria-invalid={Boolean(errors.name)}
                  onChange={() => setErrors((prev) => ({ ...prev, name: undefined }))}
                  className={`${inputClass} ${errors.name ? 'border-red-400/70' : 'border-white/10'}`}
                />
                {errors.name && (
                  <p className="mt-1.5 text-xs text-red-400">{errors.name}</p>
                )}
              </div>
              <div className="relative z-20">
                <PhoneInput
                  defaultCountry={defaultCountry}
                  value={phone}
                  onChange={(value) => {
                    setPhone(value)
                    setErrors((prev) => ({ ...prev, phone: undefined }))
                  }}
                  placeholder={t('partners.phone')}
                  className={`sentra-phone ${errors.phone ? 'sentra-phone--error' : ''}`}
                  inputProps={{
                    name: 'phone',
                    required: true,
                    autoComplete: 'tel',
                    'aria-invalid': Boolean(errors.phone),
                  }}
                />
                {errors.phone && (
                  <p className="mt-1.5 text-xs text-red-400">{errors.phone}</p>
                )}
              </div>
              <div>
                <input
                  required
                  type="email"
                  name="email"
                  autoComplete="email"
                  placeholder={t('partners.email')}
                  aria-invalid={Boolean(errors.email)}
                  onChange={() => setErrors((prev) => ({ ...prev, email: undefined }))}
                  className={`${inputClass} ${errors.email ? 'border-red-400/70' : 'border-white/10'}`}
                />
                {errors.email && (
                  <p className="mt-1.5 text-xs text-red-400">{errors.email}</p>
                )}
              </div>
              <button
                type="submit"
                disabled={status === 'sending'}
                className="sentra-btn-primary w-full disabled:opacity-60"
              >
                {status === 'sending' ? t('contact.sending') : t('partners.submit')}
              </button>
              <p className="text-center text-xs text-sentra-muted">
                {t('partners.consent')}{' '}
                <Link
                  to={privacyPath}
                  target="_blank"
                  className="text-sentra-blue underline underline-offset-2">
                  {t('contact.privacyLink')}
                </Link>
              </p>
              {status === 'error' && (
                <p className="text-center text-sm text-red-400">{t('contact.error')}</p>
              )}
            </form>
          )}
        </div>
      </section>

      <section className="px-4 py-10 md:py-16">
        <div className="mx-auto max-w-[520px] text-center">
          <h2 className={titleClass}>{t('partners.aboutTitle')}</h2>
          <img
            src="/assets/whatsapp-alert.png"
            alt={t('hero.alertAlt')}
            loading="lazy"
            className="mb-4 w-full rounded-2xl"
          />
          <p className="mb-6 text-sentra-muted">{t('partners.aboutText')}</p>
          <ul className="space-y-2 text-start text-sentra-muted">
            {Array.isArray(steps) &&
              steps.map((step) => (
                <li key={step.title}>
                  <b className="text-white">{step.title}</b> – {step.text}
                </li>
              ))}
          </ul>
        </div>
      </section>

      <div className="sticky bottom-0 z-50 border-t border-white/10 bg-sentra-bg/95 px-4 py-3 md:hidden">
        <a href="#join" className="sentra-btn-primary w-full">
          {t('partners.cta')}
        </a>
      </div>
    </div>
  )
}
