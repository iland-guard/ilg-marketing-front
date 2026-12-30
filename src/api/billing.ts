import { safeLocalStorage } from '../utils/safeStorage.ts'
import { BACKEND_URL } from '../constants/backend.ts'
import type { PackageList, PublicPackage } from './packages.ts'

export type Profile = {
  displayName?: string
  email?: string
  phone?: string
}

/** What the header shows of who is signed in: the name and contact the server gave with the session, nothing secret. */
const PROFILE_KEY = 'sentra_billing_profile'

export const readBillingProfile = (): Profile | null => {
  try {
    return JSON.parse(safeLocalStorage.getItem(PROFILE_KEY) ?? 'null') as Profile | null
  } catch {
    return null
  }
}

export const forgetBillingProfile = () => {
  try {
    safeLocalStorage.removeItem(PROFILE_KEY)
  } catch {
    // No storage: nothing was kept.
  }
}

const rememberBillingProfile = (profile: Profile) => {
  try {
    safeLocalStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
  } catch {
    // No storage: the header just shows no name.
  }
}

export type BillingStatus = {
  suspendedByStaff: boolean
  billingCountry: string | null
  /** A verified payment was made: only the staff change the billing country now. */
  billingCountryLocked?: boolean
  needsEmail: boolean
  current: {
    package: PublicPackage
    status?: 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED'
    currentPeriodEnd: string | null
    /** The quantity, the quota and the price the subscription really has (package + extra cameras). */
    extraCameras?: number
    maxCameras?: number
    priceCents?: number
    /** The quantity that applies from the next renewal, when it differs. */
    scheduledExtraCameras?: number | null
    /** The subscription ends at the period end and is not renewed. */
    cancelAtPeriodEnd?: boolean
    /** When the next charge is due; null when none is planned. */
    nextBillingDate?: string | null
    /** While PAST_DUE: the last day to pay before the service is suspended. */
    gracePeriodEndsAt?: string | null
    canRenew: boolean
    /** The latest upgrade payment when it is undecided (may still turn out paid) or failed; absent from an older server. */
    upgradePayment?: 'UNDECIDED' | 'FAILED' | 'NOT_APPLIED' | null
    /** A package that starts at the next renewal (a lower one, or one of the other billing cycle). */
    scheduledPackage: PublicPackage | null
    /**
     * What the next renewal charges (also what turning a stopped renewal back on will charge): the package due,
     * its extra cameras, the real quota and the real price. Worked out by the server; absent on an older one.
     */
    nextRenewal?: { package: PublicPackage; extraCameras: number; maxCameras: number; priceCents: number }
  } | null
  /** Who watches the account's alerts; null when unknown. */
  serviceType?: 'MOBILE_ONLY' | 'MONITORING_CENTER' | null
  /** Basic, trial or Premium. Absent from a server that predates plans. */
  plan?: {
    tier: 'BASIC' | 'TRIAL' | 'PREMIUM'
    trialEligible: boolean
    trial: { status: 'WAITING' | 'ACTIVE' | 'ENDED'; packageName: string; endsAt: string | null; daysLeft: number | null; extraCameras?: number } | null
    /** What the plan really limits; open (all null and on) for a veteran account without a package. */
    limits?: { notificationDevices: number | null; historyDays: number | null; features: Record<string, boolean> }
  }
  /** The latest subscription that really ran and was cancelled; null when there is none. */
  lastEnded?: { packageName: string; endedAt: string | null } | null
  /** A purchase waiting for its first payment; shown apart from the current package. */
  pending?: {
    package: PublicPackage
    extraCameras?: number
    priceCents?: number
    paymentStatus: 'NOT_STARTED' | 'AWAITING' | 'FAILED'
    /**
     * The first payment may still turn out paid (the server's own test): no second payment may be opened and nothing
     * is said about a charge. Absent from an older server: an AWAITING status counts as undecided.
     */
    paymentUndecided?: boolean
  } | null
}

export type InPageCheckout = {
  transactionId: string
  sessionToken: string
  merchantId: string
  merchantSiteId: string
  env: 'prod' | 'int'
  amountCents: number
  currency: string
  cardHolderName: string
  email: string
  country?: string
  /** The billing details this payment was opened with: the card form sends the same ones. */
  billing?: BillingDetails
}

/** Billing details of one payment (free text: no country's format is assumed). */
export type BillingDetails = {
  firstName?: string
  lastName?: string
  email?: string
  phone?: string
  country?: string
  address?: string
  city?: string
  zip?: string
}

/** Where the card is entered is the server's decision: Nuvei's page, or the card form in this page. */
export type CheckoutOpened =
  | { mode: 'HOSTED'; transactionId: string; paymentUrl: string }
  | (InPageCheckout & { mode: 'IN_PAGE' })

/** The phone belongs to an account that signs in by email: the site does not open another one. */
export const ACCOUNT_CHOICE_REQUIRED = 'ACCOUNT_CHOICE_REQUIRED'

export class BillingError extends Error {
  status: number
  code?: string
  /** A payment page is still open: until when it blocks another one. */
  pageOpenUntil?: string
  /** The package is too small for the cameras the account has: how many are connected and how many the package allows. */
  cameras?: { connected: number; limit: number }

  constructor(status: number, code?: string, pageOpenUntil?: string, cameras?: { connected: number; limit: number }) {
    super(`Billing request failed: ${status}`)
    this.status = status
    this.code = code
    this.pageOpenUntil = pageOpenUntil
    this.cameras = cameras
  }
}

async function request<T>(
  path: string,
  { auth, body }: { auth?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(auth ? { Authorization: auth } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const cameras =
      typeof data?.connected === 'number' && typeof data?.limit === 'number'
        ? { connected: data.connected, limit: data.limit }
        : undefined
    throw new BillingError(res.status, data?.errorCode, data?.pageOpenUntil, cameras)
  }
  return data as T
}

/** Sends the SMS code; the phone's account is created when there is none. */
export const sendPhoneCode = (phone: string) =>
  request<{ session: string }>('/mobile-auth/register', { body: { phone } })

export async function verifyPhoneCode(
  phone: string,
  code: string,
  session: string,
): Promise<string> {
  // With the flag the server answers "a choice is needed" for a phone that an email account also holds, instead of
  // opening a second, empty account the customer would then pay on. The site has no such choice: it asks for email.
  const res = await request<{ tokens: { accessToken: string }; accountChoiceRequired?: boolean }>(
    '/mobile-auth/verify-otp',
    { body: { phone, code, session, supportsAccountChoice: true } },
  )
  if (res.accountChoiceRequired) throw new BillingError(409, ACCOUNT_CHOICE_REQUIRED)
  return billingSessionFrom(`Bearer ${res.tokens.accessToken}`)
}

/**
 * The full sign-in token is only used here, once, and never kept: the server turns it into the same limited billing
 * session the app hands over (it reaches the billing routes only), so the site holds nothing that opens the account.
 */
async function billingSessionFrom(fullAuth: string): Promise<string> {
  const { code } = await request<{ code: string }>('/billing/me/web-handoff', { auth: fullAuth, body: {} })
  return exchangeHandoff(code)
}

export const sendEmailCode = (email: string) =>
  request<{ session: string }>('/mobile-auth/send-email-otp', {
    body: { email },
  })

type Tokens = { tokens: { accessToken: string } }

export async function verifyEmailCode(
  email: string,
  code: string,
  session: string,
): Promise<string> {
  const res = await request<Tokens>('/mobile-auth/verify-email-otp', {
    body: { email, code, session },
  })
  return billingSessionFrom(`Bearer ${res.tokens.accessToken}`)
}

export async function signInWithPassword(
  email: string,
  password: string,
): Promise<string> {
  const res = await request<Tokens>('/mobile-auth/login', {
    body: { email, password },
  })
  return billingSessionFrom(`Bearer ${res.tokens.accessToken}`)
}

/** Signed in already in the app: its one-time code becomes a billing session. */
export async function exchangeHandoff(code: string): Promise<string> {
  const res = await request<{
    sessionToken: string
    account?: { name?: string | null; email?: string | null; phone?: string | null }
  }>('/billing/handoff/exchange', { body: { code } })
  // The name and contact come with the session: the header shows them without any wider permission.
  rememberBillingProfile({
    displayName: res.account?.name ?? undefined,
    email: res.account?.email ?? undefined,
    phone: res.account?.phone ?? undefined,
  })
  return `BillingSession ${res.sessionToken}`
}

/** Signing out ends the session on the server too, so a copy of the token stops working. Best effort: the page signs out anyway. */
export const endBillingSession = (auth: string) =>
  request<unknown>('/billing/handoff/end', { auth, body: {} }).catch(() => undefined)

export const fetchProfile = (auth: string) =>
  request<Profile>('/customers/me', { auth })

export const fetchBillingStatus = (auth: string) =>
  request<BillingStatus>('/billing/me', { auth })

export const fetchMyPackages = (auth: string, country?: string) =>
  request<PackageList>(`/billing/me/packages${country ? `?country=${encodeURIComponent(country)}` : ''}`, { auth })

/** The free 14-day trial of a paid package: no card and no charge, one request. */
/** The extra cameras of a trial cost nothing; the server allows them only within the package's ceiling. */
export const startPlanTrial = (auth: string, packageId: string, extraCameras = 0) =>
  request<unknown>('/billing/me/trial', { auth, body: { packageId, ...(extraCameras > 0 ? { extraCameras } : {}) } })

/** The free package needs no payment: choosing it is one request. */
export const chooseFreePackage = (auth: string, packageId: string) =>
  request<unknown>('/billing/me/choose-free-package', { auth, body: { packageId } })

export const openCheckout = (
  auth: string,
  body: {
    packageId: string
    /** Cameras above the package's quota; the server prices them from the package, never from this page. */
    extraCameras?: number
    /** The page's language, one of the site's eight: the consent record keeps the documents in it. */
    language: string
    /** The ticked consent to the recurring charge; the server refuses a payment without it. */
    recurringConsent?: boolean
    /** The version of the legal documents the page showed next to the box (from the price list). */
    documentsVersion?: string
    billingCountry?: string
    email?: string
    billingFirstName?: string
    billingLastName?: string
    billingPhone?: string
    billingAddress?: string
    billingCity?: string
    billingZip?: string
  },
) => request<CheckoutOpened>('/billing/me/checkout', { auth, body })

/** What the payment form starts with: only what the account really holds. */
export const fetchBillingDetails = (auth: string) =>
  request<BillingDetails>('/billing/me/billing-details', { auth })

/** The card script's technical answer when a payment did not go through. No card data. */
export type SdkReport = {
  sessionToken: string
  sdkResult?: string
  sdkErrorCode?: string
  sdkReason?: string
}

/**
 * PAID: confirmed. NOT_PAID: Nuvei itself says nothing was charged. PENDING: not
 * known yet. EXPIRED: the window closed with no answer, nothing is said about a charge. Only NOT_PAID may be shown as "not charged".
 */
export const confirmCheckout = (
  auth: string,
  transactionId: string,
  report?: SdkReport,
) =>
  request<{ status: 'PAID' | 'PENDING' | 'NOT_PAID' }>(
    `/billing/me/checkout/${encodeURIComponent(transactionId)}/confirm`,
    { auth, body: report ?? {} },
  )

/**
 * Read only: where one payment stands, asked by its own id. For a page that was refreshed or came
 * back from the bank's app. PENDING for as long as a second payment would still be refused.
 */
export const fetchCheckoutStatus = (auth: string, transactionId: string) =>
  request<{ status: 'PAID' | 'PENDING' | 'NOT_PAID' | 'EXPIRED'; pageOpenUntil?: string }>(
    `/billing/me/checkout/${encodeURIComponent(transactionId)}/status`,
    { auth },
  )

/** Tells the server the card payment is starting, so a silent Nuvei is never read as "not paid". */
export const markCheckoutSubmitted = (auth: string, transactionId: string) =>
  request<{ success: boolean }>(`/billing/me/checkout/${encodeURIComponent(transactionId)}/submitted`, {
    auth,
    body: {},
  })

/** What a change to this package costs and means, worked out by the server. */
export type PlanChangePreview = {
  kind: 'UPGRADE' | 'CAPACITY_INCREASE' | 'DOWNGRADE' | 'RENEWAL_CHANGE' | 'SAME' | 'CYCLE_CHANGE'
  currency: string
  immediateAmountCents: number
  /** The price of every following period of the new package: a month or a year. */
  newMonthlyPriceCents: number
  newBillingCycle: 'MONTHLY' | 'YEARLY'
  newMaxCameras: number
  effectiveAt: string
  nextBillingDate: string
  camerasUsed: number
  camerasOverNewLimit: number
}

export const fetchPlanChangePreview = (auth: string, packageId: string, extraCameras = 0) =>
  request<PlanChangePreview>(
    `/billing/me/plan-change-preview?packageId=${encodeURIComponent(packageId)}${extraCameras > 0 ? `&extraCameras=${extraCameras}` : ''}`,
    { auth },
  )

/** Opens the payment of an upgrade; the package changes only after it is verified. */
export const openUpgrade = (auth: string, packageId: string, consent: Consent, extraCameras = 0) =>
  request<CheckoutOpened>('/billing/me/upgrade', {
    auth,
    body: { packageId, extraCameras, changeConsent: consent.accepted, language: consent.language, documentsVersion: consent.documentsVersion },
  })

/**
 * A change that is not a paid upgrade: more cameras for the same price starts now, every other change
 * starts at the next renewal. Pressing confirm is the customer's acceptance of what the screen showed.
 */
export const scheduleDowngrade = (auth: string, packageId: string, consent: Consent, extraCameras = 0) =>
  request<{ success: boolean }>('/billing/me/plan-change', {
    auth,
    body: { packageId, extraCameras, changeConsent: consent.accepted, language: consent.language, documentsVersion: consent.documentsVersion },
  })

export const cancelPlanChange = (auth: string) =>
  request<{ success: boolean }>('/billing/me/plan-change/cancel', { auth, body: {} })

/** The customer's answer to the recurring-charge consent box, and the language it was shown in. */
export type Consent = { accepted: boolean; language: string; documentsVersion?: string }

/** Stops the automatic renewal: the package stays until the end of the paid period. */
export const cancelRenewal = (auth: string) =>
  request<{ success: boolean }>('/billing/me/cancel-renewal', { auth, body: {} })

/** Turns the automatic renewal back on: a new consent to the recurring charge is needed. */
export const resumeRenewal = (auth: string, consent: Consent) =>
  request<{ success: boolean }>('/billing/me/resume-renewal', {
    auth,
    body: { recurringConsent: consent.accepted, language: consent.language, documentsVersion: consent.documentsVersion },
  })
