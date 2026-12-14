import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LogOut, User } from 'lucide-react'
import {
  BillingError,
  fetchBillingStatus,
  fetchProfile,
  type BillingStatus,
  type Profile,
} from '../api/billing'
import { setBillingAuth, useBillingAuth } from '../hooks/useBillingAuth'
import { Sheet } from './Sheet'
import { SignIn } from './SignIn'

/** The account corner of the header: sign in, or the profile of who is signed in. */
export function AccountButton({ lang }: { lang: string }) {
  const { t } = useTranslation()
  const auth = useBillingAuth()
  const [open, setOpen] = useState(false)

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
  const { t } = useTranslation()
  const [profile, setProfile] = useState<Profile | null>(null)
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

  return (
    <div className="space-y-4">
      {profile && (
        <div>
          {profile.displayName && (
            <p className="text-lg font-semibold">{profile.displayName}</p>
          )}
          {[profile.phone, profile.email].filter(Boolean).map((value) => (
            <p key={value} className="text-sm text-sentra-muted">
              <span dir="ltr">{value}</span>
            </p>
          ))}
        </div>
      )}

      <div className="rounded-2xl border border-sentra-line bg-sentra-panel p-4">
        <p className="text-sm text-sentra-muted">{t('pay.myPackage')}</p>
        <p className="font-semibold">
          {!status
            ? t('pricing.loading')
            : current
              ? current.package.name
              : t('pay.noPackage')}
        </p>
        {current?.currentPeriodEnd && (
          <p className="text-sm text-sentra-muted">
            {t('pay.until', {
              date: new Date(current.currentPeriodEnd).toLocaleDateString(lang),
            })}
          </p>
        )}
      </div>

      {status && !current && (
        <a href={`/${lang}/packages`} className="sentra-btn-primary w-full">
          {t('pay.seePackages')}
        </a>
      )}

      <button
        type="button"
        onClick={onSignOut}
        className="flex w-full cursor-pointer items-center justify-center gap-2 py-2 text-sm text-sentra-muted"
      >
        <LogOut className="size-4" />
        {t('pay.signOut')}
      </button>
    </div>
  )
}
