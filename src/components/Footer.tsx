import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Mail, MapPin, Phone } from 'lucide-react'
import { useLangPath } from '../hooks/useLangPath'
import { BRAND_NAME } from '../constants/brand'
import {
  COMPANY_NAME,
  COMPANY_NUMBER,
  COMPANY_OFFICE_ADDRESS,
  COMPANY_REGISTERED_OFFICE,
  SUPPORT_EMAIL,
  SUPPORT_PHONE,
  SUPPORT_PHONE_HREF,
} from '../constants/support'

export function Footer() {
  const { t } = useTranslation()
  const home = useLangPath('/')
  const privacy = useLangPath('/privacy-policy')
  const terms = useLangPath('/terms')
  const cancelTransaction = useLangPath('/cancel-transaction')
  const accessibility = useLangPath('/accessibility')
  const partners = useLangPath('/partners')

  // Account deletion (/delete-account) is linked from the privacy policy and
  // the app, not the footer; site rules are part of the terms.
  const links = [
    { to: partners, label: t('footer.partners') },
    { to: privacy, label: t('footer.privacy') },
    { to: terms, label: t('footer.terms') },
    { to: cancelTransaction, label: t('footer.cancel') },
    { to: accessibility, label: t('footer.accessibility') },
  ]

  const contactClass =
    'inline-flex items-center gap-2 text-sentra-gray transition hover:text-white'

  return (
    <footer className="bg-[#030712]">
      <div className="mx-auto flex max-w-[1240px] flex-col items-center justify-between gap-6 px-5 py-[50px] text-center">
        <Link to={home} className="inline-block">
          <img
            src="/assets/logo-wide.png"
            alt={BRAND_NAME}
            width={200}
            height={27}
            className="h-auto w-[200px]"
          />
        </Link>

        <nav className="flex flex-wrap items-center justify-center gap-x-[50px] gap-y-3">
          {links.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="text-base font-normal text-sentra-gray transition hover:text-white"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        {/* Contact and legal identity: payment processors require them on every page. */}
        <ul className="flex flex-wrap items-center justify-center gap-x-8 gap-y-2 text-sm">
          <li>
            <a href={SUPPORT_PHONE_HREF} className={contactClass} aria-label={t('footer.phone')}>
              <Phone className="size-4" aria-hidden />
              <span dir="ltr">{SUPPORT_PHONE}</span>
            </a>
          </li>
          <li>
            <a href={`mailto:${SUPPORT_EMAIL}`} className={contactClass} aria-label={t('footer.email')}>
              <Mail className="size-4" aria-hidden />
              <span dir="ltr">{SUPPORT_EMAIL}</span>
            </a>
          </li>
          <li className="inline-flex items-center gap-2 text-sentra-gray">
            <MapPin className="size-4 shrink-0" aria-hidden />
            <span>
              {t('footer.officeAddress')}:{' '}
              <span dir="ltr">{COMPANY_OFFICE_ADDRESS}</span>
            </span>
          </li>
        </ul>

        <p className="max-w-lg text-sm leading-relaxed text-sentra-gray md:text-base">
          {t('footer.tagline')}
        </p>

        <div className="space-y-1 text-xs leading-relaxed text-[#5f6672]">
          <p>{t('footer.copyright', { company: COMPANY_NAME, year: new Date().getFullYear() })}</p>
          <p>{t('footer.registered', { number: COMPANY_NUMBER })}</p>
          <p>
            {t('footer.registeredOffice')}:{' '}
            <span dir="ltr">{COMPANY_REGISTERED_OFFICE}</span>
          </p>
        </div>
      </div>
    </footer>
  )
}
