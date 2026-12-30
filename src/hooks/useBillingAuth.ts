import { useSyncExternalStore } from 'react'
import { forgetBillingProfile } from '../api/billing'
import { safeLocalStorage } from '../utils/safeStorage'

const KEY = 'sentra_billing_auth'
const CHANGED = 'sentra-billing-auth'

/** Who is signed in for payments; the header and the packages page share it. */
export function setBillingAuth(value: string | null) {
  if (value) safeLocalStorage.setItem(KEY, value)
  else {
    safeLocalStorage.removeItem(KEY)
    forgetBillingProfile()
  }
  window.dispatchEvent(new Event(CHANGED))
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(CHANGED, onChange)
    window.removeEventListener('storage', onChange)
  }
}

export function useBillingAuth() {
  return useSyncExternalStore(subscribe, () => safeLocalStorage.getItem(KEY))
}
