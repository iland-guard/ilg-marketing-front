import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ACCOUNT_CHOICE_REQUIRED,
  BillingError,
  sendEmailCode,
  sendPhoneCode,
  signInWithPassword,
  verifyEmailCode,
  verifyPhoneCode,
} from '../api/billing'

const CODE_LENGTH = 8

const INPUT = 'sentra-field'

/** "050-123-4567" is an Israeli number; "+..." is taken as written. */
function toE164(value: string, lang?: string): string {
  const digits = value.replace(/\D/g, '')
  if (value.trim().startsWith('+')) return `+${digits}`
  if (digits.startsWith('0')) return `+972${digits.slice(1)}`
  return `${lang === 'he' ? '+972' : '+1'}${digits}`
}

/** The same ways in as the app: a text message, or email with a code or a password. */
export function SignIn({ onSignedIn }: { onSignedIn: (auth: string) => void }) {
  const { t } = useTranslation()
  const { lang } = useParams()
  const [method, setMethod] = useState<'sms' | 'email'>('sms')
  const [withPassword, setWithPassword] = useState(false)
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [session, setSession] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const usesPassword = method === 'email' && withPassword

  const restart = () => {
    setSession(null)
    setCode('')
    setError(null)
  }

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (cause) {
      const status = cause instanceof BillingError ? cause.status : 0
      setError(
        cause instanceof BillingError && cause.code === ACCOUNT_CHOICE_REQUIRED
          ? t('pay.useEmailAccount')
          : status === 429
          ? t('pay.tooMany')
          : status >= 400 && status < 500
            ? t(usesPassword ? 'pay.wrongPassword' : 'pay.wrongDetails')
            : t('pay.failed'),
      )
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  const submit = () =>
    run(async () => {
      if (usesPassword) {
        onSignedIn(await signInWithPassword(email.trim(), password))
        return
      }
      const sent =
        method === 'sms'
          ? await sendPhoneCode(toE164(phone, lang))
          : await sendEmailCode(email.trim())
      setSession(sent.session)
    })

  const enterCode = (value: string) => {
    setCode(value)
    if (value.length !== CODE_LENGTH || !session) return
    void run(async () => {
      onSignedIn(
        method === 'sms'
          ? await verifyPhoneCode(toE164(phone, lang), value, session)
          : await verifyEmailCode(email.trim(), value, session),
      )
    })
  }

  const ready = usesPassword
    ? email.includes('@') && password.length >= 6
    : method === 'sms'
      ? phone.replace(/\D/g, '').length >= 9
      : email.includes('@')

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="grid grid-cols-2 rounded-xl bg-[#151f35] p-1 text-sm">
        {(['sms', 'email'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={method === value}
            onClick={() => {
              setMethod(value)
              restart()
            }}
            className={`cursor-pointer rounded-lg py-2 ${
              method === value
                ? 'bg-[#24334f] font-semibold'
                : 'text-sentra-muted'
            }`}
          >
            {t(value === 'sms' ? 'pay.bySms' : 'pay.byEmail')}
          </button>
        ))}
      </div>

      {error && <p className="text-center text-sm text-red-300">{error}</p>}

      {session ? (
        <>
          <span className="sentra-label">
            {t(method === 'sms' ? 'pay.code' : 'pay.emailCode')}
          </span>
          <input
            inputMode="numeric"
            dir="ltr"
            autoComplete="one-time-code"
            aria-label={t(method === 'sms' ? 'pay.code' : 'pay.emailCode')}
            maxLength={CODE_LENGTH}
            value={code}
            disabled={busy}
            onChange={(event) =>
              enterCode(event.target.value.replace(/\D/g, ''))
            }
            className={INPUT}
          />
          <button
            type="button"
            onClick={restart}
            className="w-full cursor-pointer text-sm text-sentra-blue"
          >
            {t(method === 'sms' ? 'pay.changePhone' : 'pay.changeEmail')}
          </button>
        </>
      ) : (
        <>
          <span className="sentra-label">
            {t(method === 'sms' ? 'pay.phone' : 'pay.emailAddress')}
          </span>
          {method === 'sms' ? (
            <input
              key="phone"
              type="tel"
              dir="ltr"
              autoComplete="tel"
              aria-label={t('pay.phone')}
              placeholder="050 000 0000"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className={INPUT}
            />
          ) : (
            <input
              key="email"
              type="email"
              dir="ltr"
              autoComplete="username"
              aria-label={t('pay.emailAddress')}
              placeholder="name@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={INPUT}
            />
          )}
          {usesPassword && <span className="sentra-label">{t('pay.password')}</span>}
          {usesPassword && (
            <input
              type="password"
              dir="ltr"
              autoComplete="current-password"
              aria-label={t('pay.password')}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={INPUT}
            />
          )}
          <button
            type="submit"
            disabled={busy || !ready}
            className="sentra-btn-primary h-12 w-full disabled:opacity-50"
          >
            {t(usesPassword ? 'pay.signIn' : 'pay.sendCode')}
          </button>
          {!usesPassword && (
            <p className="text-center text-xs text-sentra-muted">
              {t(method === 'sms' ? 'pay.codeBySms' : 'pay.codeByEmail')}
            </p>
          )}
          {method === 'email' && (
            <button
              type="button"
              onClick={() => {
                setWithPassword(!withPassword)
                setError(null)
              }}
              className="w-full cursor-pointer text-sm text-sentra-blue"
            >
              {t(withPassword ? 'pay.useCode' : 'pay.usePassword')}
            </button>
          )}
        </>
      )}
    </form>
  )
}
