import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Camera, CheckCircle2, ShieldCheck } from 'lucide-react'
import {
  BillingError,
  cancelPlanChange,
  cancelRenewal,
  resumeRenewal,
  confirmCheckout,
  chooseFreePackage,
  startPlanTrial,
  fetchCheckoutStatus,
  markCheckoutSubmitted,
  exchangeHandoff,
  fetchBillingDetails,
  fetchBillingStatus,
  fetchMyPackages,
  openCheckout,
  type BillingDetails,
  type BillingStatus,
  type CheckoutOpened,
  type InPageCheckout,
} from '../api/billing'
import { fetchPublicPackages, type PackageList, type PublicPackage } from '../api/packages'
import { CountrySelect } from '../components/CountrySelect'
import { BillingDetailsForm, type BillingDetailsValues } from '../components/BillingDetailsForm'
import { CardPayment, type PaymentEnd } from '../components/CardPayment'
import { RecurringConsent } from '../components/RecurringConsent'
import { PayStatus } from '../components/PayStatus'
import { PlanChange } from '../components/PlanChange'
import { ExtraCamerasPicker } from '../components/ExtraCamerasPicker'
import { allowsExtraCameras, dueRenewalTerms, termsWithExtra } from '../utils/extraCameras'
import { Sheet } from '../components/Sheet'
import { AccountStatus } from '../components/AccountStatus'
import { SignIn } from '../components/SignIn'
import { setBillingAuth, useBillingAuth } from '../hooks/useBillingAuth'
import { useScrollOnEnter } from '../hooks/useScrollOnEnter'
import { safeLocalStorage, safeSessionStorage } from '../utils/safeStorage'
import {
  forgetOpenPayment,
  onPageReturn,
  recoverOpenPayment,
  rememberOpenPayment,
} from '../utils/paymentRecovery'

const APP_LINK = 'sentraai://subscription'
const SUPPORT_LINK = 'mailto:support@sentraai.ai'
const FROM_APP_KEY = 'sentra_from_app'
/** The purchase began in the app when the app opened this page with its one-time code. */
const startedInApp = () => safeSessionStorage.getItem(FROM_APP_KEY) === '1'
// What survives a refresh, a discarded tab or a visit to the bank's app: only the payment's own id.
const openPayments = safeLocalStorage

/** What a payment buys: the package, whether it upgrades the running one, and the quota it should end with (null when unknown). */
type PayingFor = { packageId: string | null; upgrading: boolean; maxCameras: number | null; renewsAfter?: string }

/** `start`: no payment could be opened. The others: a payment was opened and Nuvei says nothing was charged. */
type Why = 'auth' | 'declined' | 'failed' | 'start'

/**
 * Where the purchase stands once the card script has answered.
 * - review: sent, or unsettled; the page keeps asking and takes no second payment.
 * - failed: shown only with `verified` when Nuvei itself said nothing was charged.
 */
type Outcome =
  | { kind: 'confirming' }
  | { kind: 'review' }
  /** The server could not tell where an earlier payment stands, so it opened no new one. Nothing is claimed about a charge. */
  | { kind: 'unchecked' }
  /** A payment page was opened and nothing is known to be paid; another one waits until then. */
  | { kind: 'open'; until: string }
  | { kind: 'free' }
  | { kind: 'trial' }
  | { kind: 'trialUsed' }
  /** The package would switch off cameras the account already has: nothing was changed, the customer chooses again. */
  | { kind: 'overCameras'; connected: number; limit: number }
  | { kind: 'success' }
  | { kind: 'failed'; why: Why; verified: boolean }
  | { kind: 'suspended' }
  | { kind: 'subscribed' }

const whyFailed = (end: Extract<PaymentEnd, { kind: 'failed' }>): Why => {
  if (end.result === 'DECLINED') return 'declined'
  if (
    end.cancelled ||
    end.code === '1157' ||
    /authenticat|3d.?secure|not verified/i.test(end.reason)
  ) {
    return 'auth'
  }
  return 'failed'
}

export function PackagesPage() {
  const { t } = useTranslation()
  const { lang } = useParams()
  useScrollOnEnter(true)
  const auth = useBillingAuth()
  const [status, setStatus] = useState<BillingStatus | null>(null)
  const [packages, setPackages] = useState<PublicPackage[] | null>(null)
  const [singleMarket, setSingleMarket] = useState(false)
  // Automatic charging is on: a payment needs the ticked consent. Never ticked in advance.
  const [consentRequired, setConsentRequired] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [documentsVersion, setDocumentsVersion] = useState<string | undefined>()
  const [renewalBusy, setRenewalBusy] = useState(false)
  // A failed stop / resume / keep-my-plan: said next to the buttons, never silent.
  const [actionError, setActionError] = useState<string | null>(null)
  // The failure was an outdated version of the terms: the message offers a reload.
  const [actionOutdated, setActionOutdated] = useState(false)
  const [trialBusy, setTrialBusy] = useState(false)
  const [freeBusy, setFreeBusy] = useState(false)
  // Cameras above the chosen package's quota (a first purchase or a free trial); a change of the running plan has its own in PlanChange.
  const [extra, setExtra] = useState(0)
  // True once the customer set the quantity by hand: the server's quantity of a waiting purchase no longer overrides it.
  const extraChosen = useRef(false)
  const [resumingRenewal, setResumingRenewal] = useState(false)
  // The billing country is the customer's own explicit choice: never taken from the page language.
  const [chosenCountry, setChosenCountry] = useState('')
  const [reload, setReload] = useState(0)
  const [chosenId, setChosenId] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('package'),
  )
  // What the account holds for the billing form; null until asked, {} when nothing is held.
  const [prefill, setPrefill] = useState<BillingDetails | null>(null)
  const [checkout, setCheckout] = useState<InPageCheckout | null>(null)
  // The open payment is an upgrade of the running subscription, not a first purchase.
  const [upgrading, setUpgrading] = useState(false)
  // What the upgrade's plan costs every period (the card button shows only the amount due now), tied to its payment.
  const [upgradeTerms, setUpgradeTerms] = useState<{ transactionId: string; priceCents: number; maxCameras: number } | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [slow, setSlow] = useState(false)
  const [loadError, setLoadError] = useState(false)
  // The account's status could not be read: packages are shown, but nothing is bought or started until it is.
  const [statusFailed, setStatusFailed] = useState(false)
  // The customer chose to pay (not to start the free trial) for the chosen package.
  const [payStep, setPayStep] = useState(false)
  // One checkout is opened per chosen package, also when effects run twice.
  const opening = useRef<string | null>(null)
  // A payment found again after a refresh: it is asked about by its id, without the card fields.
  const [resumedId, setResumedId] = useState<string | null>(null)
  const resumed = useRef(false)
  // Once a payment is settled, a late answer of the card script changes nothing.
  const settled = useRef(false)

  /** Everything that belongs to the person who was signed in: never carried over to the next one. */
  const forgetUser = useCallback(() => {
    opening.current = null
    resumed.current = false
    settled.current = false
    setResumedId(null)
    // The remembered payment id stays: a sign-in that ran out (or a new sign-in of the same person) must not lose the
    // payment that is being paid. The server answers 404 for another person's payment, and the recovery forgets it then.
    setStatus(null)
    setPrefill(null)
    setCheckout(null)
    setUpgrading(false)
    setOutcome(null)
    setAgreed(false)
    setResumingRenewal(false)
    setRenewalBusy(false)
    setFreeBusy(false)
    setActionError(null)
    setActionOutdated(false)
  }, [])

  const signIn = useCallback(
    (value: string | null) => {
      forgetUser()
      setBillingAuth(value)
    },
    [forgetUser],
  )

  // The sign-in changed, also from the header or another tab: the previous person's details go.
  const lastAuth = useRef(auth)
  useEffect(() => {
    if (lastAuth.current === auth) return
    lastAuth.current = auth
    forgetUser()
  }, [auth, forgetUser])

  /** A refused or failed request: what the customer sees, never a raw error. */
  const fail = useCallback(
    (cause: unknown) => {
      const known = cause instanceof BillingError ? cause : null
      // A session that ran out: the sheet simply asks to sign in again.
      if (known?.status === 401) return signIn(null)
      const code = known?.code
      if (code === 'PLAN_TRIAL_ALREADY_USED') return setOutcome({ kind: 'trialUsed' })
      if (code === 'PLAN_CAMERAS_OVER_PACKAGE' && known?.cameras) return setOutcome({ kind: 'overCameras', ...known.cameras })
      if (code === 'BILLING_ALREADY_SUBSCRIBED') return setOutcome({ kind: 'subscribed' })
      if (code === 'BILLING_ACCOUNT_SUSPENDED') return setOutcome({ kind: 'suspended' })
      if (known?.pageOpenUntil) return setOutcome({ kind: 'open', until: known.pageOpenUntil })
      if (code === 'BILLING_PAYMENT_IN_PROGRESS' || code === 'BILLING_UPGRADE_IN_PROGRESS') {
        return setOutcome({ kind: 'unchecked' })
      }
      // The legal documents changed while the page was open: the new version is loaded and accepted again.
      if (code === 'BILLING_LEGAL_DOCUMENTS_OUTDATED') return (setAgreed(false), setReload((n) => n + 1))
      setOutcome({ kind: 'failed', why: 'start', verified: false })
    },
    [signIn],
  )

  // The app opens this page with a one-time code, so nobody signs in twice. A person already signed in here is asked
  // first: a link must not silently replace their session with another account.
  const [handoffCode, setHandoffCode] = useState<string | null>(null)
  const exchange = useCallback(
    (code: string) => {
      safeSessionStorage.setItem(FROM_APP_KEY, '1')
      exchangeHandoff(code).then(signIn, fail)
    },
    [fail, signIn],
  )
  useEffect(() => {
    const code = new URLSearchParams(window.location.hash.slice(1)).get('handoff')
    if (!code) return
    window.history.replaceState(
      null,
      '',
      window.location.pathname + window.location.search,
    )
    if (auth) setHandoffCode(code)
    else exchange(code)
  }, [auth, exchange])

  useEffect(() => {
    let cancelled = false
    // A status that cannot be read must not hide the packages: it is told apart and blocks buying instead.
    const readStatus = (a: string) =>
      fetchBillingStatus(a).then(
        (s): [BillingStatus | null, boolean] => [s, false],
        (cause): [BillingStatus | null, boolean] => {
          if (cause instanceof BillingError && cause.status === 401) throw cause
          return [null, true]
        },
      )
    const load = auth
      ? Promise.all([fetchMyPackages(auth, chosenCountry || undefined), readStatus(auth)]).then(
          ([list, [billing, failed]]): [PackageList, BillingStatus | null, boolean] => [list, billing, failed],
        )
      : fetchPublicPackages(chosenCountry || undefined).then((list): [PackageList, null, boolean] => [list, null, false])
    load.then(
      ([{ packages: list, singleMarketCurrency, recurringConsentRequired, legalDocumentsVersion }, billing, failed]) => {
        if (cancelled) return
        setLoadError(false)
        setPackages(list)
        setSingleMarket(!!singleMarketCurrency)
        setConsentRequired(!!recurringConsentRequired)
        setDocumentsVersion(legalDocumentsVersion)
        setStatus(billing)
        setStatusFailed(failed)
      },
      (cause) => {
        if (cancelled) return
        if (cause instanceof BillingError && cause.status === 401) return signIn(null)
        setLoadError(true)
      },
    )
    return () => {
      cancelled = true
    }
  }, [auth, chosenCountry, reload, signIn])

  // The server lists the packages of the market of the billing country only.
  const list = packages ?? []
  const countryLocked = status?.billingCountryLocked === true
  const billingCountry = countryLocked ? (status?.billingCountry ?? '') : chosenCountry || (status?.billingCountry ?? '')
  // Every button keeps one look until some package is recommended: then the others step back.
  const hasFeatured = list.some((p) => p.isHighlighted === true)
  const chosen = list.find((p) => p.id === chosenId) ?? null
  // What the chosen package comes to with the cameras added (a preview; the server prices the payment).
  // A lapsed subscription pays what its renewal is due at (a scheduled package or cycle included): that is what is shown.
  const shown = chosen ? dueRenewalTerms(chosen, status?.current?.canRenew ? status.current : null).shown : null
  const chosenTerms = shown ? termsWithExtra(shown, extra) : null
  // Paying an upgrade: the sheet shows the new plan's real price and quota, and what is due now apart from them.
  const upgradeShown = upgrading && checkout && upgradeTerms?.transactionId === checkout.transactionId ? upgradeTerms : null
  // A purchase waiting for its payment keeps its quantity on the server: after a refresh or a return from the
  // payment page the page starts from that, never from nothing (a retry would buy too few cameras).
  // A lapsed subscription is paid again with the extra cameras it is due at: the page starts from them and sends them
  // always (also 0), so what is shown, consented to and charged is the same.
  const lapsedSubscription = status?.current?.canRenew ? status.current : null
  const pendingExtra = (packageId: string) =>
    status?.pending?.package.id === packageId
      ? (status.pending.extraCameras ?? 0)
      : lapsedSubscription?.package.id === packageId
        ? (lapsedSubscription.nextRenewal?.extraCameras ?? lapsedSubscription.extraCameras ?? 0)
        : 0
  const pending = status?.pending
  // A first payment that may still turn out paid (an older server: an awaited one): no second payment is opened.
  const paymentUndecided = pending ? (pending.paymentUndecided ?? pending.paymentStatus === 'AWAITING') : false
  // Nothing is bought or started while the account's state and eligibility are unknown or forbid it.
  const blockedKey = statusFailed
    ? 'account.statusFailedText'
    : status?.suspendedByStaff
      ? 'pay.suspendedText'
      : status?.serviceType === 'MONITORING_CENTER'
        ? 'account.centerText'
        : paymentUndecided || status?.current?.upgradePayment === 'UNDECIDED'
          ? 'account.paymentUndecidedText'
          : status?.current?.upgradePayment === 'NOT_APPLIED'
            ? 'account.upgradeNotAppliedText'
            : null
  useEffect(() => setPayStep(false), [chosenId])
  useEffect(() => {
    if (!pending || chosenId !== pending.package.id || extraChosen.current) return
    setExtra(pending.extraCameras ?? 0)
  }, [pending, chosenId])
  // The free package is a free choice, not a subscription to protect: a paid one can replace it.
  const current =
    status?.current && !status.current.canRenew && status.current.package.priceCents > 0
      ? status.current
      : null
  // A paid subscription in force can change to another package; the current one cannot be chosen.
  const canChange = !!current
  // A change that starts at the next renewal: another package, or only another quantity. What the renewal will charge
  // is the server's own figure (extra cameras included); the sum is only for a server that does not send it.
  const scheduledExtra = current?.scheduledExtraCameras ?? null
  const scheduled =
    current && (current.scheduledPackage || scheduledExtra !== null)
      ? (current.nextRenewal ?? {
          package: current.scheduledPackage ?? current.package,
          priceCents: termsWithExtra(current.scheduledPackage ?? current.package, scheduledExtra ?? current.extraCameras ?? 0).priceCents,
        })
      : null

  const price = (amountCents: number, code: string) =>
    new Intl.NumberFormat(lang, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: amountCents % 100 ? 2 : 0,
    }).format(amountCents / 100)

  /** A payment opened: only its id is remembered, so a refresh or a return can find it again. */
  const startCheckout = useCallback((opened: CheckoutOpened, packageId: string, upgrade: boolean) => {
    settled.current = false
    // A renewal buys the next period of the running package: success needs a period that ends later than this one.
    const running = runningPeriod.current
    const renewsAfter = !upgrade && running && running.packageId === packageId ? running.end : undefined
    payingFor.current = { packageId, upgrading: upgrade, maxCameras: paying.current.maxCameras, renewsAfter }
    rememberOpenPayment(openPayments, {
      transactionId: opened.transactionId,
      packageId,
      upgrading: upgrade,
      maxCameras: paying.current.maxCameras,
      renewsAfter,
    })
    // Nuvei's page sends the browser back here, where the remembered payment is asked about.
    if (opened.mode === 'HOSTED') window.location.assign(opened.paymentUrl)
    else setCheckout(opened)
  }, [])

  const toCard = useCallback(
    (packageId: string, details: BillingDetailsValues) => {
      if (!auth || opening.current === packageId || !details.country) return
      opening.current = packageId
      openCheckout(auth, {
        packageId,
        ...(extra > 0 || lapsedSubscription?.package.id === packageId ? { extraCameras: extra } : {}),
        // The language the consent and the documents were shown in: kept with the consent record.
        language: lang ?? 'en',
        recurringConsent: agreed,
        documentsVersion,
        billingCountry: details.country,
        email: details.email,
        billingFirstName: details.firstName,
        billingLastName: details.lastName,
      }).then(
        (opened) => opening.current === packageId && startCheckout(opened, packageId, false),
        (cause) => {
          opening.current = null
          fail(cause)
        },
      )
    },
    [auth, agreed, documentsVersion, extra, fail, lang, lapsedSubscription?.package.id, startCheckout],
  )

  /** The free package: no card, one request, only after the customer pressed the button (it replaces an unpaid purchase). */
  const takeFreePackage = (packageId: string) => {
    if (!auth || freeBusy) return
    setFreeBusy(true)
    chooseFreePackage(auth, packageId).then(
      () => (setFreeBusy(false), setOutcome({ kind: 'free' }), setReload((n) => n + 1)),
      (cause) => (setFreeBusy(false), fail(cause)),
    )
  }

  // The billing form starts with what the account really holds.
  const needsDetails = !!chosen && chosen.priceCents > 0 && !!auth && !current && !checkout && !outcome
  useEffect(() => {
    if (!needsDetails || !auth || prefill) return
    // An answer for a person who has signed out since is dropped.
    let cancelled = false
    fetchBillingDetails(auth).then(
      (details) => !cancelled && setPrefill(details),
      () => !cancelled && setPrefill({}),
    )
    return () => {
      cancelled = true
    }
  }, [needsDetails, auth, prefill])

  const close = useCallback(() => {
    opening.current = null
    setChosenId(null)
    extraChosen.current = false
    setExtra(0)
    setCheckout(null)
    setUpgrading(false)
    setOutcome(null)
    setSlow(false)
    setAgreed(false)
    setResumingRenewal(false)
    setReload((n) => n + 1)
  }, [])

  /** Another payment attempt: a fresh checkout, never the one that just ended. */
  const retry = useCallback(() => {
    opening.current = null
    settled.current = false
    payingFor.current = null
    setResumedId(null)
    forgetOpenPayment(openPayments)
    setCheckout(null)
    setUpgrading(false)
    setOutcome(null)
    // The account is read again: what the last attempt left (a payment that was undecided) must not block this one.
    setReload((n) => n + 1)
  }, [])

  // What is being paid for now, read by the success check (a callback may run before the latest render).
  const payingCameras = upgradeTerms?.maxCameras ?? (chosen ? chosen.maxCameras + extra : null)
  const paying = useRef<PayingFor>({ packageId: chosenId, upgrading, maxCameras: payingCameras })
  // What the payment that is open buys, fixed when it was opened or found again: the sheet may close or change meanwhile.
  const payingFor = useRef<PayingFor | null>(null)
  // The period of a subscription that is due for renewal, read when a payment opens (a callback may run before the latest render).
  const runningPeriod = useRef<{ packageId: string; end: string } | null>(null)
  runningPeriod.current =
    status?.current?.canRenew && status.current.currentPeriodEnd
      ? { packageId: status.current.package.id, end: status.current.currentPeriodEnd }
      : null
  paying.current = { packageId: chosenId, upgrading, maxCameras: payingCameras }

  /**
   * Success is shown only when the server says the payment is paid AND the account now holds exactly what was paid for:
   * the package, the quota (extra cameras included), a subscription in force that needs no renewal payment any more,
   * and no upgrade that was paid and not applied. A paid payment that is not applied yet (or was not applied) stays
   * "being checked": never "payment received" without it. What was bought is known from the start of the payment
   * (`target`), never read again from a sheet that may have closed meanwhile.
   */
  const succeeded = useCallback(
    async (target: PayingFor | null = payingFor.current ?? paying.current) => {
      let applied = false
      if (auth && target?.packageId) {
        try {
          const now = (await fetchBillingStatus(auth)).current
          applied =
            !!now &&
            now.package.id === target.packageId &&
            (!now.status || now.status === 'ACTIVE') &&
            !now.canRenew &&
            (!now.upgradePayment || now.upgradePayment === 'FAILED') &&
            (target.maxCameras === null || now.maxCameras === undefined || now.maxCameras === target.maxCameras) &&
            (!target.renewsAfter || (!!now.currentPeriodEnd && Date.parse(now.currentPeriodEnd) > Date.parse(target.renewsAfter)))
        } catch {
          applied = false
        }
      }
      if (!applied) return setOutcome({ kind: 'review' })
      settled.current = true
      payingFor.current = null
      forgetOpenPayment(openPayments)
      setOutcome({ kind: 'success' })
      setReload((n) => n + 1)
    },
    [auth],
  )

  /** Nuvei approved on the page; our server asks Nuvei itself before activating. */
  const waitForPayment = async () => {
    if (!auth || !checkout) return
    const target = { ...(payingFor.current ?? paying.current) }
    setOutcome({ kind: 'confirming' })
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const result = await confirmCheckout(auth, checkout.transactionId)
        if (result.status === 'PAID') return succeeded(target)
      } catch {
        // Asked again below.
      }
      await new Promise((resolve) => setTimeout(resolve, 3000))
    }
    setOutcome({ kind: 'review' })
  }

  const ended = (end: PaymentEnd) => {
    if (!auth || !checkout || settled.current) return
    if (end.kind === 'approved') return void waitForPayment()
    const target = { ...(payingFor.current ?? paying.current) }
    setOutcome({ kind: 'confirming' })
    confirmCheckout(auth, checkout.transactionId, {
      sessionToken: checkout.sessionToken,
      sdkResult: end.result,
      sdkErrorCode: end.code,
      sdkReason: end.reason.slice(0, 200),
    }).then(
      ({ status: known }) =>
        known === 'PAID'
          ? succeeded(target)
          : known === 'NOT_PAID'
            ? (forgetOpenPayment(openPayments), setOutcome({ kind: 'failed', why: whyFailed(end), verified: true }))
            : setOutcome({ kind: 'review' }),
      () => setOutcome({ kind: 'review' }),
    )
  }

  const paymentId = checkout?.transactionId ?? resumedId

  /**
   * Asks the server where the open payment stands (by its id; read only). While the card script is
   * still waiting (`live`), only "paid" matters: nothing is ended or restarted from here.
   */
  const settle = useCallback(
    async (live = false) => {
      if (!auth || settled.current) return
      try {
        const answer = paymentId ? await fetchCheckoutStatus(auth, paymentId) : null
        const state = answer?.status ?? null
        if (state === 'PAID') return succeeded()
        if (live) return
        if (answer?.pageOpenUntil) return setOutcome({ kind: 'open', until: answer.pageOpenUntil })
        if (state === 'NOT_PAID' || state === 'EXPIRED') {
          settled.current = true
          forgetOpenPayment(openPayments)
          return setOutcome({ kind: 'failed', why: 'failed', verified: state === 'NOT_PAID' })
        }
      } catch {
        // Asked again on the next round.
      }
    },
    [auth, paymentId, succeeded],
  )

  // A payment whose result is not known: ask again, until it is, with no second payment.
  const reviewing = outcome?.kind === 'review' || outcome?.kind === 'open'
  useEffect(() => {
    if (!reviewing || !auth) return
    const started = Date.now()
    const slowTimer = setTimeout(() => setSlow(true), 45_000)
    const timer = setInterval(() => {
      if (Date.now() - started > 20 * 60_000) return clearInterval(timer)
      void settle()
    }, 8000)
    return () => {
      clearTimeout(slowTimer)
      clearInterval(timer)
    }
  }, [reviewing, auth, settle])

  /** After a refresh or a return from another app: the remembered payment is found again. */
  const resume = useCallback(async () => {
    if (!auth) return
    const found = await recoverOpenPayment(
      openPayments,
      (id) => fetchCheckoutStatus(auth, id),
      (cause) => cause instanceof BillingError && cause.status === 404,
    )
    if (found.kind === 'none') return
    // The sheet of the package that was being bought is opened again, with what became of it.
    setChosenId(found.payment.packageId)
    setUpgrading(found.payment.upgrading)
    if (found.kind === 'paid') {
      // Kept as the open payment, so that "being checked" keeps asking by its id until the purchase is applied.
      setResumedId(found.payment.transactionId)
      payingFor.current = { packageId: found.payment.packageId, upgrading: found.payment.upgrading, maxCameras: found.payment.maxCameras, renewsAfter: found.payment.renewsAfter }
      return succeeded(payingFor.current)
    }
    if (found.kind === 'notPaid') return setOutcome({ kind: 'failed', why: 'failed', verified: found.verified })
    setResumedId(found.payment.transactionId)
    payingFor.current = { packageId: found.payment.packageId, upgrading: found.payment.upgrading, maxCameras: found.payment.maxCameras, renewsAfter: found.payment.renewsAfter }
    setOutcome(found.pageOpenUntil ? { kind: 'open', until: found.pageOpenUntil } : { kind: 'review' })
  }, [auth, succeeded])

  const idle = !checkout && !outcome
  useEffect(() => {
    if (!auth || !idle || resumed.current) return
    resumed.current = true
    void resume()
  }, [auth, idle, resume])

  // Back from the background or from the bank's app: ask the server, never end or restart the card.
  useEffect(() => {
    if (!auth) return
    return onPageReturn(window, document, () => {
      if (reviewing) void settle()
      else if (checkout && !outcome) void settle(true)
      else if (!checkout && !outcome) void resume()
    })
  }, [auth, reviewing, checkout, outcome, settle, resume])

  const manage = () => {
    close()
    window.dispatchEvent(new Event('sentra:open-account'))
  }

  const finished = (o: Outcome) => {
    switch (o.kind) {
      case 'confirming':
        return <PayStatus tone="progress" title={t('pay.confirmingTitle')} text={t('pay.confirmingText')} />
      case 'review':
        return (
          <PayStatus
            tone="progress"
            title={t('pay.reviewTitle')}
            text={t(slow ? 'pay.reviewSlowText' : 'pay.reviewText')}
            action={slow ? { label: t('pay.close'), onClick: close } : undefined}
            secondary={slow ? { label: t('pay.contactSupport'), href: SUPPORT_LINK } : undefined}
          />
        )
      case 'unchecked':
        return (
          <PayStatus
            tone="warning"
            title={t('pay.uncheckedTitle')}
            text={t('pay.uncheckedText')}
            action={{ label: t('pay.close'), onClick: close }}
            secondary={{ label: t('pay.contactSupport'), href: SUPPORT_LINK }}
          />
        )
      case 'open':
        return (
          <PayStatus
            tone="warning"
            title={t('pay.openTitle')}
            text={t('pay.openText', {
              time: new Date(o.until).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }),
            })}
            action={
              startedInApp()
                ? { label: t('pay.backToApp'), href: APP_LINK }
                : { label: t('pay.close'), onClick: close }
            }
            secondary={{ label: t('pay.contactSupport'), href: SUPPORT_LINK }}
          />
        )
      case 'trial':
        return (
          <PayStatus
            tone="success"
            title={t('trial.startedTitle')}
            text={t('trial.startedText')}
            action={
              startedInApp()
                ? { label: t('pay.backToApp'), href: APP_LINK }
                : { label: t('pay.close'), onClick: close }
            }
          />
        )
      case 'trialUsed':
        return (
          <PayStatus
            tone="warning"
            title={t('trial.usedTitle')}
            text={t('trial.usedText')}
            action={{ label: t('pay.close'), onClick: close }}
          />
        )
      case 'overCameras':
        return (
          <PayStatus
            tone="warning"
            title={t('pay.overCamerasTitle')}
            text={t('pay.overCamerasText', { connected: o.connected, limit: o.limit })}
            action={{ label: t('pay.close'), onClick: close }}
          />
        )
      case 'free':
        return (
          <PayStatus
            tone="success"
            title={t('pay.freeTitle')}
            text={t('pay.freeText')}
            action={
              startedInApp()
                ? { label: t('pay.backToApp'), href: APP_LINK }
                : { label: t('pay.close'), onClick: close }
            }
          />
        )
      case 'success':
        return (
          <PayStatus
            tone="success"
            title={t('pay.successTitle')}
            text={t('pay.successText')}
            action={
              startedInApp()
                ? { label: t('pay.backToApp'), href: APP_LINK }
                : { label: t('pay.manage'), onClick: manage }
            }
          />
        )
      case 'subscribed':
        return (
          <PayStatus
            tone="success"
            title={t('pay.subscribedTitle')}
            text={t('pay.subscribedText')}
            action={
              startedInApp()
                ? { label: t('pay.backToApp'), href: APP_LINK }
                : { label: t('pay.manage'), onClick: manage }
            }
          />
        )
      case 'suspended':
        return (
          <PayStatus
            tone="warning"
            title={t('pay.suspendedTitle')}
            text={t('pay.suspendedText')}
            action={{ label: t('pay.contactSupport'), href: SUPPORT_LINK }}
          />
        )
      case 'failed':
        return (
          <PayStatus
            tone="warning"
            title={t(`pay.${o.why}Title`)}
            text={t(`pay.${o.why}Text`)}
            note={o.verified ? t('pay.notCharged') : undefined}
            action={{ label: t(`pay.${o.why}Action`), onClick: retry }}
            secondary={{ label: t('pay.contactSupport'), href: SUPPORT_LINK }}
          />
        )
    }
  }

  // Stopping and resuming the automatic renewal, on the page the customer already manages the package in.
  /** The page is read again after a failure, so what it shows is what the server really holds. */
  const actionFailed = (cause: unknown) => {
    setRenewalBusy(false)
    if (cause instanceof BillingError && cause.status === 401) return signIn(null)
    const outdated = cause instanceof BillingError && cause.code === 'BILLING_LEGAL_DOCUMENTS_OUTDATED'
    setActionOutdated(outdated)
    setActionError(t(outdated ? 'pay.documentsOutdated' : 'plan.failed'))
    setAgreed(false)
    setReload((n) => n + 1)
  }
  const stopRenewal = () => {
    if (!auth || renewalBusy) return
    setRenewalBusy(true)
    setActionError(null)
    setActionOutdated(false)
    cancelRenewal(auth).then(() => (setRenewalBusy(false), setReload((n) => n + 1)), actionFailed)
  }
  const startRenewal = () => {
    if (!auth || renewalBusy || (consentRequired && !agreed)) return
    setRenewalBusy(true)
    setActionError(null)
    setActionOutdated(false)
    resumeRenewal(auth, { accepted: agreed, language: lang ?? 'en', documentsVersion }).then(
      () => (setRenewalBusy(false), setResumingRenewal(false), setAgreed(false), setReload((n) => n + 1)),
      actionFailed,
    )
  }
  const keepCurrentPlan = () => {
    if (!auth || renewalBusy) return
    setRenewalBusy(true)
    setActionError(null)
    setActionOutdated(false)
    cancelPlanChange(auth).then(() => (setRenewalBusy(false), close()), actionFailed)
  }
  const actionNotice = actionError && (
    <div role="alert" className="basis-full text-center text-sm text-amber-300">
      <p>{actionError}</p>
      {actionOutdated && (
        <button type="button" onClick={() => window.location.reload()} className="mt-2 cursor-pointer underline underline-offset-4">
          {t('pay.reloadPage')}
        </button>
      )}
    </div>
  )
  const renewalControls =
    consentRequired && auth && current && current.package.priceCents > 0 && current.status === 'ACTIVE' ? (
      <button
        type="button"
        disabled={renewalBusy}
        onClick={current.cancelAtPeriodEnd ? () => (setActionError(null), setResumingRenewal(true)) : stopRenewal}
        className="shrink-0 cursor-pointer text-xs text-sentra-blue-2 underline underline-offset-4 disabled:opacity-60"
      >
        {t(current.cancelAtPeriodEnd ? 'renewal.resume' : 'renewal.stop')}
      </button>
    ) : null

  return (
    <section className="mx-auto max-w-6xl px-4 py-10 md:py-16">
      <h1 className="text-center text-3xl font-bold tracking-tight md:text-5xl">
        {t('pricing.title')}
      </h1>
      <p className="mx-auto mt-3 max-w-xl text-center text-sm leading-relaxed text-sentra-muted md:text-base">
        {t('pricing.subtitle')}
      </p>

      <AccountStatus
        status={status}
        statusFailed={statusFailed}
        onRetry={() => setReload((n) => n + 1)}
        fromApp={startedInApp()}
      />

      {current && (
        <div className="mx-auto mt-8 flex max-w-md flex-wrap items-center gap-4 rounded-3xl border border-green-400/30 bg-gradient-to-b from-green-400/10 to-transparent p-5">
          <CheckCircle2 className="size-9 shrink-0 text-green-400" aria-hidden />
          <div className="min-w-0 flex-1 basis-48">
            <p className="font-semibold">
              {t('pay.active')}: {current.package.name}
            </p>
            {(current.extraCameras ?? 0) > 0 && (
              <p className="text-sm text-sentra-muted">
                {t('extra.current', { count: current.extraCameras })}
                {current.maxCameras ? ` · ${t('pricing.upTo', { cameras: current.maxCameras })}` : ''}
              </p>
            )}
            {current.scheduledExtraCameras !== null && current.scheduledExtraCameras !== undefined && (
              <p className="text-sm text-amber-300">{t('extra.scheduled', { count: current.scheduledExtraCameras })}</p>
            )}
            {(() => {
              // One date, the one that matters: the payment deadline, the end, or the next billing.
              const debtDate = current.status === 'PAST_DUE' ? current.gracePeriodEndsAt : null
              const endDate = current.cancelAtPeriodEnd || !current.nextBillingDate ? current.currentPeriodEnd : null
              const [key, date] = debtDate
                ? (['pay.payBy', debtDate] as const)
                : endDate
                  ? (['pay.until', endDate] as const)
                  : (['pay.nextBillingOn', current.nextBillingDate] as const)
              return date ? (
                <p className="text-sm text-sentra-muted">
                  {t(key, { date: new Date(date).toLocaleDateString(lang) })}
                </p>
              ) : null
            })()}
            {scheduled && current.currentPeriodEnd && (
              <p className="text-sm text-amber-300">
                {t('plan.scheduled', {
                  name: scheduled.package.name,
                  price: `${price(scheduled.priceCents, scheduled.package.currency)} ${t(scheduled.package.billingCycle === 'YEARLY' ? 'pricing.perYear' : 'pricing.perMonth')}`,
                  date: new Date(current.currentPeriodEnd).toLocaleDateString(lang),
                })}
              </p>
            )}
          </div>
          {scheduled && auth && (
            <button
              type="button"
              disabled={renewalBusy}
              onClick={keepCurrentPlan}
              className="shrink-0 cursor-pointer text-xs text-sentra-blue-2 underline underline-offset-4 disabled:opacity-60"
            >
              {t('plan.keepCurrent')}
            </button>
          )}
          {renewalControls}
          {actionNotice}
        </div>
      )}

      {status?.pending && (
        <div className="mx-auto mt-4 flex max-w-md items-center gap-3 rounded-2xl border border-white/10 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">
              {t('pay.pendingTitle', { name: status.pending.package.name })}
            </p>
            <p className="text-xs text-sentra-muted">
              {t(`pay.pending.${paymentUndecided ? 'AWAITING' : status.pending.paymentStatus}`)}
            </p>
          </div>
          {!paymentUndecided && status.pending.paymentStatus !== 'AWAITING' && !blockedKey && (
            <button
              type="button"
              onClick={() => (
                (extraChosen.current = false), setExtra(status.pending!.extraCameras ?? 0), setChosenId(status.pending!.package.id)
              )}
              className="shrink-0 cursor-pointer text-sm text-sentra-blue-2 underline underline-offset-4"
            >
              {t(status.pending.paymentStatus === 'FAILED' ? 'pay.pendingRetry' : 'pay.pendingContinue')}
            </button>
          )}
        </div>
      )}

      {!countryLocked && !singleMarket && (
        <div className="mx-auto mt-8 max-w-xs">
          <CountrySelect
            value={billingCountry}
            onChange={setChosenCountry}
            label={t('pricing.billingCountry')}
            placeholder={t('pricing.chooseCountry')}
          />
        </div>
      )}

      {packages === null ? (
        <p className="mt-12 text-center text-sm text-sentra-muted">
          {loadError ? (
            <>
              {t('pricing.loadFailed')}{' '}
              <button
                type="button"
                onClick={() => setReload((n) => n + 1)}
                className="cursor-pointer text-sentra-blue-2 underline underline-offset-4"
              >
                {t('pay.tryAgain')}
              </button>
            </>
          ) : (
            t('pricing.loading')
          )}
        </p>
      ) : list.length === 0 ? (
        <p className="mt-12 text-center text-sentra-muted">{t('pricing.empty')}</p>
      ) : (
        <div className="mx-auto mt-10 flex max-w-md flex-col gap-4 md:max-w-none md:flex-row md:flex-wrap md:justify-center">
          {list.map((p) => {
            // The emphasis comes from the package itself (set by the staff), never from its name, id or place.
            const featured = p.isHighlighted === true
            return (
            <button
              key={p.id}
              type="button"
              disabled={
                !!blockedKey ||
                // The running package can be opened again only to change its extra cameras.
                (!!current && !(canChange && (p.id !== current.package.id || allowsExtraCameras(p)))) ||
                (p.priceCents === 0 && status?.current?.package.priceCents === 0 && !status.current.canRenew)
              }
              onClick={() => {
                setOutcome(null)
                extraChosen.current = false
                setExtra(pendingExtra(p.id))
                setChosenId(p.id)
              }}
              className={`group relative flex cursor-pointer items-center justify-between gap-4 overflow-hidden rounded-3xl border ${featured ? 'border-sentra-blue shadow-[0_18px_60px_rgba(19,155,255,0.22)]' : 'border-sentra-line'} bg-gradient-to-b from-sentra-panel-2 to-sentra-panel p-5 text-start transition duration-200 md:w-64 hover:-translate-y-0.5 hover:border-sentra-blue/60 hover:shadow-[0_18px_50px_rgba(19,155,255,0.14)] active:scale-[0.98] disabled:cursor-default disabled:opacity-60 disabled:hover:translate-y-0 md:flex-col md:items-stretch md:p-7`}
            >
              {featured && (
                <span className="absolute end-5 top-0 rounded-b-xl bg-sentra-blue px-3 py-0.5 text-[11px] font-semibold">
                  {t('pricing.recommended')}
                </span>
              )}
              <span>
                <span className="block text-lg font-semibold">{p.name}</span>
                <span className="mt-1 flex items-center gap-1.5 text-sm text-sentra-muted">
                  <Camera className="size-4 text-sentra-blue-2" aria-hidden />
                  {t('pricing.upTo', { cameras: p.maxCameras })}
                </span>
              </span>
              <span className="text-end md:text-start">
                <span className="block whitespace-nowrap text-3xl font-bold md:mt-5 md:text-4xl">
                  {p.priceCents === 0 ? t('pricing.free') : price(p.priceCents, p.currency)}
                </span>
                {p.priceCents > 0 && (
                  <span className="block text-xs text-sentra-muted">
                    {t(p.billingCycle === 'YEARLY' ? 'pricing.perYear' : 'pricing.perMonth')}
                  </span>
                )}
                {allowsExtraCameras(p) && (
                  <span className="mt-1 block text-xs text-sentra-muted">
                    {t('extra.perExtra', {
                      price: price(p.extraCameraPriceCents ?? 0, p.currency),
                      cycle: t(p.billingCycle === 'YEARLY' ? 'pricing.perYear' : 'pricing.perMonth'),
                    })}
                  </span>
                )}
              </span>
              <span
                className={`hidden rounded-xl py-2.5 text-center text-sm font-semibold transition group-hover:brightness-110 md:mt-6 md:block ${
                  featured || !hasFeatured
                    ? 'bg-sentra-blue'
                    : 'border border-sentra-line bg-sentra-panel-2'
                } ${featured ? 'shadow-[0_8px_24px_rgba(19,155,255,0.35)]' : ''}`}
              >
                {t('pay.choose')}
              </span>
            </button>
            )
          })}
        </div>
      )}

      <p className="mt-8 flex items-center justify-center gap-2 text-center text-sm text-sentra-muted">
        <ShieldCheck className="size-4 shrink-0 text-sentra-blue-2" aria-hidden />
        {t('pricing.included')}
      </p>

      {chosen && (
        <Sheet
          title={t(auth ? 'pay.payment' : 'pay.signIn')}
          subtitle={auth ? undefined : t('pay.toContinue')}
          closeLabel={t('pay.close')}
          onClose={close}
        >
          {outcome ? (
            finished(outcome)
          ) : blockedKey && !checkout && auth ? (
            <p role="alert" className="rounded-xl bg-amber-300/10 p-4 text-sm leading-relaxed text-amber-300">
              {t(blockedKey)}
            </p>
          ) : current && !checkout && auth ? (
            <PlanChange
              key={chosen.id}
              auth={auth}
              target={chosen}
              currentPackageId={current.package.id}
              currentExtra={current.extraCameras ?? 0}
              lang={lang}
              price={price}
              consentRequired={consentRequired}
              documentsVersion={documentsVersion}
              onUpgrade={(opened, terms) => {
                setUpgradeTerms({ transactionId: opened.transactionId, ...terms })
                setUpgrading(true)
                startCheckout(opened, chosen.id, true)
              }}
              onScheduled={close}
              onFail={fail}
            />
          ) : (
            <>
              <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-[#151f35] p-3.5">
                <span>
                  <span className="block font-semibold">{(shown ?? chosen).name}</span>
                  <span className="block text-xs text-sentra-muted">
                    {t((shown ?? chosen).billingCycle === 'YEARLY' ? 'pricing.perYear' : 'pricing.perMonth')}
                    {' · '}
                    {t('pricing.upTo', { cameras: upgradeShown?.maxCameras ?? chosenTerms?.maxCameras ?? (shown ?? chosen).maxCameras })}
                  </span>
                  {upgradeShown && checkout && (
                    <span className="block text-xs text-sentra-muted">
                      {t('plan.payNow')}: {price(checkout.amountCents, checkout.currency)}
                    </span>
                  )}
                </span>
                <span className="text-2xl font-bold whitespace-nowrap">
                  {chosen.priceCents === 0
                    ? t('pricing.free')
                    : price(upgradeShown?.priceCents ?? chosenTerms?.priceCents ?? (shown ?? chosen).priceCents, (shown ?? chosen).currency)}
                </span>
              </div>
              {allowsExtraCameras(shown ?? chosen) && !checkout && (
                <ExtraCamerasPicker
                  pkg={shown ?? chosen}
                  value={extra}
                  onChange={(value) => ((extraChosen.current = true), setExtra(value))}
                  price={price}
                />
              )}
              {!auth ? (
                <SignIn onSignedIn={signIn} />
              ) : checkout ? (
                <CardPayment
                  key={checkout.transactionId}
                  checkout={checkout}
                  price={price(checkout.amountCents, checkout.currency)}
                  onStart={() =>
                    markCheckoutSubmitted(auth, checkout.transactionId).catch((cause) => {
                      // The cameras changed since the page was opened and the package is now too small: said clearly,
                      // and the payment does not start (the card form shows its own "not started" for any other failure).
                      if (cause instanceof BillingError && cause.code === 'PLAN_CAMERAS_OVER_PACKAGE') fail(cause)
                      throw cause
                    })
                  }
                  onEnded={ended}
                />
              ) : chosen.priceCents === 0 ? (
                <div>
                  {status?.pending && (
                    <p role="alert" className="mb-4 rounded-xl bg-amber-300/10 p-3 text-xs leading-relaxed text-amber-300">
                      {t(
                        status.pending.paymentStatus === 'AWAITING' ? 'pay.pending.AWAITING' : 'pay.freeCancelsPending',
                        { name: status.pending.package.name },
                      )}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={freeBusy || !status || status.pending?.paymentStatus === 'AWAITING'}
                    onClick={() => takeFreePackage(chosen.id)}
                    className="sentra-btn-primary h-12 w-full disabled:opacity-60"
                  >
                    {t('pay.choose')}
                  </button>
                </div>
              ) : prefill && status ? (
                <>
                  {status.plan?.trialEligible && chosen.priceCents > 0 && !current && !payStep ? (
                    <div>
                      <p className="font-semibold">{t('trial.offerTitle')}</p>
                      {extra > 0 && (
                        <p className="mt-2 text-xs text-sentra-muted">
                          {chosen.maxExtraCameras ? t('extra.trialNote') : t('extra.trialNoCeiling')}
                        </p>
                      )}
                      <div className="mt-4 grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          disabled={trialBusy || (extra > 0 && !chosen.maxExtraCameras)}
                          onClick={() => {
                            if (!auth || trialBusy || (extra > 0 && !chosen.maxExtraCameras)) return
                            setTrialBusy(true)
                            startPlanTrial(auth, chosen.id, extra).then(
                              () => (setTrialBusy(false), setOutcome({ kind: 'trial' }), setReload((n) => n + 1)),
                              (cause) => (setTrialBusy(false), fail(cause)),
                            )
                          }}
                          className="sentra-btn-primary h-12 disabled:opacity-60"
                        >
                          {t('trial.startButton')}
                        </button>
                        <button type="button" onClick={() => setPayStep(true)} className="sentra-btn-primary h-12">
                          {t('trial.payButton')}
                        </button>
                      </div>
                      <p className="mt-3 text-xs leading-relaxed text-sentra-muted">{t('trial.offerSmall')}</p>
                    </div>
                  ) : (
                <BillingDetailsForm
                  prefill={prefill}
                  needsEmail={status.needsEmail}
                  fallbackCountry={billingCountry}
                  countryLocked={countryLocked}
                  onCountryChange={setChosenCountry}
                  busy={opening.current === chosen.id}
                  consent={
                    consentRequired && chosen.priceCents > 0 ? (
                      <RecurringConsent
                        checked={agreed}
                        onChange={setAgreed}
                        amount={price(chosenTerms?.priceCents ?? (shown ?? chosen).priceCents, (shown ?? chosen).currency)}
                        cycle={(shown ?? chosen).billingCycle}
                      />
                    ) : undefined
                  }
                  consentMissing={consentRequired && chosen.priceCents > 0 && !agreed}
                  onSubmit={(details) => toCard(chosen.id, details)}
                />
                  )}
                </>
              ) : (
                <p className="py-6 text-center text-sm text-sentra-muted">
                  {t('pay.preparing')}
                </p>
              )}
            </>
          )}
        </Sheet>
      )}
      {handoffCode && (
        <Sheet title={t('pay.switchTitle')} closeLabel={t('pay.switchKeep')} onClose={() => setHandoffCode(null)}>
          <PayStatus
            tone="warning"
            title={t('pay.switchTitle')}
            text={t('pay.switchText')}
            action={{ label: t('pay.switchConfirm'), onClick: () => (exchange(handoffCode), setHandoffCode(null)) }}
            secondary={{ label: t('pay.switchKeep'), onClick: () => setHandoffCode(null) }}
          />
        </Sheet>
      )}
      {resumingRenewal && current && (() => {
        // What turning the renewal back on will charge: the package and quantity due, never the running ones.
        const next = current.nextRenewal ?? {
          package: current.package,
          extraCameras: current.extraCameras ?? 0,
          maxCameras: current.maxCameras ?? current.package.maxCameras,
          priceCents: current.priceCents ?? current.package.priceCents,
        }
        const amount = price(next.priceCents, next.package.currency)
        const cycle = t(next.package.billingCycle === 'YEARLY' ? 'pricing.perYear' : 'pricing.perMonth')
        return (
          <Sheet title={t('renewal.resumeTitle')} closeLabel={t('pay.close')} onClose={() => (setResumingRenewal(false), setAgreed(false), setActionError(null))}>
            <p className="text-sm leading-relaxed text-sentra-muted">{t('renewal.resumeText')}</p>
            <div className="mt-4 rounded-2xl bg-[#151f35] p-3.5">
              <p className="font-semibold">{next.package.name}</p>
              <p className="text-xs text-sentra-muted">
                {t('extra.total', { price: amount, cycle })} · {t('extra.withCameras', { cameras: next.maxCameras })}
                {next.extraCameras > 0 ? ` · ${t('extra.current', { count: next.extraCameras })}` : ''}
              </p>
            </div>
            <RecurringConsent checked={agreed} onChange={setAgreed} amount={amount} cycle={next.package.billingCycle} />
            {actionNotice}
            <button
              type="button"
              onClick={startRenewal}
              disabled={renewalBusy || !agreed}
              className="sentra-btn-primary mt-5 h-12 w-full disabled:opacity-60"
            >
              {t('renewal.resumeConfirm')} · {amount} {cycle}
            </button>
          </Sheet>
        )
      })()}
    </section>
  )
}
