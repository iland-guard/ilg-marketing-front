import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, User } from 'lucide-react'
import {
  BillingError,
  fetchBillingStatus,
  endBillingSession,
  fetchProfile,
  readBillingProfile,
  type BillingStatus,
  type Profile,
} from '../api/billing'
import { setBillingAuth, useBillingAuth } from '../hooks/useBillingAuth'
import { Sheet } from './Sheet'
import { SignIn } from './SignIn'

const SUPPORT_LINK = 'mailto:support@sentraai.ai'
const ROW =
  'flex w-full cursor-pointer items-center justify-between border-b border-[#243250] py-3.5 text-sm last:border-0'

/** The account corner of the header: sign in, or the profile of who is signed in. */
export function AccountButton({ lang }: { lang: string }) {
  const { t } = useTranslation()
  const auth = useBillingAuth()
  const [open, setOpen] = useState(false)

  // The purchase screens send people here to manage the subscription.
  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener('sentra:open-account', show)
    return () => window.removeEventListener('sentra:open-account', show)
  }, [])

  return (
    <>
      <button
        type="button"
        aria-label={t(auth ? 'pay.profile' : 'pay.signIn')}
        onClick={() => setOpen(true)}
        className="relative inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border border-white/20 px-3 py-2 text-xs text-white xl:text-sm"
      >
        <User className="size-5" />
        {!auth && t('pay.signIn')}
        {auth && (
          <span
            className="absolute -top-1 -right-1 size-2.5 rounded-full bg-green-400"
            aria-hidden
          />
        )}
      </button>

      {open && (
        <Sheet
          title={t(auth ? 'pay.profile' : 'pay.signIn')}
          closeLabel={t('pay.close')}
          onClose={() => setOpen(false)}
        >
          {auth ? (
            <ProfileDetails
              key={auth}
              auth={auth}
              lang={lang}
              onSignOut={() => {
                void endBillingSession(auth)
                setBillingAuth(null)
                setOpen(false)
              }}
            />
          ) : (
            <SignIn
              onSignedIn={(value) => {
                setBillingAuth(value)
                setOpen(false)
              }}
            />
          )}
        </Sheet>
      )}
    </>
  )
}

function ProfileDetails({
  auth,
  lang,
  onSignOut,
}: {
  auth: string
  lang: string
  onSignOut: () => void
}) {
  const { t, i18n } = useTranslation()
  // The session brings the name and contact; a full sign-in's own profile read replaces them when it works.
  const [profile, setProfile] = useState<Profile | null>(readBillingProfile)
  const [status, setStatus] = useState<BillingStatus | null>(null)

  useEffect(() => {
    // Signed in through the app there is no profile to read, only the package.
    fetchProfile(auth).then(setProfile, () => undefined)
    fetchBillingStatus(auth).then(setStatus, (cause) => {
      if (cause instanceof BillingError && cause.status === 401) {
        setBillingAuth(null)
      }
    })
  }, [auth])

  const current = status?.current
  const initials = (profile?.displayName ?? '')
    .split(/\s+/)
    .map((word) => word.match(/\p{L}/u)?.[0] ?? '')
    .join('')
    .slice(0, 2)
  const Chevron = i18n.dir() === 'rtl' ? ChevronLeft : ChevronRight

  return (
    <div>
      {profile && (
        <div className="mb-4 flex items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-sentra-blue font-bold">
            {initials || <User className="size-5" />}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-semibold">
              {profile.displayName}
            </span>
            <span className="block truncate text-xs text-sentra-muted">
              <span dir="ltr">{profile.phone || profile.email}</span>
            </span>
          </span>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#151f35] p-3.5">
        <span>
          <span className="block font-semibold">
            {!status
              ? t('pricing.loading')
              : current
                ? current.package.name
                : t('pay.noPackage')}
          </span>
          {current?.currentPeriodEnd && (
            <span className="block text-xs text-sentra-muted">
              {t('pay.until', {
                date: new Date(current.currentPeriodEnd).toLocaleDateString(
                  lang,
                ),
              })}
            </span>
          )}
        </span>
        {current && (
          <span className="rounded-full bg-green-400/15 px-2.5 py-1 text-xs font-semibold text-green-400">
            {t('pay.activeBadge')}
          </span>
        )}
      </div>

      <nav className="mt-2">
        <a href={`/${lang}/packages`} className={ROW}>
          {t('pay.packages')}
          <Chevron className="size-4 text-sentra-muted" />
        </a>
        <a href={SUPPORT_LINK} className={ROW}>
          {t('pay.help')}
          <Chevron className="size-4 text-sentra-muted" />
        </a>
        <button type="button" onClick={onSignOut} className={`${ROW} text-red-400`}>
          {t('pay.signOut')}
          <Chevron className="size-4" />
        </button>
      </nav>
    </div>
  )
}
