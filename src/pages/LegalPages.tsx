import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useLangPath } from '../hooks/useLangPath'
import { useScrollOnEnter } from '../hooks/useScrollOnEnter'
import {
  AFFILIATE_IDNO,
  AFFILIATE_LEGAL_ADDRESS,
  AFFILIATE_NAME,
  COMPANY_NAME,
  COMPANY_NUMBER,
  COMPANY_OFFICE_ADDRESS,
  COMPANY_REGISTERED_OFFICE,
  SUPPORT_PHONE,
} from '../constants/support'
import {
  CANCELLATION_FEE_MAX_ILS,
  CANCELLATION_FEE_PERCENT,
  PAYMENT_PROCESSOR,
} from '../constants/billing'

type Section = {
  /** Anchor for deep links, e.g. /terms#cancellation. */
  id?: string
  title: string
  paragraphs?: string[]
  items?: string[]
  /** Paragraphs rendered after the list. */
  after?: string[]
  subsections?: Section[]
}

/** Left-to-right isolate: keeps Latin addresses and phone numbers in order inside RTL text. */
function ltr(value: string): string {
  return `⁦${value}⁩`
}

/** Replaces {{name}} placeholders; unknown names are left as they are. */
function fillVars(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (match, name: string) => vars[name] ?? match)
}

function useLegalVars(): Record<string, string> {
  const { t } = useTranslation()
  return {
    company: ltr(`${COMPANY_NAME}, ${COMPANY_REGISTERED_OFFICE}`),
    email: ltr(t('legal.contactEmail')),
    phone: ltr(SUPPORT_PHONE),
    companyName: ltr(COMPANY_NAME),
    companyNumber: COMPANY_NUMBER,
    registeredOffice: ltr(COMPANY_REGISTERED_OFFICE),
    officeAddress: ltr(COMPANY_OFFICE_ADDRESS),
    affiliateName: ltr(AFFILIATE_NAME),
    affiliateIdno: AFFILIATE_IDNO,
    affiliateAddress: ltr(AFFILIATE_LEGAL_ADDRESS),
    paymentProcessor: PAYMENT_PROCESSOR,
    cancellationFeePercent: String(CANCELLATION_FEE_PERCENT),
    cancellationFeeMaxIls: String(CANCELLATION_FEE_MAX_ILS),
  }
}

function SectionBody({
  section,
  vars,
  level,
}: {
  section: Section
  vars: Record<string, string>
  level: 2 | 3
}) {
  const Heading = level === 2 ? 'h2' : 'h3'
  const headingClass =
    level === 2 ? 'text-xl font-bold text-white' : 'text-lg font-semibold text-white'

  return (
    <div id={section.id} className="space-y-3 pt-4">
      <Heading className={headingClass}>{section.title}</Heading>
      {section.paragraphs?.map((p, i) => (
        <p key={`p-${i}`}>{fillVars(p, vars)}</p>
      ))}
      {section.items && (
        <ul className="list-disc space-y-2 ps-6">
          {section.items.map((item, i) => (
            <li key={`li-${i}`}>{fillVars(item, vars)}</li>
          ))}
        </ul>
      )}
      {section.after?.map((p, i) => (
        <p key={`after-${i}`}>{fillVars(p, vars)}</p>
      ))}
      {section.subsections?.map((sub) => (
        <SectionBody key={sub.title} section={sub} vars={vars} level={3} />
      ))}
    </div>
  )
}

function LegalShell({
  title,
  intro,
  lastUpdated,
  sections,
}: {
  title: string
  intro: string
  lastUpdated: string
  sections: Section[]
}) {
  const { t } = useTranslation()
  const home = useLangPath('/')
  const vars = useLegalVars()
  useScrollOnEnter(true)

  return (
    <section className="mx-auto max-w-3xl px-5 py-16 md:py-24">
      <p className="mb-3 text-xs font-bold tracking-[0.2em] text-sentra-blue-soft">
        {t('legal.eyebrow')}
      </p>
      <h1 className="text-4xl font-extrabold tracking-[-0.03em]">{title}</h1>
      <p className="mt-2 text-sm text-sentra-gray">{lastUpdated}</p>
      <div className="mt-6 space-y-4 leading-relaxed text-sentra-muted">
        <p>{fillVars(intro, vars)}</p>
        {sections.map((section) => (
          <SectionBody key={section.title} section={section} vars={vars} level={2} />
        ))}
      </div>
      <Link to={home} className="sentra-btn-ghost mt-8 inline-flex">
        {t('legal.back')}
      </Link>
    </section>
  )
}

function useLegalSections(key: 'terms' | 'recurringTerms') {
  const { t, i18n } = useTranslation()
  const raw = i18n.t(`${key}.sections`, { returnObjects: true }) as
    | Section[]
    | string
  return {
    title: t(`${key}.title`),
    intro: t(`${key}.intro`),
    lastUpdated: t(`${key}.lastUpdated`),
    sections: Array.isArray(raw) ? raw : [],
  }
}

export function TermsPage() {
  const data = useLegalSections('terms')
  return <LegalShell {...data} />
}

/** The terms of the recurring charge: a page apart from the general terms, linked from the payment page. */
export function RecurringTermsPage() {
  const data = useLegalSections('recurringTerms')
  return <LegalShell {...data} />
}

export function AccessibilityPage() {
  const { t } = useTranslation()
  const home = useLangPath('/')
  const vars = useLegalVars()

  return (
    <section className="mx-auto max-w-3xl px-5 py-16 md:py-24">
      <p className="mb-3 text-xs font-bold tracking-[0.2em] text-sentra-blue-soft">
        {t('legal.eyebrow')}
      </p>
      <h1 className="text-4xl font-extrabold tracking-[-0.03em]">
        {t('accessibility.title')}
      </h1>
      <p className="mt-2 text-sm text-sentra-gray">{t('legal.lastUpdated')}</p>
      <p className="mt-6 leading-relaxed text-sentra-muted">
        {fillVars(t('accessibility.body'), vars)}
      </p>
      <Link to={home} className="sentra-btn-ghost mt-8 inline-flex">
        {t('legal.back')}
      </Link>
    </section>
  )
}
