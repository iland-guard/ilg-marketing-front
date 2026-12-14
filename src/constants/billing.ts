import { SITE_DOMAIN } from './brand'
import { SUPPORT_PHONE } from './support'

/**
 * What cardholders see on their card statement for a payment made on the site.
 * Must match the values registered in the payment processor (Nuvei) account,
 * and the payment page has to show them ("The charge will appear on your
 * statement as ...").
 *
 * The descriptor is a proposed value derived from the site domain, to be
 * confirmed with the clearing contact before the Nuvei account is set up.
 */

/** Billing descriptor (the "description"): up to 22 characters. */
export const BILLING_DESCRIPTOR = SITE_DOMAIN.toUpperCase()

/** Payment processor named in the terms. */
export const PAYMENT_PROCESSOR = 'Nuvei'

/**
 * Cancellation fee for Israeli consumers: a percentage of the transaction price
 * or a fixed amount in shekels, whichever is lower.
 */
export const CANCELLATION_FEE_PERCENT = 5
export const CANCELLATION_FEE_MAX_ILS = 100

/** Second descriptor line (the "city field"): the support phone, as Nuvei recommends; up to 13 digits. */
export const BILLING_DESCRIPTOR_CITY = SUPPORT_PHONE.replace(/\D/g, '')

/** Where a customer signs in and pays. */
export const BILLING_PORTAL_URL = 'https://app.x-sentral.com/billing'
